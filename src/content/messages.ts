import type { ApiListing, DashboardState, Rarity, RecycleResponse, ResaleDeal } from '../types/kyara';
import type { Approval } from '../lib/approvals';
import type { WishlistEntry } from './scanner';
import { kyaraApi } from './api';
import { addSpentToday, answerApproval, findPending, forgetApproval } from './approvals';
import { errorText } from './errors';
import { state } from './state';
import { appendJournal, DEFAULT_CUMULATIVE_STATS, recordCumulativeMetric } from './journal';
import { refreshDashboardSnapshot, type RefreshSnapshotOptions } from './snapshot';
import { runAutomationCycle } from './automation/cycle';
import { runMarketWatchTick } from './automation/market-watcher';
import { executeAutoSell } from './automation/auto-sell';
import { executeAutoRecycle, recycleCopies } from './automation/auto-recycle';
import { executeAutoOpenBoosters, pilotLiveBoosterOpening } from './automation/live-opening';
import { executeBatchMissingBuy, previewBatchMissingBuy } from './automation/batch-buy';
import { recordFlip, recordUnsoldListing } from './automation/flips';
import { findBargains, readSpendable } from './automation/bargains';
import { sellThenBuy } from './automation/trade';
import { fetchLiveStats } from './automation/sell-live';
import { openForCard, readCardGoal } from './automation/card-goal';
import { runtimeCache } from './cache';
import { DEFAULT_RECYCLE_VALUES } from '../lib/analytics/constants';
import type { CardPrices } from '../types/messages';
import { placeBatchBuyOrders, placeBuyOrder, scanBuyOrderOpportunities } from './automation/buy-orders';
import { executeAutoGames } from './automation/games';
import { isMiniGameRoute, runDomainTask, runSpaPilotTask, type TaskDomain } from './operations';
import { getCardAvailability, isInterrupted, loadCardLedger, positiveInteger } from './safety';
import { computeSpareCopies } from '../lib/analytics/fees';
import { evaluateDuplicate, salePrices } from '../lib/analytics/duplicates';
import { fulfilled, mapLimit } from '../lib/concurrency';
import { mergeSettings, pilotSettings, type KyaraSettings } from '../types/settings';
import { handleTradeCommand } from './trade-commands';

const MAX_PRICED_CARDS = 60;

/** Price of an offer still there at no more than `maxPrice`. */
async function readOffer(listingId: string, maxPrice: number): Promise<number> {
  const listing = await kyaraApi<ApiListing | null>(`/market/listings/${encodeURIComponent(listingId)}`);
  const price = Number(listing?.type === 'fixed' ? listing.price : listing?.buyoutPrice);
  if (listing?.status !== 'active' || listing?.isMine || !Number.isFinite(price) || price <= 0 || price > maxPrice) {
    throw new Error('Annonce indisponible ou prix modifié. Actualise le marché.');
  }
  return price;
}

/** Buys a listing if it is still there at no more than `maxPrice`, and returns the price paid. */
async function buyListing(listingId: string, maxPrice: number, resale?: Pick<ResaleDeal, 'characterId' | 'name' | 'target' | 'isInvest'> & { rarity?: string }): Promise<number> {
  const paid = await readOffer(listingId, maxPrice);
  await kyaraApi(`/market/listings/${encodeURIComponent(listingId)}/buy`, { method: 'POST', withPass: true });
  if (resale) {
    await recordFlip({ characterId: resale.characterId, name: resale.name, rarity: resale.rarity as Rarity, paid, target: resale.target, ...(resale.isInvest ? { isInvest: true } : {}) });
  }
  return paid;
}

/** An accepted trade: the owned copy goes on sale first. Returns the price paid for the other one. */
async function tradeApproved(request: Approval, target: number): Promise<number> {
  const buyPrice = await readOffer(String(request.listingId), request.amount);
  const trade = await sellThenBuy({ ...request, rarity: request.rarity as Rarity, listingId: String(request.listingId), buyPrice, target });
  if (!trade) throw new Error("Échange abandonné : ton exemplaire ne peut pas être mis en vente à un bon prix pour l'instant.");
  if (trade.paid === null) throw new Error(`Doublon déjà parti. Ta carte reste en vente à ${trade.price} ◆.`);
  return trade.paid;
}

