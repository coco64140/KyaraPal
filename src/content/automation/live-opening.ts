import type { DashboardInput } from '../../types/kyara';
import { kyaraApi } from '../api';
import { errorText } from '../errors';
import { state } from '../state';
import { isMiniGameRoute, runSpaPilotTask } from '../operations';
import { recordCumulativeMetric, appendJournal, recordBestPulls } from '../journal';
import { recordMythicOpenings } from '../openings';
import { sleep, newRequestId, notifyDesktop } from '../utils';
import { setHudStatusText } from '../hud';
import { navigateSpaTo, waitForElement } from './spa-navigator';
import { refreshDashboardSnapshot } from '../snapshot';
import { RARITIES } from '../../lib/analytics/constants';
import { PITY_CAP } from '../../lib/analytics/card-goal';
import type { BoosterPack, BoosterRecommendations, Rarity } from '../../types/kyara';
import type { PackOpenResult, PulledCard } from '../types';

function isManualOpeningActive(): boolean {
  return (
    (state.lastManualPullAt > 0 && Date.now() - state.lastManualPullAt < 15_000) ||
    (typeof document !== 'undefined' && Boolean(document.querySelector('.reveal')))
  );
}

export function isBackgroundBoosterContext(): boolean {
  if (globalThis.__kmAndroidShimReady === true && globalThis.__kmMobileLiveVisible !== true) return true;
  // No document at all: the headless engine (src/engine/headless.ts) has no page to pilot.
  return typeof document === 'undefined' || document.visibilityState === 'hidden';
}

async function recordOpenedPulls(
  pulledCards: PulledCard[],
  openedCount: number,
  packName: string,
  liveMode: boolean,
  pullId?: string
): Promise<number> {
  const newCards = pulledCards.filter((c) => c.isNew);
  const minRank = RARITIES.indexOf(state.currentSettings.notifyMinRarity || 'L');
  const highRarity = pulledCards.filter((c) => RARITIES.indexOf(c.rarity as Rarity) >= Math.max(0, minRank));
  const raritySummary = RARITIES.map((r) => {
    const n = pulledCards.filter((c) => c.rarity === r).length;
    return n > 0 ? `${r}×${n}` : null;
  }).filter(Boolean).join(' ');

  await recordCumulativeMetric({
    boostersOpenedCount: openedCount,
    newCardsPulledCount: newCards.length,
    mythicsPulledCount: pulledCards.filter((c) => c.rarity === 'M').length,
    legendariesPulledCount: pulledCards.filter((c) => c.rarity === 'L').length
  });

  const msg = liveMode
    ? `Booster « ${packName} » ouvert en live (×${openedCount}) : ${newCards.length} nouveau(x) perso(s)${raritySummary ? ` (${raritySummary})` : ''}`
    : `Booster « ${packName} » ×${openedCount} ouvert : ${newCards.length} nouveau(x) perso(s) (${raritySummary})`;
  await appendJournal('open', msg);

  if (highRarity.length > 0) {
    const names = highRarity.map((c) => `${c.name} [${c.rarity}]`).join(', ');
    notifyDesktop('Tirage à signaler !', `Obtenu dans ${packName} : ${names}`, 'km-pull');
  }
  await recordBestPulls(pulledCards, packName, pullId ? { pullId } : undefined);
  return newCards.length;
}

function isFreeOpenButton(btn: HTMLButtonElement): boolean {
  const txt = (btn.innerText || '').trim();
  const html = btn.innerHTML || '';
  const isFree =
    /Free|Gratuit|Gratis/i.test(txt) ||
    /Free|Gratuit|Gratis/i.test(html) ||
    btn.classList.contains('free') ||
    btn.classList.contains('btn-free');
  const hasChakra = /◆|Chakra/i.test(txt) || /◆|Chakra/i.test(html);
  return isFree && !hasChakra;
}

