import type { AccountMode, CatalogPayload, DesktopConfig, DesktopStatePayload, KyaraAccount, StoredData, TelegramStatus } from '../shared/types';
import { buildAccountSnapshot, SNAPSHOT_KEYS, type ViewMeta } from '../shared/snapshot';
import { TelegramRemote } from '../main/telegram';
import type { CardPrices, SaleQuote } from '../../../src/types/messages';
import cardBackUrl from '../../resources/card-back.jpg';

/** What the Android app exposes to this page (mobile/.../webview/ShellBridge.kt). Every call returns JSON. */
export interface AndroidHost {
  state(keysJson: string): string;
  catalog(): string;
  command(reqId: string, accountId: string, commandJson: string): void;
  select(id: string): void;
  create(name: string): string;
  update(id: string, patchJson: string): string;
  remove(id: string): void;
  patch(id: string, patchJson: string): void;
  pauseAll(): void;
  autoTradeEnabled(): boolean;
  setAutoTrade(enabled: boolean): void;
  resumeAll(): void;
  openSite(id: string, url: string): void;
  reload(id: string): void;
  openExternal(url: string): void;
  setTheme(theme: string): void;
  /** Phone-only screens: 'settings' or 'trades'. */
  openNative(screen: string): void;
  /** The app's private files the shell may keep (only telegram.json). Empty text removes it. */
  loadText(name: string): string;
  saveText(name: string, text: string): void;
  /** Android Keystore; empty when it fails. */
  encrypt(text: string): string;
  decrypt(data: string): string;
  priceHistory(characterId: number, days: number): string;
  setPriceAlert(alertJson: string): string;
  /** Replies with the card as base64 JPEG, empty when there is no picture. */
  drawCard(reqId: string, characterId: number, step: number): void;
  /** POST to api.telegram.org, out of the reach of this page's CSP and CORS. Replies { status, body }. */
  telegramPost(reqId: string, url: string, contentType: string, bodyBase64: string): void;
}

interface HostState {
  appVersion: string;
  selectedAccountId: string | null;
  theme: 'dark' | 'light';
  accounts: Array<{ account: KyaraAccount; raw: StoredData; meta: ViewMeta; busy: boolean }>;
}

declare global {
  interface Window {
    KyaraPalHost?: AndroidHost;
    /** Called by the app when stored data or a page changed. */
    __kpPush?: () => void;
    __kpReply?: (reqId: string, resultJson: string, error: string) => void;
    /** A price alert crossed: sent to Telegram too. */
    __kpAlert?: (text: string) => void;
  }
}

const parse = <T>(json: string): T => JSON.parse(json || 'null') as T;
const unavailable = { ok: false, message: "Disponible seulement dans l'appli PC." };

/** Builds the state the shell expects from what the app stored for each account. */
export function toDesktopState(host: HostState, now = Date.now(), telegram: TelegramStatus = { state: 'off', botName: null, link: null, qrSvg: null, error: null }): DesktopStatePayload {
  const config: DesktopConfig = {
    preventSleep: false,
    minimizeToTray: false,
    autoInstallUpdates: false,
    selectedAccountId: host.selectedAccountId,
    theme: host.theme
  };
  return {
    appVersion: host.appVersion,
    accounts: host.accounts.map((a) => buildAccountSnapshot(a.account, a.raw || {}, a.meta, { busy: a.busy, pilotIssue: null }, now)),
    config,
    updater: { status: 'idle', currentVersion: host.appVersion },
    sharedHub: { hits: 0, misses: 0, entries: 0, sisterListingsTracked: 0, selfUndercutPrevented: 0 },
    telegram
  };
}

