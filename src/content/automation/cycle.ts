import type { DashboardInput, DashboardState } from '../../types/kyara';
import { isMarketBuyEnabled } from '../../types/settings';
import { state, loadSettings } from '../state';
import { appendJournal } from '../journal';
import { refreshDashboardSnapshot } from '../snapshot';
import { executeAutoOpenBoosters } from './live-opening';
import { executeAutoClaimMissions } from './missions';
import { executeAutoClaimAdvent } from './advent';
import { executeAutoRecycle } from './auto-recycle';
import { executeAutoSell } from './auto-sell';
import { executeAutoBuy } from './auto-buy';
import { executeAutoGames } from './games';
import { loadCardLedger } from '../safety';
import { isMiniGameRoute, runDomainTask, runSpaPilotTask } from '../operations';
import { getApiCooldownRemainingMs } from '../api';
import { errorText } from '../errors';

/** Résultat d'un cycle du pilote. */
export interface CycleResult {
  ok: boolean;
  error?: string | null;
  skipped?: boolean;
  reason?: string;
  summary?: CycleSummary;
  /** What went wrong in a cycle that still reached its end: a failed task, or refusals that left nothing done. */
  problem?: string;
  dashboard?: DashboardState;
}

export async function runAutomationCycle({ manual = false } = {}): Promise<CycleResult> {
  try {
    if (state.updatePending) return { ok: false, error: 'Mise à jour en cours. Les nouvelles actions sont suspendues.' };
    return await navigator.locks.request('kyara-manager-cycle', { ifAvailable: true }, async (lock) => {
      if (!lock || state.isCycleRunning) {
        return manual
          ? { ok: false, error: "Un cycle d'automatisation est déjà en cours." }
          : { ok: true, skipped: true };
      }
      await loadSettings();
      const { kmLastAutoCycleAt } = await chrome.storage.local.get('kmLastAutoCycleAt');
      const interval = Math.max(20, Number(state.currentSettings.loopIntervalSec) || 45) * 1000;
      const isAndroidMobile = Boolean(globalThis.__kmAndroidShimReady);
      const effectiveInterval = isAndroidMobile ? Math.max(15_000, interval - 4_000) : interval;
      if (!manual && Date.now() - (Number(kmLastAutoCycleAt) || 0) < effectiveInterval) return { ok: true, skipped: true };
      if (!manual && !state.currentSettings.masterEnabled) return { ok: true, skipped: true };
      if (!manual && getApiCooldownRemainingMs() > 0) return { ok: true, skipped: true, reason: 'cooldown' };
      await chrome.storage.local.set({ kmLastAutoCycleAt: Date.now() });
      return executeCycle(manual);
    });
  } catch (err) {
    return { ok: false, error: errorText(err) };
  }
}

export interface CycleSummary {
  opened: number;
  recycledCopies: number;
  listed: number;
  bought: number;
  repriced: number;
  playedGames?: number;
}

async function settle<T>(run: () => Promise<T>): Promise<PromiseSettledResult<T>> {
  try {
    return { status: 'fulfilled', value: await run() };
  } catch (reason) {
    return { status: 'rejected', reason };
  }
}