/** `maxChakra` is what the openings may cost: 0 for free packs only. */
export async function fallbackApiOpenBooster(
  packId: string,
  packName: string,
  countToOpen = 1,
  maxChakra = 0
): Promise<{ openedCount: number; newCardsCount: number; pulledIds?: number[] }> {
  if (state.currentSettings.dryRun) {
    await appendJournal('open', `[SIMULATION] Ouvrirait ${countToOpen}× « ${packName} »`);
    return { openedCount: 0, newCardsCount: 0 };
  }
  const reqId = newRequestId();
  const prevLiveOpening = state.isLiveOpening;
  state.isLiveOpening = true;
  let results: PackOpenResult[] = [];
  try {
    if (countToOpen <= 1) {
      const single = await kyaraApi<PackOpenResult | null>(`/packs/${encodeURIComponent(packId)}/open`, {
        method: 'POST', withPass: true, priority: 'high', extraHeaders: { 'x-request-id': reqId }, body: { maxChakra }
      });
      if (single) results = [single];
    } else {
      const many = await kyaraApi<{ results?: PackOpenResult[] } | null>(`/packs/${encodeURIComponent(packId)}/open-many`, {
        method: 'POST', withPass: true, priority: 'high', extraHeaders: { 'x-request-id': reqId }, body: { count: Math.min(10, countToOpen), maxChakra }
      });
      results = Array.isArray(many?.results) ? many.results : [];
    }
  } finally {
    state.isLiveOpening = prevLiveOpening;
  }

  await recordMythicOpenings(packId, results);
  const pulledCards = results.flatMap((r) => r.cards || []);
  const newCardsCount = results.length > 0 ? await recordOpenedPulls(pulledCards, results.length, packName, false, reqId) : 0;
  return { openedCount: results.length, newCardsCount, pulledIds: pulledCards.map((c) => Number(c.characterId ?? c.id)) };
}

export async function pilotLiveBoosterOpening(
  packId: string,
  packName: string,
  requestedCount = 1
): Promise<{ openedCount: number; newCardsCount: number; busy?: boolean; blockedForChakra?: boolean; deferredForGame?: boolean }> {
  if (state.currentSettings.dryRun) {
    await appendJournal('open', `[SIMULATION] Ouvrirait ${requestedCount}× « ${packName} »`);
    return { openedCount: 0, newCardsCount: 0 };
  }
  if (state.isGamesRunning) {
    return { openedCount: 0, newCardsCount: 0, busy: true, deferredForGame: true };
  }
  if (isMiniGameRoute()) {
    return { openedCount: 0, newCardsCount: 0, deferredForGame: true };
  }
  if (isBackgroundBoosterContext()) {
    return fallbackApiOpenBooster(packId, packName, requestedCount);
  }
  if (state.isLiveOpening || isManualOpeningActive()) {
    return { openedCount: 0, newCardsCount: 0, busy: true };
  }

  return runSpaPilotTask('boosters', async () => {
    if (state.isGamesRunning) {
      return { openedCount: 0, newCardsCount: 0, busy: true, deferredForGame: true };
    }
    if (isMiniGameRoute()) {
      return { openedCount: 0, newCardsCount: 0, deferredForGame: true };
    }
    if (state.isLiveOpening || isManualOpeningActive()) {
      return { openedCount: 0, newCardsCount: 0, busy: true };
    }
    return runLiveBoosterOpeningFlow(packId, packName, requestedCount);
  });
}

