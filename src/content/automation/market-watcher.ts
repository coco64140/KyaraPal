import type { DashboardState } from '../../types/kyara';
import { errorText } from '../errors';
import { state } from '../state';
import { executeAutoBuy } from './auto-buy';
import { sellAfterPurchase } from './cycle';

export const MARKET_WATCH_INTERVAL_MS = 6_000;
let lastAutoTickAt = 0;

function isAnyMarketBuyEnabled(): boolean {
  const s = state.currentSettings;
  return Boolean(
    s.autoBuyFlipEnabled ||
    s.autoMarketEnabled ||
    s.autoBuyMissingEnabled ||
    s.wishlistAutoBuyEnabled ||
    s.renaissanceFocusEnabled
  );
}

/** Runs one market watcher scan & auto-buy tick in its own non-blocking lane (never blocks UI clicks). */
export async function runMarketWatchTick({ manual = false } = {}): Promise<{
  ok: boolean;
  boughtCount: number;
  dealsFound: number;
  skipped?: boolean;
  error?: string;
}> {
  if (
    !manual &&
    (
      !state.currentSettings.masterEnabled ||
      !isAnyMarketBuyEnabled() ||
      state.isMarketWatchRunning ||
      state.updatePending ||
      state.disposed
    )
  ) {
    return { ok: true, boughtCount: 0, dealsFound: 0, skipped: true };
  }

  if (!manual) {
    const now = Date.now();
    if ((state.apiCooldownUntil || 0) > now) {
      return { ok: true, boughtCount: 0, dealsFound: 0, skipped: true };
    }
    const streak = Number(state.apiRateLimitStreak || 0);
    const minAutoGapMs = state.currentSettings.multiAccountSafeMode
      ? Math.max(20_000, streak > 0 ? Math.min(45_000, 20_000 * (1 + streak)) : 20_000)
      : streak > 0
        ? Math.min(30_000, MARKET_WATCH_INTERVAL_MS * (1 + streak))
        : 0;
    if (minAutoGapMs > 0 && now - lastAutoTickAt < minAutoGapMs) {
      return { ok: true, boughtCount: 0, dealsFound: 0, skipped: true };
    }
    lastAutoTickAt = now;
  }

  try {
    let resellable = 0;
    const result = await navigator.locks.request('kyara-manager-domain-market-buy', { ifAvailable: !manual }, async (lock) => {
      if (!lock) {
        return { ok: true, boughtCount: 0, dealsFound: 0, skipped: true };
      }
      if (
        !manual &&
        (!state.currentSettings.masterEnabled || !isAnyMarketBuyEnabled() || state.isMarketWatchRunning)
      ) {
        return { ok: true, boughtCount: 0, dealsFound: 0, skipped: true };
      }
      state.isMarketWatchRunning = true;
      try {
        const { kmDashboard } = (await chrome.storage.local.get('kmDashboard')) as { kmDashboard?: DashboardState };
        const res = await executeAutoBuy(kmDashboard || null, { manual });
        resellable = res.resellable ?? 0;
        return { ok: true, boughtCount: res.boughtCount, dealsFound: res.dealsFound ?? 0 };
      } finally {
        state.isMarketWatchRunning = false;
      }
    });
    // Not awaited: a running cycle may hold the sale back, and the next scan must not wait for it.
    if (resellable > 0) void sellAfterPurchase(manual).catch(() => {});
    return result;
  } catch (err) {
    return { ok: false, boughtCount: 0, dealsFound: 0, error: errorText(err) };
  }
}

/** Starts the 20s lightweight active market watcher loop and returns a cleanup callback. */
export function startMarketWatcher(): () => void {
  const timer = setInterval(() => {
    if (typeof chrome !== 'undefined' && !chrome.runtime?.id) {
      clearInterval(timer);
      return;
    }
    if (state.disposed || state.updatePending) return;
    if (!state.currentSettings.masterEnabled || !isAnyMarketBuyEnabled()) return;
    void runMarketWatchTick({ manual: false });
  }, MARKET_WATCH_INTERVAL_MS);

  return () => clearInterval(timer);
}