/** Recycling and selling work on disjoint cards; one shared ledger keeps them from spending the same copy twice. */
async function runMarketStage(dashboard: DashboardInput, summary: CycleSummary): Promise<boolean> {
  const { autoRecycleEnabled, autoSellEnabled, multiAccountSafeMode } = state.currentSettings;
  const book = await loadCardLedger();
  const sequential = Boolean(multiAccountSafeMode || globalThis.__kmAndroidShimReady);
  const runRecycle = () => (autoRecycleEnabled ? executeAutoRecycle(dashboard, book) : Promise.resolve(null));
  const runSell = () => (autoSellEnabled ? executeAutoSell(dashboard, book) : Promise.resolve(null));
  const [recycled, sold] = sequential
    ? [await settle(runRecycle), await settle(runSell)]
    : await Promise.allSettled([runRecycle(), runSell()]);
  if (recycled.status === 'rejected') await appendJournal('error', `Recyclage auto interrompu : ${recycled.reason?.message || recycled.reason}`);
  if (sold.status === 'rejected') await appendJournal('error', `Vente auto interrompue : ${sold.reason?.message || sold.reason}`);
  if (recycled.status === 'fulfilled' && recycled.value) summary.recycledCopies += recycled.value.recycledCopies;
  if (sold.status === 'fulfilled' && sold.value) {
    summary.listed += sold.value.listedCount;
    summary.repriced += sold.value.repriced;
    summary.recycledCopies += sold.value.recycledCopies;
  }
  return summary.recycledCopies > 0 || summary.listed > 0 || summary.repriced > 0;
}

/** Lists the owned copy of cards just bought for resale, right after the cycle in progress if there is one. */
export async function sellAfterPurchase(manual: boolean): Promise<void> {
  await navigator.locks.request('kyara-manager-cycle', async () => {
    const { autoSellEnabled, masterEnabled } = state.currentSettings;
    if (state.disposed || !autoSellEnabled || (!manual && !masterEnabled)) return;
    state.abortWhenMasterOff = !manual;
    try {
      const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
      if (!dashboard.authenticated) return;
      const sold = await executeAutoSell(dashboard);
      if (sold.listedCount > 0) await refreshDashboardSnapshot({ forcePrices: false });
    } catch (err) {
      await appendJournal('error', `Vente après achat : ${errorText(err)}`);
    } finally {
      state.abortWhenMasterOff = false;
    }
  });
}