/** For a purchase the player decided on: the daily limit only holds back the pilot. */
async function checkSpendable(amount: number): Promise<void> {
  if (state.currentSettings.dryRun) throw new Error("Simulation active : rien n'est acheté.");
  if (!((await readSpendable()) >= amount)) throw new Error(`Cet achat entamerait ta réserve de ${Number(state.currentSettings.autoMarketReserveChakra) || 0} ◆.`);
}

/** Buys at once, since a good listing does not wait for the pilot's next pass. */
async function buyApproved(request: Approval): Promise<void> {
  await checkSpendable(request.amount);
  // Dropped whatever happens: if the card is still for sale, the pilot asks again.
  await forgetApproval(request);
  const paid = request.target ? await tradeApproved(request, request.target) : await buyListing(String(request.listingId), request.amount);
  await addSpentToday(paid);
  await appendJournal('buy', `Achat accepté : ${request.name} [${request.rarity}] pour ${paid} ◆`, { characterId: request.characterId, name: request.name, rarity: request.rarity, price: paid });
  await refreshDashboardSnapshot({ forcePrices: false });
}

function getLiveBoosterGameBlockError(): string | null {
  if (state.isGamesRunning) {
    return "Farm Salle de Jeux en cours : attends la fin ou coupe le farm avant d'ouvrir en live.";
  }
  if (isMiniGameRoute()) {
    return "Mini-jeu en cours sur cet onglet : quitte la partie avant d'ouvrir un booster en live.";
  }
  return null;
}

async function refreshAfterAction(options: RefreshSnapshotOptions = {}): Promise<DashboardState | undefined> {
  try { return await refreshDashboardSnapshot(options); }
  catch (err) {
    await appendJournal('warn', `Action confirmée, mais actualisation impossible : ${errorText(err)}`);
    return undefined;
  }
}

