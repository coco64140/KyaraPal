/**
 * Builds the browser-like globals the engine needs (chrome.storage, chrome.runtime, fetch, localStorage,
 * setTimeout, crypto, performance) on top of a tiny string-only native API, so an embedded QuickJS
 * runtime (Android service, no WebView) can run the same engine as the extension and the desktop app.
 *
 * Native API, every value a string or number (`__kmNative` global):
 *   storageGet(area) -> JSON object of the whole area      storageSet(area, itemsJson)
 *   storageRemove(area, keysJson)                          auth() -> JSON {token, pass, passExpiresAt, deviceId}
 *   fetch(id, url, initJson): later calls __kmHost.resolveFetch(id, resultJson)
 *     resultJson = {status, headers: {lowercased name: value}, body} or {error}
 *   setTimer(id, ms): later calls __kmHost.fireTimer(id)   clearTimer(id)
 *   sendMessage(json)                                      log(level, text)
 */
export interface KmNative {
  storageGet(area: string): string;
  storageSet(area: string, itemsJson: string): void;
  storageRemove(area: string, keysJson: string): void;
  auth(): string;
  fetch(id: number, url: string, initJson: string): void;
  setTimer(id: number, ms: number): void;
  clearTimer(id: number): void;
  sendMessage(json: string): void;
  log(level: string, text: string): void;
}

const KYARA_ORIGIN = 'https://kyara.games';

/** The globals this host reads or replaces; everything else on the global object is left alone. */
export interface HostGlobals {
  __kmNative?: KmNative;
  __kmHost?: unknown;
  fetch?: unknown;
  setTimeout?: unknown;
  clearTimeout?: unknown;
  setInterval?: unknown;
  clearInterval?: unknown;
  localStorage?: unknown;
  chrome?: unknown;
  crypto?: { randomUUID?: () => string };
  performance?: { now(): number };
  console?: unknown;
}

interface NativeFetchResult {
  error?: string;
  status?: unknown;
  headers?: Record<string, string>;
  body?: unknown;
}

interface NativeAuth {
  token?: string;
  deviceId?: string;
  pass?: string;
  passExpiresAt?: unknown;
}

export function installNativeHost(g: HostGlobals): void {
  const native: KmNative | undefined = g.__kmNative;
  if (!native) return;

  let nextId = 1;
  const pendingFetch = new Map<number, { resolve: (r: unknown) => void; reject: (e: Error) => void }>();
  const timers = new Map<number, () => void>();

  g.__kmHost = {
    resolveFetch(id: number, resultJson: string) {
      const p = pendingFetch.get(id);
      if (!p) return;
      pendingFetch.delete(id);
      let result: NativeFetchResult;
      try { result = JSON.parse(resultJson); } catch { result = { error: 'Réponse native illisible' }; }
      const status = result?.status;
      if (result?.error || typeof status !== 'number') { p.reject(new Error(String(result?.error || 'Requête échouée'))); return; }
      const headers: Record<string, string> = result.headers || {};
      const body = typeof result.body === 'string' ? result.body : '';
      p.resolve({
        status,
        ok: status >= 200 && status < 300,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
        text: async () => body,
        json: async () => JSON.parse(body)
      });
    },
    fireTimer(id: number) {
      const fn = timers.get(id);
      timers.delete(id);
      fn?.();
    }
  };

  g.fetch = (url: string, init: { method?: string; headers?: unknown; body?: unknown } = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pendingFetch.set(id, { resolve, reject });
    const absolute = /^https?:/i.test(url) ? url : KYARA_ORIGIN + (url.startsWith('/') ? url : '/' + url);
    native.fetch(id, absolute, JSON.stringify({ method: init.method || 'GET', headers: init.headers || {}, body: init.body ?? null }));
  });

  g.setTimeout = (fn: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    const id = nextId++;
    timers.set(id, () => fn(...args));
    native.setTimer(id, Math.max(0, Number(ms) || 0));
    return id;
  };
  g.clearTimeout = (id: number) => {
    if (timers.delete(id)) native.clearTimer(id);
  };
  g.setInterval ??= () => 0; // the engine never relies on intervals headless; the service drives the cycle
  g.clearInterval ??= () => {};

  const auth = (): NativeAuth => { try { return (JSON.parse(native.auth()) as NativeAuth | null) || {}; } catch { return {}; } };
  g.localStorage = {
    getItem(key: string): string | null {
      const a = auth();
      if (key === 'kyara_token') return a.token || null;
      if (key === 'kyara_device') return a.deviceId || null;
      if (key === 'kyara_pass') return a.pass ? JSON.stringify({ pass: a.pass, expiresAt: Number(a.passExpiresAt) || 0 }) : null;
      return null;
    },
    setItem() {},
    removeItem() {}
  };

  const listeners = new Set<(changes: Record<string, unknown>, area: string) => void>();
  const makeArea = (area: string) => {
    const read = (): Record<string, unknown> => { try { return (JSON.parse(native.storageGet(area)) as Record<string, unknown> | null) || {}; } catch { return {}; } };
    return {
      async get(keys?: string | string[] | Record<string, unknown> | null) {
        const all = read();
        if (keys == null) return all;
        const out: Record<string, unknown> = {};
        if (typeof keys === 'string' || Array.isArray(keys)) {
          for (const k of [keys].flat()) if (k in all) out[k] = all[k];
        } else {
          for (const [k, def] of Object.entries(keys)) out[k] = k in all ? all[k] : def;
        }
        return out;
      },
      async set(items: Record<string, unknown>) {
        const before = read();
        native.storageSet(area, JSON.stringify(items));
        const changes: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(items)) changes[k] = { oldValue: before[k], newValue: v };
        for (const l of listeners) { try { l(changes, area); } catch {} }
      },
      async remove(keys: string | string[]) {
        native.storageRemove(area, JSON.stringify([keys].flat()));
      }
    };
  };
  g.chrome = {
    storage: {
      local: makeArea('local'),
      session: makeArea('session'),
      onChanged: {
        addListener: (f: (changes: Record<string, unknown>, area: string) => void) => listeners.add(f),
        removeListener: (f: (changes: Record<string, unknown>, area: string) => void) => listeners.delete(f)
      }
    },
    runtime: {
      id: 'kyarapal-headless',
      sendMessage: async (msg: unknown) => { native.sendMessage(JSON.stringify(msg)); return undefined; },
      onMessage: { addListener() {}, removeListener() {} },
      getURL: (p: string) => p
    }
  };

  g.crypto ??= {};
  g.crypto.randomUUID ??= () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c: string) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
  g.performance ??= { now: () => Date.now() };
  const log = (level: string) => (...a: unknown[]) => native.log(level, a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  g.console = { log: log('info'), info: log('info'), debug: log('debug'), warn: log('warn'), error: log('error') };
}