async function executeCycle(manual: boolean): Promise<CycleResult> {
  if (state.isCycleRunning) {
    return { ok: false, error: "Un cycle d'automatisation est déjà en cours." };
  }
  state.isCycleRunning = true;
  state.cycleProblem = null;
  state.abortWhenMasterOff = !manual;
  try {
    await loadSettings();
    if (!manual && !state.currentSettings.masterEnabled) {
      return { ok: true, skipped: true };
    }

    let dashboard = await refreshDashboardSnapshot({ forcePrices: false, scanMarketDeals: false });
    if (!dashboard.authenticated) {
      return { ok: false, error: dashboard.error };
    }

    const summary: CycleSummary = { opened: 0, recycledCopies: 0, listed: 0, bought: 0, repriced: 0 };
    const canContinue = () => manual || state.currentSettings.masterEnabled;
    const settings = state.currentSettings;

    // Stage 1: Boosters & Missions run in parallel FIRST
    let dirty = false;
    const blockLiveBoosterNav = state.isGamesRunning || isMiniGameRoute() || typeof document === 'undefined';
    const openingTasks: Array<{ label: string; run: Promise<void> }> = [];
    if (canContinue() && settings.autoBoosterEnabled) {
      openingTasks.push({
        label: 'Ouverture des boosters',
        run: (blockLiveBoosterNav
          ? executeAutoOpenBoosters(dashboard, { backgroundOnly: true })
          : executeAutoOpenBoosters(dashboard)
        ).then((res) => {
          summary.opened = res.openedCount;
          dirty ||= res.openedCount > 0;
        })
      });
    }
    if (canContinue() && settings.autoClaimMissionsEnabled) {
      openingTasks.push({
        label: 'Récompenses de missions',
        run: executeAutoClaimMissions(dashboard).then((res) => {
          dirty ||= res.claimed;
        })
      });
    }
    if (canContinue() && settings.autoClaimAdventEnabled !== false) {
      openingTasks.push({
        label: "Calendrier de l'Avent",
        run: executeAutoClaimAdvent().then((res) => {
          dirty ||= res.claimedCount > 0;
        })
      });
    }
    if (openingTasks.length > 0) {
      const outcomes = await Promise.allSettled(openingTasks.map((task) => task.run));
      for (const [index, outcome] of outcomes.entries()) {
        if (outcome.status === 'rejected') {
          await appendJournal('error', `${openingTasks[index].label} : ${outcome.reason?.message || outcome.reason}`);
        }
      }
    }

    // If boosters were opened, refresh dashboard snapshot so newly pulled duplicates
    // are immediately available for recycling or selling in the same cycle!
    if (summary.opened > 0) {
      dashboard = await refreshDashboardSnapshot({ forcePrices: false });
      dirty = false;
    }

    // Stage 2: Market stage (Recycle & Sell)
    if (canContinue() && (settings.autoRecycleEnabled || settings.autoSellEnabled)) {
      try {
        const changed = await runMarketStage(dashboard, summary);
        dirty ||= changed;
      } catch (err) {
        await appendJournal('error', `Recyclage et vente : ${errorText(err)}`);
      }
    }

    // Stage 3: Buying stage
    if (canContinue() && isMarketBuyEnabled(settings)) {
      // Buying spends Chakra, so it starts from the balance left by the previous tasks.
      if (dirty) {
        dashboard = await refreshDashboardSnapshot({ forcePrices: false });
        dirty = false;
      }
      try {
        const buyRes = await navigator.locks.request(
          'kyara-manager-domain-market-buy',
          { ifAvailable: !manual },
          async (lock) => {
            return lock ? executeAutoBuy(dashboard, { manual }) : null;
          }
        );
        summary.bought = buyRes?.boughtCount ?? 0;
        dirty = summary.bought > 0;
        if (buyRes?.resellable && settings.autoSellEnabled && canContinue()) {
          dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          summary.listed += (await executeAutoSell(dashboard)).listedCount;
        }
      } catch (err) {
        await appendJournal('error', `Achats auto : ${errorText(err)}`);
      }
    }

    // Stage 4: Game Room Farming (Main du Jour + solo ticket grind)
    const skipAutoGamesForActiveSession = !manual && (state.isGamesRunning || isMiniGameRoute());
    // Games play in a page; the headless engine (no document) always leaves them to the games view.
    const delegateAutoGamesToWorkerTab = typeof document === 'undefined' || (!manual && settings.autoGamesDedicatedTab !== false);
    if (
      !skipAutoGamesForActiveSession &&
      !delegateAutoGamesToWorkerTab &&
      canContinue() &&
      settings.autoGamesEnabled &&
      dashboard?.arcade?.enabled &&
      !dashboard.arcade.blocked &&
      ((dashboard.arcade.today ?? 0) < (dashboard.arcade.dayCap ?? 60)) &&
      ((dashboard.arcade.week ?? 0) < (dashboard.arcade.weekCap ?? 300))
    ) {
      try {
        const gameRes = await runDomainTask('games', () =>
          runSpaPilotTask('games', async () => {
            state.isGamesRunning = true;
            try {
              return await executeAutoGames(dashboard, { manual: false });
            } finally {
              state.isGamesRunning = false;
            }
          })
        );
        if ((gameRes?.playedGames ?? 0) > 0) {
          summary.playedGames = gameRes.playedGames;
          dirty = true;
        }
      } catch (err) {
        await appendJournal('error', `Salle de Jeux auto : ${errorText(err)}`);
      }
    }

    if (dirty) dashboard = await refreshDashboardSnapshot({ forcePrices: false });
    // Read through a cast: appendJournal fills it while the tasks run, which TypeScript cannot see.
    const problem = state.cycleProblem as { kind: string; text: string } | null;
    const didNothing = Object.values(summary).every((n) => !n);
    return { ok: true, summary, dashboard, ...(problem && (problem.kind === 'error' || didNothing) ? { problem: problem.text } : {}) };
  } catch (err) {
    await appendJournal('error', `Erreur cycle auto : ${errorText(err)}`);
    return { ok: false, error: errorText(err) };
  } finally {
    state.abortWhenMasterOff = false;
    state.isCycleRunning = false;
  }
}