async function runLiveBoosterOpeningFlow(
  packId: string,
  packName: string,
  requestedCount = 1
): Promise<{ openedCount: number; newCardsCount: number; busy?: boolean; blockedForChakra?: boolean }> {
  if (isManualOpeningActive()) {
    return { openedCount: 0, newCardsCount: 0, busy: true };
  }
  state.isLiveOpening = true;
  setHudStatusText(`Ouverture live : ${packName}…`);

  try {
    const targetPath = `/ouvrir/${encodeURIComponent(packId)}`;
    if (!await navigateSpaTo(targetPath, { owner: 'boosters' })) {
      return await fallbackApiOpenBooster(packId, packName, requestedCount);
    }

    const openModalCloseBtn = document.querySelector(
      ".modal .close, button.close, [class*='modal'] [class*='close'], button[aria-label='Close'], .overlay [class*='close']"
    ) as HTMLElement | null;
    if (openModalCloseBtn && !(openModalCloseBtn as HTMLButtonElement).disabled) {
      openModalCloseBtn.click();
      await sleep(200);
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));

    const summaryAgainBtn = document.querySelector('.summary button, button.again, button.btn-again') as HTMLElement | null;
    if (summaryAgainBtn && !(summaryAgainBtn as HTMLButtonElement).disabled) {
      // "Again" can initiate another opening immediately. Use the capped API instead.
      return await fallbackApiOpenBooster(packId, packName, requestedCount);
    }

    await waitForElement('.multi, button.btn.btn-open, button.btn-open, button.btn', {
      timeoutMs: 6500
    });

    const targetMult = requestedCount >= 10 ? 10 : requestedCount >= 5 ? 5 : 1;
    const multButtons = Array.from(
      document.querySelectorAll(".multi button, button.mult, [class*='multi'] button")
    ) as HTMLElement[];
    if (multButtons.length > 0) {
      const matchBtn =
        multButtons.find((b) => {
          const txt = (b.textContent || '').trim();
          return txt === `×${targetMult}` || txt === `x${targetMult}`;
        }) ||
        multButtons.find((b) => {
          const txt = (b.textContent || '').trim();
          return txt === '×1' || txt === 'x1';
        });

      if (!matchBtn) return await fallbackApiOpenBooster(packId, packName, requestedCount);

      if (matchBtn && !matchBtn.classList.contains('on') && !matchBtn.classList.contains('active')) {
        matchBtn.click();
        await sleep(250);
      }
    }

    const scanCandidateButtons = (): HTMLButtonElement[] =>
      (Array.from(document.querySelectorAll('button.btn.btn-open, button.btn-open, button.btn, button')) as HTMLButtonElement[])
        .filter((btn) => !btn.disabled && (btn.offsetWidth > 0 || btn.offsetHeight > 0));

    let openBtn = scanCandidateButtons().find(isFreeOpenButton);
    if (!openBtn) {
      const force1 = multButtons.find((b) => {
        const txt = (b.textContent || '').trim();
        return txt === '×1' || txt === 'x1';
      });
      if (force1 && !force1.classList.contains('on') && !force1.classList.contains('active')) {
        force1.click();
        await sleep(250);
        openBtn = scanCandidateButtons().find(isFreeOpenButton);
      }
    }

    if (!openBtn) {
      return await fallbackApiOpenBooster(packId, packName, requestedCount);
    }

    const openDialog = document.querySelector('dialog[open], .modal, .card-zoom') as HTMLDialogElement | null;
    if (openDialog) {
      try { if (typeof openDialog.close === 'function') openDialog.close(); } catch {}
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      await sleep(250);
    }

    let btnText = (openBtn.innerText || '').trim();
    let btnHtml = openBtn.innerHTML || '';
    if (/◆|Chakra/i.test(btnText) || /◆|Chakra/i.test(btnHtml)) {
      const mButtons = Array.from(document.querySelectorAll('button')).filter((b) => /^×\d+$/.test((b.innerText || '').trim()));
      const safeMultiplier = mButtons.find((b) => (b.innerText || '').trim() === '×1') || mButtons[0];
      if (safeMultiplier) {
        safeMultiplier.click();
        await sleep(300);
        const refreshedOpen = Array.from(document.querySelectorAll('button')).find((b) =>
          /Open again|Ouvrir à nouveau|Abrir de nuevo|Open Free|Ouvrir gratuit/i.test((b.innerText || '').trim())
        );
        if (refreshedOpen) openBtn = refreshedOpen;
      }
    }

    btnText = (openBtn.innerText || '').trim();
    btnHtml = openBtn.innerHTML || '';
    const isExplicitlyFree =
      /Free|Gratuit|Gratis/i.test(btnText) ||
      /Free|Gratuit|Gratis/i.test(btnHtml) ||
      openBtn.classList.contains('free') ||
      openBtn.classList.contains('btn-free');
    const containsChakraPrice = /◆|Chakra/i.test(btnText) || /◆|Chakra/i.test(btnHtml);

    if (!isExplicitlyFree || containsChakraPrice) {
      try {
        const apiRes = await fallbackApiOpenBooster(packId, packName, requestedCount);
        if (apiRes && apiRes.openedCount > 0) {
          return apiRes;
        }
      } catch {}

      await appendJournal(
        'warn',
        `SÉCURITÉ 0 ◆ : Ce booster n'est pas gratuit (« ${btnText.replace(/\n/g, ' ')} »). Ouverture annulée pour protéger votre Chakra !`
      );
      notifyDesktop(
        'Garde-fou 0 ◆ actif',
        `Ouverture annulée : ce booster requiert du Chakra (« ${btnText.replace(/\n/g, ' ')} »).`,
        'km-guard'
      );
      return { openedCount: 0, newCardsCount: 0, blockedForChakra: true };
    }

    const freeLeftMatch = btnText.match(/(\d+)\s*(?:left|restant|restante)/i);
    const detectedFreeLeft = freeLeftMatch ? parseInt(freeLeftMatch[1], 10) : null;
    if (detectedFreeLeft !== null && detectedFreeLeft <= 0) {
      await appendJournal('warn', "SÉCURITÉ 0 ◆ : Aucun booster gratuit restant détecté sur l'interface. Clic annulé !");
      return { openedCount: 0, newCardsCount: 0, blockedForChakra: true };
    }

    const pullTimestampBefore = Date.now();
    openBtn.click();

    const stageReached = await waitForElement('.reveal, .summary', { timeoutMs: 14000 });
    if (!stageReached) {
      const capturedPull = state.lastPullEvents.some((e) => !e.consumed && e.at >= pullTimestampBefore);
      if (!capturedPull) {
        return await fallbackApiOpenBooster(packId, packName, requestedCount);
      }
    }

    const revealStart = Date.now();
    let lastStepAttr: string | null = null;
    let sameStepCount = 0;

    while (stageReached && Date.now() - revealStart < 55000) {
      if (document.querySelector('.summary')) {
        break;
      }

      const activeModal = document.querySelector(".modal, .card-preview, .card-zoom, dialog[open], .wo, [class*='overlay']") as HTMLElement | null;
      if (activeModal && (activeModal.offsetWidth > 0 || activeModal.offsetHeight > 0)) {
        const dismissBtn = activeModal.querySelector("button.close, button[aria-label='Close'], [class*='close'], button.skip") as HTMLElement | null;
        if (dismissBtn) {
          try { dismissBtn.click(); } catch {}
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        await sleep(250);
      }

      const revealAllBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        /Reveal all|Tout révéler|Revelar todo/i.test((b.innerText || '').trim())
      );
      if (revealAllBtn) {
        revealAllBtn.click();
        await sleep(500);
        if (document.querySelector('.summary')) break;
      }

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
      const deckEl = document.querySelector('.reveal .deck, .deck');
      if (deckEl) {
        deckEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
        const stepAttr = deckEl.getAttribute('data-step') || '';
        if (stepAttr === lastStepAttr) {
          sameStepCount++;
          if (sameStepCount >= 2) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
            const globalSkip = document.querySelector('.reveal button.skip, button.skip, button.reveal-all, .btn-skip') as HTMLElement | null;
            if (globalSkip) globalSkip.click();
          }
        } else {
          lastStepAttr = stepAttr;
          sameStepCount = 0;
        }
      }
      await sleep(550);
    }

    const leftoverDialogs = document.querySelectorAll('dialog[open], .modal, .card-preview, .card-zoom');
    for (const d of Array.from(leftoverDialogs)) {
      try { if (typeof (d as HTMLDialogElement).close === 'function') (d as HTMLDialogElement).close(); } catch {}
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    }

    const pullEntry = state.lastPullEvents.find((e) => !e.consumed && e.at >= pullTimestampBefore) || null;
    if (pullEntry) pullEntry.consumed = true;
    const recentPull = pullEntry?.detail || null;
    const pullId = pullEntry?.pullId || (typeof recentPull?.__kmPullId === 'string' ? recentPull.__kmPullId : undefined);
    const results = Array.isArray(recentPull?.results) ? recentPull.results : recentPull?.cards ? [recentPull] : [];
    const pulledCards = (results as PackOpenResult[]).flatMap((result) => Array.isArray(result.cards) ? result.cards : []);
    const openedCount = results.length;
    if (!openedCount) {
      await appendJournal('warn', 'Ouverture non confirmée par Kyara. Aucun tirage ajouté aux statistiques.');
      return { openedCount: 0, newCardsCount: 0 };
    }

    await recordMythicOpenings(packId, results as PackOpenResult[]);
    const newCardsCount = await recordOpenedPulls(pulledCards, openedCount, packName, true, pullId);
    await refreshDashboardSnapshot({ forcePrices: false }).catch(() => null);

    return { openedCount, newCardsCount };
  } catch (err) {
    await appendJournal('warn', `Ouverture live « ${packName} » interrompue : ${errorText(err)}`);
    return { openedCount: 0, newCardsCount: 0 };
  } finally {
    state.isLiveOpening = false;
  }
}

