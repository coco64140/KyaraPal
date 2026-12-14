import type { PullDetail } from './types';
import type { DashboardState } from '../types/kyara';
import { state, loadSettings, restartLoopTimer } from './state';
import { mountFloatingHud, updateFloatingHud } from './hud';
import { setupAntiAfkObserver } from './automation/anti-afk';
import { runAutomationCycle } from './automation/cycle';
import { runMarketWatchTick, startMarketWatcher } from './automation/market-watcher';
import { refreshDashboardSnapshot } from './snapshot';
import { setupMessageListener } from './messages';
import { setupOverlayListeners } from './overlay';
import { setupInPageEnhancer } from './in-page-enhancer';
import { recordBestPulls } from './journal';
import { recordMythicOpenings } from './openings';
import { isMarketBuyEnabled, pilotSettings } from '../types/settings';
import { setLanguage } from '../lib/i18n';

async function resolvePackDisplayName(packId?: string, detail?: PullDetail): Promise<string> {
  const direct = detail?.packName || detail?.pack?.name;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  if (packId) {
    try {
      const { kmDashboard } = (await chrome.storage.local.get('kmDashboard')) as { kmDashboard?: DashboardState };
      const all = Array.isArray(kmDashboard?.boosters?.all) ? kmDashboard.boosters.all : [];
      const found = all.find((p) => p?.packId === packId || (p as { id?: string } | null)?.id === packId);
      if (typeof found?.name === 'string' && found.name.trim()) return found.name.trim();
    } catch {}
  }
  return 'Booster Live';
}

function initKyaraPal(): void {
  const version = chrome.runtime.getManifest().version;
  const host = globalThis as typeof globalThis & { __kyaraManagerRuntime?: { version: string; dispose: () => void } };
  host.__kyaraManagerRuntime?.dispose();
  let disposed = false;
  const cleanups: Array<() => void> = [];
  const seenPullIds = new Set<string>();
  host.__kyaraManagerRuntime = {
    version,
    dispose: () => {
      disposed = true;
      state.disposed = true;
      state.updatePending = true;
      clearInterval(state.loopTimer);
      cleanups.forEach((cleanup) => cleanup());
      document.getElementById('km-floating-hud')?.remove();
      document.getElementById('km-update-toast')?.remove();
    }
  };

  // Listen to deduplicated Kyara fetch-hook pull events
  const onPull = (event: Event) => {
    const detail = (event as CustomEvent<PullDetail | null>)?.detail;
    if (!detail || typeof detail !== 'object') return;
    const pullId = typeof detail.__kmPullId === 'string' ? detail.__kmPullId : '';
    if (pullId) {
      if (seenPullIds.has(pullId)) return;
      seenPullIds.add(pullId);
      if (seenPullIds.size > 200) {
        const oldest = seenPullIds.values().next().value;
        if (oldest) seenPullIds.delete(oldest);
      }
    }
    const packId = typeof detail.__kmPackId === 'string' ? detail.__kmPackId : undefined;
    state.lastPullEvents.push({
      at: Date.now(),
      detail,
      pullId: pullId || undefined,
      packId,
      consumed: false
    });
    if (state.lastPullEvents.length > 20) state.lastPullEvents.shift();

    const cards = detail.cards || detail.results?.flatMap((r) => r.cards || []) || [];
    if (cards.length > 0 && !state.isLiveOpening) {
      state.lastManualPullAt = Date.now();
      void recordMythicOpenings(packId, detail.results ?? [detail])
        .then(() => resolvePackDisplayName(packId, detail))
        .then((packName) => recordBestPulls(cards, packName, { pullId: pullId || undefined, packId, isManual: true }))
        .catch(() => {});
    }
  };
  window.addEventListener('km:kyara-pull', onPull);
  cleanups.push(() => window.removeEventListener('km:kyara-pull', onPull));

  // Setup message listener for sidepanel commands
  cleanups.push(setupMessageListener());

  // Storage listener for settings synchronization
  const isAndroidMobile = Boolean(globalThis.__kmAndroidShimReady);
  // The desktop app runs one scheduler for all accounts (desktop/src/main/scheduler.ts) and sends the ticks.
  const isDesktopDriven = Boolean(globalThis.__kmDesktopHub);
  const ownsLoopTimer = !isAndroidMobile && !isDesktopDriven;
  const onStorage = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName === 'local' && changes.settings?.newValue) {
      state.currentSettings = pilotSettings(changes.settings.newValue);
      setLanguage(state.currentSettings.language);
      updateFloatingHud();
      if (ownsLoopTimer) {
        restartLoopTimer(() => runAutomationCycle({ manual: false }));
      }
      if (state.currentSettings.masterEnabled && isMarketBuyEnabled(state.currentSettings)) {
        void runMarketWatchTick({ manual: false });
      }
    }
  };
  chrome.storage.onChanged.addListener(onStorage);
  cleanups.push(() => chrome.storage.onChanged.removeListener(onStorage));

  // Boot sequence
  (async () => {
    await loadSettings();
    if (disposed) return;
    cleanups.push(mountFloatingHud());
    cleanups.push(setupOverlayListeners());
    cleanups.push(setupInPageEnhancer());
    cleanups.push(setupAntiAfkObserver());
    if (!isDesktopDriven) cleanups.push(startMarketWatcher());
    if (ownsLoopTimer) {
      restartLoopTimer(() => runAutomationCycle({ manual: false }));
    }
    const dashboard = await refreshDashboardSnapshot({
      forcePrices: false,
      scanMarketDeals: Boolean(
        state.currentSettings.autoBuyFlipEnabled ||
        state.currentSettings.autoMarketEnabled ||
        state.currentSettings.autoBuyMissingEnabled ||
        state.currentSettings.wishlistAutoBuyEnabled ||
        state.currentSettings.renaissanceFocusEnabled
      )
    }).catch(() => null);
    // On Android Mobile, ChromeBridge owns serialized multi-account scheduling so booting accounts never burst together.
    if (!isAndroidMobile && !disposed && state.currentSettings.masterEnabled && dashboard?.authenticated) {
      void runAutomationCycle({ manual: false });
    }
  })().catch((err) => console.warn('[KyaraPal] Initialisation impossible :', err));
}

initKyaraPal();