export function setupMessageListener(): () => void {
  const listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (message, _sender, sendResponse) => {
    if (message?.type === 'km:ping') {
      sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
      return false;
    }
    if (message?.type === 'km:prepare-update') {
      state.updatePending = true;
      sendResponse({
        ok: true,
        busy:
          state.isOperationRunning ||
          state.isCycleRunning ||
          state.isMarketWatchRunning ||
          state.isLiveOpening ||
          state.isGamesRunning
      });
      return false;
    }
    if (message?.type === 'km:cmd:run-games-farm' && message.manual === false && state.isGamesRunning) {
      sendResponse({ ok: true, skipped: true, reason: 'already_running' });
      return false;
    }
    const handle = async () => {
      try {
        if (!message || typeof message.type !== 'string') {
          sendResponse({ ok: false });
          return;
        }

        if (message.type === 'km:alarm-tick') {
          const res = await runAutomationCycle({ manual: false });
          sendResponse(res);
          return;
        }

        if (message.type === 'km:cmd:refresh') {
          const dashboard = await refreshDashboardSnapshot({
            forcePrices: Boolean(message.forcePrices),
            scanMarketDeals: Boolean(message.scanMarketDeals)
          });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (message.type === 'km:cmd:run-cycle') {
          const res = await runAutomationCycle({ manual: true });
          sendResponse(res);
          return;
        }

        if (message.type === 'km:cmd:run-market-watch') {
          // The desktop scheduler sends manual: false; the cockpit button omits it.
          const res = await runMarketWatchTick({ manual: message.manual !== false });
          const { kmDashboard: dashboard } = (await chrome.storage.local.get('kmDashboard')) as { kmDashboard?: DashboardState };
          sendResponse({ ...res, dashboard });
          return;
        }

        if (message.type === 'km:cmd:sell-now') {
          const mode = ['fast', 'normal', 'patient', 'adaptive'].includes(message.mode) ? message.mode : undefined;
          const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          const sellRes = await executeAutoSell(dashboard, undefined, { mode });
          const updated = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, sellRes, dashboard: updated });
          return;
        }

        if (message.type === 'km:cmd:recycle-now') {
          const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          const recRes = await executeAutoRecycle(dashboard);
          const updated = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, recRes, dashboard: updated });
          return;
        }

        if (message.type === 'km:cmd:open-recommended') {
          const gameBlockError = getLiveBoosterGameBlockError();
          if (gameBlockError) {
            sendResponse({ ok: false, error: gameBlockError });
            return;
          }
          const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          const openRes = await executeAutoOpenBoosters(dashboard);
          const updated = await refreshAfterAction({ forcePrices: false });
          sendResponse({
            ok: openRes.openedCount > 0,
            error: openRes.openedCount > 0
              ? undefined
              : openRes.deferredForGame
                ? (getLiveBoosterGameBlockError() || "Farm Salle de Jeux en cours : attends la fin ou coupe le farm avant d'ouvrir en live.")
                : 'Aucune ouverture confirmée par Kyara.',
            openRes,
            dashboard: updated
          });
          return;
        }

        if (message.type === 'km:cmd:scan-deals') {
          const dashboard = await refreshDashboardSnapshot({
            forcePrices: false,
            scanMarketDeals: true,
            rarity: typeof message.rarity === 'string' ? message.rarity : undefined,
            focusRarities: Array.isArray(message.focusRarities) ? message.focusRarities : undefined
          });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (message.type === 'km:cmd:card-prices') {
          const ids = [...new Set((Array.isArray(message.characterIds) ? (message.characterIds as unknown[]) : []).map(Number))]
            .filter((id) => Number.isInteger(id) && id > 0)
            .slice(0, MAX_PRICED_CARDS);
          const prices: Record<number, CardPrices> = {};
          await mapLimit(ids, 3, async (characterId) => {
            const live = await fetchLiveStats({ characterId });
            const median = live.median7d ?? live.median30d;
            // Without any figure the request failed, or Kyara knows nothing: the caller falls back on its own records.
            if (median === null && live.lowestFixed === null) return;
            const rarity = runtimeCache.catalogById?.get(characterId)?.rarity as Rarity | undefined;
            const recycle = rarity ? Number(runtimeCache.recycleMap?.[rarity]) || DEFAULT_RECYCLE_VALUES[rarity] : 1;
            prices[characterId] = { median, lowest: live.lowestFixed, sales7d: live.sales7d, recycle };
          });
          sendResponse({ ok: true, prices });
          return;
        }

        if (message.type === 'km:cmd:preview-batch-buy') {
          const preview = await previewBatchMissingBuy({
            rarity: message.rarity,
            maxUnitPrice: Number(message.maxUnitPrice),
            qty: Number(message.qty),
            maxTotalBudget: message.maxTotalBudget !== undefined ? Number(message.maxTotalBudget) : undefined,
            characterIds: Array.isArray(message.characterIds) ? message.characterIds.map(Number) : undefined
          });
          sendResponse({ ok: true, preview });
          return;
        }

        if (message.type === 'km:cmd:execute-batch-buy') {
          const result = await executeBatchMissingBuy({
            rarity: message.rarity,
            maxUnitPrice: Number(message.maxUnitPrice),
            qty: Number(message.qty),
            maxTotalBudget: message.maxTotalBudget !== undefined ? Number(message.maxTotalBudget) : undefined,
            listingIds: Array.isArray(message.listingIds) ? message.listingIds.map(String) : undefined,
            characterIds: Array.isArray(message.characterIds) ? message.characterIds.map(Number) : undefined,
            ignoreReserve: Boolean(message.ignoreReserve)
          });
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, result, dashboard });
          return;
        }

        if (message.type === 'km:cmd:scan-buy-orders') {
          const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          const opportunities = await scanBuyOrderOpportunities(dashboard, { limit: message.limit, discountPct: message.discountPct });
          sendResponse({ ok: true, opportunities });
          return;
        }

        if (message.type === 'km:cmd:place-buy-order') {
          const res = await placeBuyOrder(message.characterId, message.price, message.name);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: res.ok, error: res.error, dashboard });
          return;
        }

        if (message.type === 'km:cmd:place-batch-buy-orders') {
          const result = await placeBatchBuyOrders(message.orders || []);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, result, dashboard });
          return;
        }

        if (message.type === 'km:cmd:cancel-rebirth-blocking-listings') {
          const market = await kyaraApi<{ listings?: unknown } | null>('/me/market');
          const now = Date.now();
          const blocking = (Array.isArray(market?.listings) ? (market.listings as ApiListing[]) : []).filter((l) =>
            l && (l.status === 'active' || l.status === 'pending') &&
            (!l.endsAt || Date.parse(l.endsAt) > now) &&
            ['C', 'U', 'R', 'E'].includes(l.character?.rarity || l.rarity || 'C')
          );
          const res = await mapLimit(blocking, 3, async (l) => {
            if (isInterrupted()) return false;
            await kyaraApi(`/market/listings/${encodeURIComponent(String(l.id))}/cancel`, { method: 'POST' });
            state.previousActiveListings.delete(String(l.id));
            return true;
          });
          const cancelledCount = fulfilled(res).filter(Boolean).length;
          await appendJournal('info', `Renaissance : ${cancelledCount} annonce(s) bloquante(s) (C/U/R/E) retirée(s)`);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, cancelledCount, dashboard });
          return;
        }

        if (message.type === 'km:cmd:quote-sale') {
          const characterId = positiveInteger(message.characterId, 'Carte');
          const { entry, listed, pinned } = await getCardAvailability(characterId);
          if (pinned.has(characterId)) throw new Error('Carte protégée : enlève la protection pour la vendre.');
          if (computeSpareCopies(entry, listed, 1, true) < 1) {
            throw new Error(Number(entry?.qty) > 0 ? "Kyara n'autorise pas encore sa revente, ou elle est déjà en vente." : "Tu n'as pas cette carte.");
          }
          const live = await fetchLiveStats({ characterId });
          if (live.median7d === null && live.median30d === null && live.lowestFixed === null) throw new Error('Kyara ne donne aucun prix pour cette carte. Réessaie plus tard.');
          const card = runtimeCache.catalogById?.get(characterId) || { id: characterId, name: `Carte #${characterId}`, rarity: entry?.rarity || 'C', series: '' };
          const ev = evaluateDuplicate(card, entry, live, runtimeCache.recycleMap || DEFAULT_RECYCLE_VALUES, state.currentSettings, listed);
          sendResponse({ ok: true, quote: { ...salePrices(ev), median: live.median7d ?? live.median30d, lowest: live.lowestFixed } });
          return;
        }

        if (message.type === 'km:cmd:single-sell') {
          const { characterId, price, durationHours = 12, allowLast = false } = message;
          positiveInteger(characterId, 'Carte');
          positiveInteger(price, 'Prix');
          if (![12, 24, 48].includes(Number(durationHours))) throw new Error('Durée invalide');
          const available = await getCardAvailability(Number(characterId));
          const sellable = !allowLast ? available.spare
            : available.pinned.has(Number(characterId)) ? 0 : computeSpareCopies(available.entry, available.listed, 1, true);
          if (sellable < 1) throw new Error('Aucun exemplaire disponible ou carte protégée.');
          await kyaraApi('/market/listings', {
            method: 'POST', withPass: true,
            body: { characterId: Number(characterId), type: 'fixed', price: Number(price), buyoutPrice: null, durationHours: Number(durationHours) }
          });
          await appendJournal('sell', `Vente directe : Carte #${characterId} mise en vente à ${price} ◆`);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (message.type === 'km:cmd:single-recycle') {
          const { characterId, qty = 1, name = `Carte #${characterId}` } = message;
          positiveInteger(characterId, 'Carte');
          positiveInteger(qty, 'Quantité');
          const available = await getCardAvailability(Number(characterId));
          const recyclable = available.recyclable ?? available.spare ?? 0;
          if (Number(qty) > recyclable) throw new Error('Quantité indisponible ou carte protégée. Actualise les doublons.');
          const res = await kyaraApi<RecycleResponse | null>(`/me/collection/${Number(characterId)}/recycle`, { method: 'POST', body: { qty: Number(qty) } });
          await appendJournal('recycle', `Recyclage direct : ${name} ×${qty} (+${res?.gained ?? '?'} ◆)`, { characterId: Number(characterId), price: Number(res?.gained) || 0, qty: Number(qty) });
          await recordCumulativeMetric({ cardsRecycled: Number(qty), chakraFromRecycle: Number(res?.gained) || 0 });
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (message.type === 'km:cmd:buy-listing') {
          const { listingId, name = 'Carte', price = 0 } = message;
          positiveInteger(price, 'Prix');
          const { kmDashboard } = (await chrome.storage.local.get('kmDashboard')) as { kmDashboard?: DashboardState };
          const deal = kmDashboard?.deals?.find((d) => String(d.listingId) === String(listingId));
          const isResale = deal?.isGoodFlip && !deal.isMissing && deal.targetResalePrice;
          const paid = await buyListing(listingId, Number(price), isResale ? { ...deal, target: deal.targetResalePrice! } : undefined);
          await appendJournal('buy', `Achat direct : ${name} achetée pour ${paid} ◆`, { characterId: deal?.characterId, name, price: paid });
          const dashboard = await refreshAfterAction({ forcePrices: false, scanMarketDeals: true });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (message.type === 'km:cmd:card-goal' || message.type === 'km:cmd:card-goal-run') {
          const characterId = positiveInteger(message.characterId, 'Carte');
          const budget = positiveInteger(message.budget, 'Budget');
          const goal = await readCardGoal(characterId, budget);
          if (message.type === 'km:cmd:card-goal') {
            sendResponse({ ok: true, goal });
            return;
          }
          if (goal.isOwned) throw new Error(`${goal.name} est déjà dans ta collection.`);
          if (message.route === 'market') {
            if (!goal.listing || goal.listing.price > budget) throw new Error('Aucune annonce dans ton budget.');
            await checkSpendable(goal.listing.price);
            const paid = await buyListing(goal.listing.id, goal.listing.price);
            await addSpentToday(paid);
            await appendJournal('buy', `Objectif atteint : ${goal.name} achetée ${paid} ◆`, { characterId, name: goal.name, price: paid });
            await refreshAfterAction({ forcePrices: false });
            sendResponse({ ok: true, result: { isFound: true, spent: paid, opened: 0 } });
            return;
          }
          const route = goal.plan.packs.find((r) => r.packId === message.packId);
          if (!route) throw new Error('Ce booster ne donne pas cette carte.');
          if (route.price > 0) await checkSpendable(Math.min(budget, route.price));
          const result = await openForCard(characterId, goal.name, route, route.price > 0 ? Math.min(budget, await readSpendable()) : 0);
          await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, result });
          return;
        }

        if (message.type === 'km:cmd:find-bargains') {
          sendResponse({ ok: true, ...(await findBargains()) });
          return;
        }

        if (message.type === 'km:cmd:invest') {
          const { listingId, characterId, name, rarity, price, target } = message;
          positiveInteger(characterId, 'Carte');
          positiveInteger(price, 'Prix');
          positiveInteger(target, 'Prix de revente');
          await checkSpendable(price);
          const paid = await buyListing(String(listingId), price, { characterId, name, rarity, target, isInvest: true });
          await addSpentToday(paid);
          await appendJournal('buy', `Investissement : ${name} [${rarity}] achetée ${paid} ◆, à revendre ${target} ◆ dès que Kyara le permet`, { characterId, name, rarity, price: paid });
          await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true });
          return;
        }

        if (message.type === 'km:cmd:decide-approval') {
          const { kind, characterId, amount, decision } = message;
          if (decision === 'forget') {
            await forgetApproval({ kind, characterId });
          } else {
            const request = await findPending({ kind, characterId }, amount);
            if (decision === 'refuse') await answerApproval(request, 'refused');
            else if (kind === 'buy') await buyApproved(request);
            // The pilot sells or recycles it at its next pass, at the right price and when a slot is free.
            else await answerApproval(request, 'accepted');
          }
          sendResponse({ ok: true });
          return;
        }

        if (message.type === 'km:cmd:cancel-listing') {
          const { listingId, name = 'Annonce' } = message;
          await kyaraApi(`/market/listings/${encodeURIComponent(listingId)}/cancel`, { method: 'POST' });
          const withdrawn = state.previousActiveListings.get(String(listingId));
          state.previousActiveListings.delete(String(listingId));
          // Its fee is lost, and a trade waiting on it has nothing left to follow.
          if (withdrawn) await recordUnsoldListing(String(listingId), withdrawn).catch(() => {});
          await appendJournal('info', `Annonce retirée : ${name}`);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, dashboard });
          return;
        }

        if (await handleTradeCommand(message, sendResponse)) {
          return;
        }

        if (message.type === 'km:cmd:reset-roi') {
          const resetStats = { ...DEFAULT_CUMULATIVE_STATS, startedAt: Date.now() };
          await chrome.storage.local.set({ kmCumulativeStats: resetStats });
          sendResponse({ ok: true, stats: resetStats });
          return;
        }

        if (message.type === 'km:cmd:toggle-pin') {
          const charId = Number(message.characterId);
          if (Number.isFinite(charId) && charId > 0) {
            const { kmPinnedCards } = (await chrome.storage.local.get('kmPinnedCards')) as { kmPinnedCards?: number[] };
            const set = new Set((kmPinnedCards || []).map(Number));
            let isPinned = false;
            if (set.has(charId)) {
              set.delete(charId);
              isPinned = false;
              await appendJournal('info', `Protection retirée pour la carte #${charId}`);
            } else {
              set.add(charId);
              isPinned = true;
              await appendJournal('info', `Carte #${charId} protégée (épargnée de la vente et du recyclage)`);
            }
            await chrome.storage.local.set({ kmPinnedCards: Array.from(set) });
            const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
            sendResponse({ ok: true, isPinned, characterId: charId, dashboard });
            return;
          }
        }

        if (message.type === 'km:cmd:open-pack') {
          const { packId, packName = packId, count = 1 } = message;
          positiveInteger(count, 'Nombre de boosters');
          if (Number(count) > 10 || typeof packId !== 'string' || !packId) throw new Error('Booster invalide');
          const gameBlockError = getLiveBoosterGameBlockError();
          if (gameBlockError) {
            sendResponse({ ok: false, error: gameBlockError });
            return;
          }
          const openRes = await pilotLiveBoosterOpening(packId, packName, Number(count) || 1);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({
            ok: openRes.openedCount > 0,
            error: openRes.openedCount > 0
              ? undefined
              : openRes.deferredForGame
                ? (getLiveBoosterGameBlockError() || "Farm Salle de Jeux en cours : attends la fin ou coupe le farm avant d'ouvrir en live.")
                : 'Aucune ouverture confirmée. Vérifie le booster dans Kyara.',
            openRes,
            dashboard
          });
          return;
        }

        if (message.type === 'km:cmd:run-games-farm') {
          const isManual = message.manual !== false;
          const dedicatedTab = Boolean(message.dedicatedTab);
          const res = await runSpaPilotTask('games', async () => {
            state.isGamesRunning = true;
            state.abortWhenMasterOff = !isManual;
            try {
              const baseDashboard = await refreshDashboardSnapshot({ forcePrices: false });
              return await executeAutoGames(baseDashboard, {
                manual: isManual,
                gameId: message.gameId,
                dedicatedTab
              });
            } finally {
              state.abortWhenMasterOff = false;
              state.isGamesRunning = false;
            }
          });
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({
            ok: !res.blocked,
            error: res.blocked === 'guest' ? 'Lie ton compte Discord sur kyara.games pour accéder aux mini-jeux.' : undefined,
            ...res,
            dashboard
          });
          return;
        }

        if (message.type === 'km:cmd:solve-current-game') {
          const res = await executeAutoGames({}, { manual: true, solveOnce: true });
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({
            ok: res.playedGames > 0,
            error: res.playedGames > 0 ? undefined : 'Aucune manche active détectée sur ce mini-jeu.',
            ...res,
            dashboard
          });
          return;
        }

        if (message.type === 'km:cmd:bulk-recycle') {
          const { maxNetGain = 4, excludeRarities = ['L', 'M'] } = message;
          const dashboard = await refreshDashboardSnapshot({ forcePrices: false });
          const candidates = (dashboard.duplicates || []).filter((d) => {
            const recQty = d.recyclableSpare ?? d.spare;
            const allowedRarity = d.canAutoRecycle || state.currentSettings.autoRecycleRarities.includes(d.rarity);
            if (d.pinned || recQty <= 0 || !allowedRarity) return false;
            if (excludeRarities.includes(d.rarity)) return false;
            return d.verdict === 'RECYCLER' || (Number(d.fees?.netGainOverRecycle) <= maxNetGain && (d.rarity === 'C' || d.rarity === 'U'));
          });
          const book = await loadCardLedger();
          const results = await mapLimit(candidates, 4, async (item) => {
            if (isInterrupted()) return null;
            const avail = book.get(item.characterId);
            const availQty = avail.recyclable ?? avail.spare;
            const candQty = item.recyclableSpare ?? item.spare;
            const qty = Math.min(candQty, availQty);
            return qty > 0 && book.reserve(item.characterId, qty, 'recycle') ? recycleCopies(book, item, qty) : null;
          });
          // Simulation reports nothing as recycled: no copy actually left the collection.
          const done = state.currentSettings.dryRun ? [] : (fulfilled(results).filter(Boolean) as Array<{ qty: number; gained: number }>);
          const totalRecycled = done.reduce((sum, r) => sum + r.qty, 0);
          const totalChakra = done.reduce((sum, r) => sum + r.gained, 0);
          await appendJournal('recycle', `Recyclage Turbo groupé terminé : ${totalRecycled} carte(s) recyclée(s) (+${totalChakra} ◆ générés)`);
          const updated = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, recycledCount: totalRecycled, chakraGained: totalChakra, dashboard: updated });
          return;
        }

        if (message.type === 'km:cmd:wishlist-add') {
          const { characterId, name, series, rarity, autoBuy } = message;
          positiveInteger(characterId, 'Carte');
          const budgetValue = Number(message.maxBudget ?? message.budgetChakra ?? 30);
          const finalBudget = positiveInteger(budgetValue, 'Budget');
          const { kmWishlist } = (await chrome.storage.local.get('kmWishlist')) as { kmWishlist?: WishlistEntry[] };
          const list = Array.isArray(kmWishlist) ? [...kmWishlist] : [];
          const idx = list.findIndex((w) => Number(w.characterId) === Number(characterId));
          const item = {
            characterId: Number(characterId),
            name: name || `Carte #${characterId}`,
            series: series || '',
            rarity: rarity || 'C',
            maxBudget: finalBudget,
            budgetChakra: finalBudget,
            autoBuy: Boolean(autoBuy),
            addedAt: Date.now()
          };
          if (idx >= 0) {
            list[idx] = item;
          } else {
            list.push(item);
          }
          await chrome.storage.local.set({ kmWishlist: list });
          await appendJournal('info', `Envie ajoutée : ${item.name} (Budget max : ${item.maxBudget} ◆)`);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, wishlist: list, dashboard });
          return;
        }

        if (message.type === 'km:cmd:wishlist-remove') {
          const charId = Number(message.characterId);
          const { kmWishlist } = (await chrome.storage.local.get('kmWishlist')) as { kmWishlist?: WishlistEntry[] };
          const list = (Array.isArray(kmWishlist) ? kmWishlist : []).filter((w) => Number(w.characterId) !== charId);
          await chrome.storage.local.set({ kmWishlist: list });
          await appendJournal('info', `Envie retirée : Carte #${charId}`);
          const dashboard = await refreshAfterAction({ forcePrices: false });
          sendResponse({ ok: true, wishlist: list, dashboard });
          return;
        }

        if (message.type === 'km:save-settings') {
          const { settings: newSettings } = message;
          if (newSettings && typeof newSettings === 'object') {
            // Merged with the stored settings: the ones in memory are altered by a goal.
            const { settings: stored } = (await chrome.storage.local.get('settings')) as { settings?: Partial<KyaraSettings> };
            const next = mergeSettings(stored ?? {}, newSettings);
            await chrome.storage.local.set({ settings: next });
            state.currentSettings = pilotSettings(next);
          }
          sendResponse({ ok: true });
          return;
        }

        sendResponse({ ok: false, error: 'Commande inconnue' });
      } catch (err) {
        sendResponse({ ok: false, error: errorText(err) });
      }
    };
    const readOnly = [
      'km:cmd:refresh', 'km:cmd:scan-deals', 'km:cmd:preview-batch-buy',
      'km:cmd:scan-buy-orders', 'km:cmd:card-prices', 'km:cmd:find-bargains', 'km:cmd:quote-sale', 'km:alarm-tick', 'km:cmd:run-cycle', 'km:cmd:run-market-watch', 'km:save-settings',
      'km:cmd:reset-roi', 'km:cmd:toggle-pin', 'km:cmd:wishlist-add', 'km:cmd:wishlist-remove', 'km:cmd:card-goal'
    ].includes(message?.type);
    const resolveDomain = (type?: string): TaskDomain => {
      if (type === 'km:cmd:buy-listing' || type === 'km:cmd:invest' || type === 'km:cmd:decide-approval' || type === 'km:cmd:execute-batch-buy' || type === 'km:cmd:place-buy-order' || type === 'km:cmd:place-batch-buy-orders') {
        return 'market-buy';
      }
      if (type === 'km:cmd:card-goal-run') return message.route === 'market' ? 'market-buy' : 'boosters';
      if (type === 'km:cmd:open-pack' || type === 'km:cmd:open-recommended') {
        return 'boosters';
      }
      if (type === 'km:cmd:run-games-farm' || type === 'km:cmd:solve-current-game') {
        return 'games';
      }
      return 'inventory';
    };
    void (readOnly ? handle() : runDomainTask(resolveDomain(message?.type), handle)).catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}