function isPityHold(dashboard: DashboardInput | null | undefined): boolean {
  return dashboard?.me?.pityKnown === false || Number(dashboard?.me?.pity ?? 0) >= PITY_CAP - 1;
}

export async function executeAutoOpenBoosters(
  dashboard: DashboardInput,
  options?: { backgroundOnly?: boolean }
): Promise<{ openedCount: number; newCardsCount: number; targetPack?: BoosterPack; deferredForGame?: boolean }> {
  let boosters = dashboard?.boosters as BoosterRecommendations | undefined;
  let openedCount = 0;
  let newCardsCount = 0;
  if (!boosters) return { openedCount, newCardsCount };

  const openBoosterStep = async (
    packId: string,
    packName: string,
    count: number
  ): Promise<{ openedCount: number; newCardsCount: number; deferredForGame?: boolean }> => {
    if (Boolean(options?.backgroundOnly) || isBackgroundBoosterContext() || state.isGamesRunning || isMiniGameRoute()) {
      try {
        return await fallbackApiOpenBooster(packId, packName, count);
      } catch (err) {
        await appendJournal('warn', `Ouverture API « ${packName} » interrompue : ${errorText(err)}`);
        return { openedCount: 0, newCardsCount: 0 };
      }
    }
    if (isManualOpeningActive()) {
      return { openedCount: 0, newCardsCount: 0 };
    }
    return pilotLiveBoosterOpening(packId, packName, count);
  };

  // The 250th opening is a guaranteed Mythic: the player opens it by hand, the desktop app sends the alert.
  // An unknown pity reads 0: opening then could burn the guaranteed Mythic, so hold until Kyara says it.
  if (isPityHold(dashboard)) return { openedCount, newCardsCount };

  let deferredForGame = false;
  if (state.currentSettings.autoOpenDailyPack !== false) {
    const dailyPack = (boosters.all || []).find((p) => p.packId === 'daily');
    if (dailyPack?.canOpenNow) {
      const dailyRes = await openBoosterStep('daily', dailyPack.name || 'Pack du Jour', 1);
      openedCount += dailyRes.openedCount;
      newCardsCount += dailyRes.newCardsCount;
      deferredForGame ||= Boolean(dailyRes.deferredForGame);
      if (dailyRes.openedCount > 0) {
        dashboard = await refreshDashboardSnapshot({ forcePrices: false });
        boosters = dashboard.boosters as BoosterRecommendations;
      }
    }
  }

  const baseTargetPack = state.currentSettings.renaissanceFocusEnabled && state.currentSettings.autoOpenMode !== 'custom'
    ? boosters.recommendedRenaissance || boosters.all?.[0] || boosters.recommendedNew
    : state.currentSettings.autoBoosterStrategy === 'ev' || state.currentSettings.autoOpenMode === 'recommended_ev'
      ? boosters.recommendedEv
      : boosters.all?.[0] || boosters.recommendedNew;
  let targetPack: BoosterPack | null | undefined = baseTargetPack;
  if (boosters.isGoldenNext && boosters.recommendedGolden && state.currentSettings.autoOpenGoldenSniper !== false && !boosters.isPityNear && state.currentSettings.autoOpenMode !== 'custom') {
    targetPack = boosters.recommendedGolden;
  }
  if (boosters.isPityNear && boosters.recommendedPity && state.currentSettings.autoOpenPitySniper !== false && state.currentSettings.autoOpenMode !== 'custom') {
    targetPack = boosters.recommendedPity;
  }
  if (state.currentSettings.autoOpenMode === 'custom' && state.currentSettings.autoOpenCustomPackId) {
    targetPack = boosters.all.find((p) => p.packId === state.currentSettings.autoOpenCustomPackId);
  }
  if (!targetPack?.canOpenNow || (targetPack.packId === 'daily' && openedCount > 0)) {
    return { openedCount, newCardsCount, ...(deferredForGame ? { deferredForGame: true } : {}) };
  }

  const useBonusPacks = state.currentSettings.autoOpenUseBonusPacks === true;
  if (!useBonusPacks && targetPack.packId !== 'daily' && (targetPack.grantOnly || !targetPack.usesFreePacks)) {
    return { openedCount, newCardsCount, targetPack, ...(deferredForGame ? { deferredForGame: true } : {}) };
  }

  const regularFree = Math.max(0, Number(dashboard?.me?.freePacks) || 0);
  const reserve = targetPack.usesFreePacks
    ? Math.min(regularFree, Math.max(0, Number(state.currentSettings.autoBoosterReserveFree) || 0))
    : 0;
  const baseAvailable = useBonusPacks
    ? Math.max(0, Number(targetPack.openableFreeCount) || 0)
    : targetPack.packId === 'daily'
      ? Math.max(0, Number(targetPack.openableFreeCount) || 0)
      : Math.min(regularFree, Number(targetPack.autoOpenableFreeCount ?? regularFree));
  const freeAvailable = Math.max(0, baseAvailable - reserve);
  const minBatch = Math.max(1, Math.min(10, Number(state.currentSettings.autoOpenMinBatch) || 1));
  const isGaugeFull = Number(dashboard?.me?.freePacks) >= Number(dashboard?.me?.freePacksMax ?? 10);
  const rawGoldenIn = dashboard?.me?.goldenIn;
  const goldenIn = rawGoldenIn !== null && rawGoldenIn !== undefined && (rawGoldenIn as unknown) !== '' ? Number(rawGoldenIn) : null;
  const pity = Number(dashboard?.me?.pity ?? 0);
  if (isPityHold(dashboard)) return { openedCount, newCardsCount, targetPack, ...(deferredForGame ? { deferredForGame: true } : {}) };
  const isSniperExact = Boolean(
    (boosters.isGoldenNext && state.currentSettings.autoOpenGoldenSniper !== false) ||
    (pity >= 249 && state.currentSettings.autoOpenPitySniper !== false)
  );
  if (!freeAvailable || (freeAvailable < minBatch && !isGaugeFull && !isSniperExact)) {
    return { openedCount, newCardsCount, targetPack, ...(deferredForGame ? { deferredForGame: true } : {}) };
  }

  let countToOpen = Math.min(10, freeAvailable);
  // If we switched away from baseTargetPack solely for the exact Golden (10th) or Pity (250th) pull, open 1 exact sniper booster
  if (isSniperExact && baseTargetPack && baseTargetPack.packId !== targetPack.packId) {
    countToOpen = 1;
  } else if (
    goldenIn !== null &&
    Number.isFinite(goldenIn) &&
    goldenIn > 1 &&
    state.currentSettings.autoOpenGoldenSniper !== false &&
    boosters.recommendedGolden &&
    boosters.recommendedGolden.packId !== targetPack.packId
  ) {
    // Stop right before the 10th Golden Booster so it isn't burned inside a batch on a lower-EV pack
    countToOpen = Math.max(1, Math.min(countToOpen, goldenIn - 1));
  }
  if (
    boosters.isPityNear &&
    targetPack.packId === boosters.recommendedPity?.packId &&
    baseTargetPack &&
    baseTargetPack.packId !== targetPack.packId
  ) {
    countToOpen = Math.min(countToOpen, Math.max(1, 250 - pity));
  }
  // Never let a batch reach the guaranteed Mythic.
  countToOpen = Math.min(countToOpen, PITY_CAP - 1 - pity);

  if (deferredForGame) {
    return { openedCount, newCardsCount, targetPack, deferredForGame: true };
  }
  const liveRes = await openBoosterStep(targetPack.packId, targetPack.name, countToOpen);
  return {
    openedCount: openedCount + liveRes.openedCount,
    newCardsCount: newCardsCount + liveRes.newCardsCount,
    targetPack,
    ...(liveRes.deferredForGame ? { deferredForGame: true } : {})
  };
}
