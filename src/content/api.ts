import { KyaraApiOptions } from './types';
import { KyaraApiError } from './errors';
import { sleep, randomJitter, readSiteAuth } from './utils';
import { state } from './state';

export const MAX_COOLDOWN_MS = 60_000;

export function parseRetryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds)) {
    return seconds >= 0 ? Math.round(seconds * 1000) : null;
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, parsedDate - now);
  }
  return null;
}

const WRITE_GAP_MS = 180;
const WRITE_JITTER_MS = 60;
let lastWriteAt = 0;
let lastReadAt = 0;
let rushMultiplier = 1;
let cooldownUntil = 0;
let rateLimitStreak = 0;

function getSharedCooldownUntil(): number {
  try {
    const shared = (globalThis as any).__kmSharedRateLimit;
    const val = typeof shared?.getCooldownUntil === 'function' ? Number(shared.getCooldownUntil()) : 0;
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function reportSharedCooldown(untilMs: number): void {
  try {
    const shared = (globalThis as any).__kmSharedRateLimit;
    if (typeof shared?.reportCooldown === 'function') {
      shared.reportCooldown(untilMs);
    }
  } catch {}
}

export function getApiCooldownRemainingMs(now = Date.now()): number {
  const sharedUntil = getSharedCooldownUntil();
  if (sharedUntil > cooldownUntil) {
    cooldownUntil = sharedUntil;
    state.apiCooldownUntil = cooldownUntil;
  }
  return Math.max(0, cooldownUntil - now);
}

export function getApiRateLimitStreak(): number {
  return rateLimitStreak;
}

type WriteWaiter = () => void;
// Index 0 = high priority, 1 = normal. One pump spaces every write, whichever queue it came from.
const writeQueues: WriteWaiter[][] = [[], []];
let pumping = false;

function isDisposed(): boolean {
  return state.disposed || (typeof chrome !== 'undefined' && !chrome.runtime?.id);
}

function drainWriteQueues(): void {
  for (const queue of writeQueues) {
    while (queue.length > 0) {
      queue.shift()?.();
    }
  }
}

async function pumpWrites(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      if (isDisposed()) {
        drainWriteQueues();
        return;
      }
      const next = writeQueues[0].shift() ?? writeQueues[1].shift();
      if (!next) break;
      const now = Date.now();
      if (cooldownUntil > now) {
        if (isDisposed()) {
          next();
          drainWriteQueues();
          return;
        }
        await sleep(Math.min(MAX_COOLDOWN_MS, cooldownUntil - now));
      }
      if (isDisposed()) {
        next();
        drainWriteQueues();
        return;
      }
      const writeGap =
        state.currentSettings.multiAccountSafeMode || Boolean((globalThis as any).__kmAndroidShimReady)
          ? 400
          : WRITE_GAP_MS;
      const waitMs = lastWriteAt + writeGap * rushMultiplier + randomJitter(WRITE_JITTER_MS) - Date.now();
      if (waitMs > 0) {
        await sleep(waitMs);
      }
      if (isDisposed()) {
        next();
        drainWriteQueues();
        return;
      }
      lastWriteAt = Date.now();
      next();
    }
  } finally {
    pumping = false;
  }
}

export function waitForWriteSlot(priority: 'high' | 'normal' = 'normal'): Promise<void> {
  return new Promise<void>((resolve) => {
    writeQueues[priority === 'high' ? 0 : 1].push(resolve);
    void pumpWrites();
  });
}

const SHARED_CACHE_GET_RE =
  /^\/(characters|packs\/[^/]+\/characters|market\/prices\/|market\/listings\?|market\/buy-orders\?characterId=)/;

interface DesktopHubBridge {
  getSharedCache?: (apiPath: string) => Promise<{ hit: boolean; data?: any }>;
  putSharedCache?: (apiPath: string, data: any) => Promise<{ data?: any } | void>;
}

function getDesktopHub(): DesktopHubBridge | null {
  const hub = (globalThis as any).__kmDesktopHub;
  return hub && typeof hub === 'object' ? hub : null;
}