/** On Android, stands in for the Electron preload so the same screens run on the phone. */
export function installAndroidHost(host: AndroidHost): void {
  document.documentElement.dataset.platform = 'android';
  const keys = JSON.stringify(SNAPSHOT_KEYS);
  let telegram: TelegramRemote | null = null;
  const read = (): DesktopStatePayload => toDesktopState(parse<HostState>(host.state(keys)), Date.now(), telegram?.getStatus());
  document.documentElement.dataset.theme = read().config.theme === 'light' ? 'light' : 'dark';
  const listeners = new Set<(payload: DesktopStatePayload) => void>();
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let timer = 0;
  // Several changes arrive together while a cycle runs: one read for all of them.
  window.__kpPush = () => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      const state = read();
      listeners.forEach((cb) => cb(state));
      void telegram?.sync();
    }, 150);
  };
  window.__kpReply = (reqId, resultJson, error) => {
    const p = pending.get(reqId);
    if (!p) return;
    pending.delete(reqId);
    if (error) p.reject(new Error(error));
    else p.resolve(parse(resultJson));
  };
  const changed = () => window.__kpPush?.();
  const done = <T>(value: T): Promise<T> => {
    changed();
    return Promise.resolve(value);
  };
  const ask = <T>(send: (reqId: string) => void): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const reqId = `kp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
      send(reqId);
    });
  const sendCommand = (accountId: string, command: Record<string, unknown>) =>
    ask<{ ok?: boolean; error?: string; bargains?: never[]; scannedListings?: number; quote?: SaleQuote; prices?: Record<number, CardPrices> } | null>((reqId) => host.command(reqId, accountId, JSON.stringify(command)));
  const priceHistory = (characterId: number, days = 30) =>
    parse<{ available: boolean; points: Array<{ at: number; median7d: number | null; lowestFixed: number | null; sales7d: number | null }>; alert: null }>(host.priceHistory(characterId, days));
  const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

  telegram = new TelegramRemote({
    readSaved: () => parse(host.loadText('telegram.json')),
    writeSaved: (data) => host.saveText('telegram.json', JSON.stringify(data)),
    removeSaved: () => host.saveText('telegram.json', ''),
    encrypt: (text) => {
      const out = host.encrypt(text);
      if (!out) throw new Error('Ce téléphone ne peut pas chiffrer la clé du bot.');
      return out;
    },
    decrypt: (data) => {
      const out = host.decrypt(data);
      if (!out) throw new Error('Clé du bot illisible.');
      return out;
    },
    fetchImpl: async (url, init) => {
      // Lets the browser encode the body (JSON or a form with its boundary), then hands the bytes over.
      const req = new Request(url, init);
      const body = new Uint8Array(await req.arrayBuffer());
      let binary = '';
      for (let i = 0; i < body.length; i += 0x8000) binary += String.fromCharCode(...body.subarray(i, i + 0x8000));
      const call = ask<{ status: number; body: string }>((reqId) => host.telegramPost(reqId, url, req.headers.get('content-type') || 'application/json', btoa(binary)));
      const aborted = new Promise<never>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
      const res = await Promise.race([call, aborted]);
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json' } });
    },
    getAccounts: () => read().accounts,
    getCatalog: () => parse<CatalogPayload>(host.catalog())?.items || [],
    getPrice: (characterId) => {
      const last = priceHistory(characterId).points.at(-1);
      return last ? { median: last.median7d, lowest: last.lowestFixed } : null;
    },
    drawCard: async (characterId, step) => {
      if (step === 0) return new Uint8Array(await (await fetch(cardBackUrl)).arrayBuffer());
      const base64 = await ask<string>((reqId) => host.drawCard(reqId, characterId, step));
      return base64 ? bytesOf(base64) : null;
    },
    // shortcut: no booster film on the phone (desktop records it with a hidden window), the card is turned instead.
    filmOpening: async () => null,
    sendCommand: async (accountId, command) => {
      const res = await sendCommand(accountId, command as unknown as Record<string, unknown>).catch((err: Error) => ({ ok: false, error: err.message }));
      return res?.ok ? null : res?.error || "l'action n'a pas abouti.";
    },
    cardPrices: async (accountId, characterIds) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:card-prices', characterIds }).catch(() => null);
      return res?.ok ? res.prices || {} : {};
    },
    quoteSale: async (accountId, characterId) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:quote-sale', characterId });
      if (!res?.ok || !res.quote) throw new Error(res?.error || "Le prix n'a pas pu être calculé.");
      return res.quote;
    },
    findBargains: async (accountId) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:find-bargains' });
      if (!res?.ok) throw new Error(res?.error || "La recherche n'a pas abouti.");
      return { rows: res.bargains || [], scanned: res.scannedListings || 0 };
    },
    patchSettings: (accountId, patch) => host.patch(accountId, JSON.stringify(patch)),
    pauseAll: () => host.pauseAll(),
    resumeAll: () => host.resumeAll(),
    isAutoTradeOn: () => host.autoTradeEnabled(),
    setAutoTrade: (isOn) => host.setAutoTrade(isOn),
    onStatus: changed
  });
  window.__kpAlert = (text) => void telegram?.alert(text);
  void telegram.start();

  window.kyaraDesktop = {
    getState: () => Promise.resolve(read()),
    getCatalog: () => Promise.resolve(parse<CatalogPayload>(host.catalog()) || { updatedAt: 0, items: [] }),
    runAutoTrades: () => Promise.resolve({
      running: false, lastRunAt: null, lastMessage: unavailable.message, quotaUsed48h: 0, quotaLimit48h: 0,
      pendingSwaps: 0, pendingGifts: 0, deferredByQuota: 0, completedTotal: 0
    }),
    createAccount: (name: string) => done(parse<KyaraAccount>(host.create(name))),
    updateAccount: (id: string, patch: { name?: string; mode?: AccountMode }) => {
      // The site has its own screen on the phone: "show the site" opens it instead of changing the account.
      if (patch.mode === 'hybrid') {
        host.openSite(id, '');
        return Promise.resolve(null);
      }
      return done(parse<KyaraAccount | null>(host.update(id, JSON.stringify(patch))));
    },
    deleteAccount: (id: string) => {
      host.remove(id);
      return done(true);
    },
    selectAccount: (id: string) => {
      host.select(id);
      return done(undefined);
    },
    updateConfig: (patch) => {
      if (patch.theme) {
        host.setTheme(patch.theme);
        document.documentElement.dataset.theme = patch.theme;
      }
      changed();
      return Promise.resolve(read().config);
    },
    patchAccountSettings: (accountId: string, patch: Record<string, unknown>) => {
      host.patch(accountId, JSON.stringify(patch));
      return done(undefined);
    },
    sendAccountCommand: (accountId: string, command: Record<string, unknown>) => sendCommand(accountId, command),
    navigateAccount: (accountId: string, url: string) => {
      host.openSite(accountId, url);
      return Promise.resolve();
    },
    reloadAccount: (accountId: string) => {
      host.reload(accountId);
      return Promise.resolve();
    },
    pauseAllAccounts: () => {
      host.pauseAll();
      return done(undefined);
    },
    resumeAllAccounts: () => {
      host.resumeAll();
      return done(undefined);
    },
    setViewportBounds: () => Promise.resolve(),
    setCockpitDrawer: () => Promise.resolve(),
    checkUpdates: () => Promise.resolve(read().updater),
    installUpdateNow: () => Promise.resolve(false),
    openExternal: (url: string) => {
      host.openExternal(url);
      return Promise.resolve();
    },
    testDiscordWebhook: () => Promise.resolve(unavailable),
    connectTelegram: (token: string) => telegram.connect(token).finally(changed),
    disconnectTelegram: () => {
      telegram.disconnect();
      return done(undefined);
    },
    setMiniMode: () => Promise.resolve(false),
    importExtensionConfig: () => Promise.resolve(unavailable),
    exportBackup: () => Promise.resolve(unavailable),
    importBackup: () => Promise.resolve(unavailable),
    getPriceHistory: (characterId: number, days?: number) => Promise.resolve(priceHistory(characterId, days)),
    setPriceAlert: (alert) => Promise.resolve(parse(host.setPriceAlert(JSON.stringify(alert)))),
    buildMobileTransferQr: () => Promise.reject(new Error(unavailable.message)),
    onStateChanged: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onUpdaterChanged: () => () => {}
  };
}

export const isAndroid = (): boolean => document.documentElement.dataset.platform === 'android';