export async function kyaraApi<T = any>(
  path: string,
  { method = 'GET', body, withPass = false, extraHeaders = {}, auth = true, priority = 'normal' }: KyaraApiOptions = {}
): Promise<T> {
  const isWrite = method !== 'GET';
  if (state.disposed || !chrome.runtime?.id) throw new Error('Extension rechargée. Actualise cet onglet Kyara.');
  if (isWrite && state.currentSettings.dryRun) {
    throw new Error('Mode simulation actif : aucune modification envoyée à Kyara.');
  }
  const desktopHub = !isWrite && SHARED_CACHE_GET_RE.test(path) ? getDesktopHub() : null;
  if (desktopHub?.getSharedCache) {
    try {
      const cached = await desktopHub.getSharedCache(path);
      if (cached?.hit && cached.data !== undefined) {
        return cached.data as T;
      }
    } catch {}
  }
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (isWrite) {
      await waitForWriteSlot(priority);
    } else {
      const rem = getApiCooldownRemainingMs();
      let sleptCooldown = false;
      if (rem > 0) {
        sleptCooldown = true;
        await sleep(Math.min(MAX_COOLDOWN_MS, rem));
      }
      const isAndroidMobile = Boolean((globalThis as any).__kmAndroidShimReady);
      const isMultiAndroid = isAndroidMobile && Boolean((globalThis as any).__kmAndroidMultiAccount);
      const conservative = Boolean(state.currentSettings.multiAccountSafeMode || isMultiAndroid);
      if (!sleptCooldown && lastReadAt > 0 && (conservative || isAndroidMobile || rateLimitStreak > 0)) {
        const paceMs = conservative
          ? 280 * (1 + Math.min(3, rateLimitStreak))
          : isAndroidMobile
            ? 180 * (1 + Math.min(3, rateLimitStreak))
            : 150 * Math.min(4, rateLimitStreak);
        const waitReadMs = lastReadAt + paceMs - Date.now();
        if (waitReadMs > 0) await sleep(waitReadMs);
      }
      lastReadAt = Date.now();
    }

    if (state.disposed || !chrome.runtime?.id) throw new Error('Extension rechargée. Actualise cet onglet Kyara.');
    if (isWrite && state.currentSettings.dryRun) throw new Error('Mode simulation actif : action annulée.');
    const siteAuth = readSiteAuth();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extraHeaders
    };
    if (siteAuth.deviceId) {
      headers['x-device-id'] = siteAuth.deviceId;
    }
    if (auth && siteAuth.token) {
      headers.Authorization = `Bearer ${siteAuth.token}`;
    }
    if (withPass && siteAuth.pass) {
      headers['x-pass'] = siteAuth.pass;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      // Hosts without AbortSignal (headless QuickJS engine) enforce the timeout in their own fetch.
      signal: typeof AbortSignal !== 'undefined' ? AbortSignal.timeout(20000) : undefined
    });

    const rushHeader = Number(response.headers.get('x-kyara-rush'));
    if (Number.isFinite(rushHeader) && rushHeader >= 1) {
      rushMultiplier = Math.min(4, rushHeader);
    }

    const data = await response.json().catch(() => null);
    if (response.ok) {
      if (!response.headers.get('x-kyara-rush')) {
        rushMultiplier = Math.max(1, rushMultiplier - 0.25);
      }
      if (rateLimitStreak > 0) {
        rateLimitStreak -= 1;
        state.apiRateLimitStreak = rateLimitStreak;
      }
      if (desktopHub?.putSharedCache && data !== null && data !== undefined) {
        try {
          const res = await desktopHub.putSharedCache(path, data);
          if (res && res.data !== undefined) return res.data as T;
        } catch {}
      }
      return data as T;
    }

    if (response.status === 429 || response.status === 503) {
      rateLimitStreak = Math.min(6, rateLimitStreak + 1);
      state.apiRateLimitStreak = rateLimitStreak;
      const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'));
      const rawBackoff =
        retryAfterMs !== null
          ? retryAfterMs
          : 1500 * Math.pow(2, attempt + Math.min(2, rateLimitStreak - 1)) + randomJitter(400);
      const backoff = Math.min(MAX_COOLDOWN_MS, rawBackoff);
      cooldownUntil = Math.max(cooldownUntil, Date.now() + backoff);
      state.apiCooldownUntil = cooldownUntil;
      reportSharedCooldown(cooldownUntil);
      const isLongWriteBan = isWrite && response.status === 429 && retryAfterMs !== null && retryAfterMs >= 15_000;
      // A 503 can arrive after a write committed, and long 429 bans must fail fast instead of poking Kyara again.
      if (!isLongWriteBan && attempt + 1 < maxAttempts && (!isWrite || response.status === 429)) {
        continue;
      }
    }

    throw new KyaraApiError(data?.message || data?.error || `HTTP ${response.status}`, response.status, data?.error || `http_${response.status}`);
  }
  throw new Error('API request failed after retries');
}
