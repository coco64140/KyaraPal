import type { DashboardInput } from '../../types/kyara';
import { isMarketBuyEnabled } from '../../types/settings';
import { kyaraApi } from '../api';
import { addSpentToday, mayProceed, readSpentToday } from '../approvals';
import { errorCode, errorStatus, errorText } from '../errors';
import { runtimeCache } from '../cache';
import { state } from '../state';
import { appendJournal } from '../journal';
import { isInterrupted } from '../safety';
import { loadFlips, loadLoneSales } from './flips';
import { isTradeResting, pickRiskyTrades, restTrade, sellThenBuy } from './trade';
import { computeNetProceeds, computeSpareCopies, isResaleBlocked } from '../../lib/analytics/fees';
import { buyGoalCard, buyGoalSeries } from './goal';
import { notifyDesktop } from '../utils';
import { getLastScannedListingsCount, scanMarketDealsInternal, type RawListing, type WishlistEntry } from '../scanner';
import { evaluateDeal } from '../../lib/analytics/deals';
import { RARITY_PRICE_FLOORS } from '../../lib/analytics/constants';
import { OFFICIAL_REBIRTH_1_TARGETS } from '../../lib/analytics/renaissance';
import type { ApiListing, ChakraBootstrap, CollectionEntry, MarketDeal, MarketWatchTelemetry, Rarity, WalletResponse } from '../../types/kyara';

const ALL_RARITIES: Rarity[] = ['C', 'U', 'R', 'E', 'L', 'M'];
const DEFAULT_REN_MAX_PRICE: Record<Rarity, number> = { C: 5, U: 6, R: 10, E: 35, L: 140, M: 600 };
let totalBoughtSession = 0;

interface RemainingSnapshot {
  remainingByRarity: Partial<Record<Rarity, number>>;
  liveOwnedCounts: Partial<Record<Rarity, number>>;
}

function computeRemainingByRarity(
  dashboard: DashboardInput | null,
  ownedSet: Set<number>,
  s: typeof state.currentSettings
): RemainingSnapshot {
  const remainingByRarity: Partial<Record<Rarity, number>> = {};
  const liveOwnedCounts: Partial<Record<Rarity, number>> = {};
  const renByRarity = dashboard?.renaissance?.byRarity;

  if (renByRarity && typeof renByRarity === 'object') {
    for (const r of ALL_RARITIES) {
      const rem = renByRarity[r]?.remainingForTarget;
      if (typeof rem === 'number' && Number.isFinite(rem)) {
        remainingByRarity[r] = Math.max(0, rem);
      }
    }
  }

  if (runtimeCache.catalogById && runtimeCache.catalogById.size > 0) {
    const ownedCounts: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
    const catalogCounts: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
    for (const [cid, ch] of runtimeCache.catalogById.entries()) {
      const r = (ch?.rarity || 'C') as Rarity;
      if (!ALL_RARITIES.includes(r)) continue;
      catalogCounts[r] += 1;
      if (ownedSet.has(Number(cid))) {
        ownedCounts[r] += 1;
      }
    }
    for (const r of ALL_RARITIES) {
      if (catalogCounts[r] <= 0) continue;
      const explicitRaw = s.renaissanceTargets?.[r];
      const explicitTarget =
        explicitRaw !== undefined && explicitRaw !== null && Number.isFinite(Number(explicitRaw)) && Number(explicitRaw) >= 0
          ? Math.floor(Number(explicitRaw))
          : NaN;
      const dashTarget = Number(renByRarity?.[r]?.target);
      const rawTarget = Number.isFinite(explicitTarget)
        ? explicitTarget
        : Number.isFinite(dashTarget) && dashTarget > 0
          ? Math.floor(dashTarget)
          : OFFICIAL_REBIRTH_1_TARGETS[r];
      const target = Number.isFinite(explicitTarget) ? Math.min(catalogCounts[r], rawTarget) : rawTarget;
      const dashTotal = Number(renByRarity?.[r]?.total);
      const hasCompleteCatalog =
        catalogCounts[r] >= target && !(Number.isFinite(dashTotal) && dashTotal > catalogCounts[r]);
      if (hasCompleteCatalog) {
        liveOwnedCounts[r] = ownedCounts[r];
        remainingByRarity[r] = Math.max(0, target - ownedCounts[r]);
      } else if (remainingByRarity[r] === undefined && !renByRarity) {
        remainingByRarity[r] = Math.max(0, rawTarget - ownedCounts[r]);
      }
    }
  }

  return { remainingByRarity, liveOwnedCounts };
}

type RarityEntry = NonNullable<NonNullable<NonNullable<DashboardInput['renaissance']>['byRarity']>[Rarity]>;

function syncDashboardRenaissance(
  baseDashboard: DashboardInput,
  remainingByRarity: Partial<Record<Rarity, number>>,
  liveOwnedCounts: Partial<Record<Rarity, number>>,
  boughtByRarity: Partial<Record<Rarity, number>>
): DashboardInput['renaissance'] {
  const ren = baseDashboard?.renaissance;
  if (!ren?.byRarity || typeof ren.byRarity !== 'object') return ren;

  const nextByRarity: Partial<Record<Rarity, RarityEntry>> = { ...ren.byRarity };
  let changed = false;

  for (const r of ALL_RARITIES) {
    const prevEntry = nextByRarity[r];
    if (!prevEntry || typeof prevEntry !== 'object') continue;
    const boughtR = boughtByRarity[r] || 0;
    const prevRem =
      typeof prevEntry.remainingForTarget === 'number' && Number.isFinite(prevEntry.remainingForTarget)
        ? Math.max(0, prevEntry.remainingForTarget)
        : undefined;
    const nextRem =
      liveOwnedCounts[r] !== undefined && remainingByRarity[r] !== undefined
        ? remainingByRarity[r]
        : boughtR > 0 && prevRem !== undefined
          ? Math.max(0, prevRem - boughtR)
          : prevRem;
    const prevOwned =
      typeof prevEntry.owned === 'number' && Number.isFinite(prevEntry.owned) ? prevEntry.owned : undefined;
    const nextOwned =
      prevOwned === undefined
        ? undefined
        : liveOwnedCounts[r] !== undefined
          ? liveOwnedCounts[r]! + boughtR
          : boughtR > 0
            ? prevOwned + boughtR
            : prevOwned;

    if (nextRem === prevRem && nextOwned === prevOwned) continue;
    changed = true;
    const updated: RarityEntry = { ...prevEntry };
    if (nextRem !== undefined) updated.remainingForTarget = nextRem;
    if (nextOwned !== undefined) {
      updated.owned = nextOwned;
      if (typeof prevEntry.total === 'number' && Number.isFinite(prevEntry.total)) {
        updated.missing = Math.max(0, prevEntry.total - nextOwned);
      }
      if (typeof prevEntry.target === 'number' && prevEntry.target > 0) {
        updated.targetPct = Math.min(100, Math.round((nextOwned / prevEntry.target) * 1000) / 10);
      }
    }
    nextByRarity[r] = updated;
  }

  return changed ? { ...ren, byRarity: nextByRarity } : ren;
}

export async function executeAutoBuy(
  dashboard: DashboardInput | null,
  options: { manual?: boolean; inCycle?: boolean } = {}
): Promise<{ boughtCount: number; dealsFound: number }> {
  const s = state.currentSettings;
  if (s.goal?.kind === 'series') {
    return { boughtCount: await buyGoalSeries(s.goal.series, Boolean(options.manual)), dealsFound: 0 };
  }
  if (s.goal?.kind === 'card') {
    const boughtCount = await buyGoalCard(s.goal, Boolean(options.manual));
    if (boughtCount || !isMarketBuyEnabled({ ...s, goal: null })) return { boughtCount, dealsFound: 0 };
  }
  if (!isMarketBuyEnabled(s) && !options.manual) {
    return { boughtCount: 0, dealsFound: 0 };
  }

  const ownedSet = new Set<number>();
  const [rawColl, initialBoot] = await Promise.all([
    kyaraApi<CollectionEntry[] | null>('/me/collection?lean=1'),
    kyaraApi<ChakraBootstrap | null>('/me/bootstrap').catch(() => null)
  ]);
  if (!Array.isArray(rawColl)) throw new Error('Collection indisponible. Achats suspendus.');
  for (const e of rawColl) {
    if (Number(e.qty) > 0) ownedSet.add(Number(e.characterId));
  }

  const { kmWishlist, kmPinnedCards, kmSisterNeededIds } = (await chrome.storage.local.get(['kmWishlist', 'kmPinnedCards', 'kmSisterNeededIds'])) as {
    kmWishlist?: WishlistEntry[];
    kmPinnedCards?: number[];
    kmSisterNeededIds?: number[];
  };
  const wishlistMap = new Map((Array.isArray(kmWishlist) ? kmWishlist : []).map((w) => [Number(w.characterId), w]));

  // Kyara locks a bought card, so a trade needs a copy already owned to sell in its place, one trade per card at a
  // time. A cycle may be selling or recycling that same copy: outside of it, trades wait for its end.
  const canTrade = Boolean(options.inCycle) || !state.isCycleRunning;
  const openFlips = new Set((await loadFlips()).keys());
  const loneSales = await loadLoneSales();
  const heldBack = new Set([...(kmPinnedCards || []), ...(kmSisterNeededIds || [])].map(Number));
  const entryById = new Map(rawColl.map((e) => [Number(e.characterId), e]));
  const canResell = (characterId: number): boolean => {
    const entry = entryById.get(characterId);
    if (!canTrade || !entry || openFlips.has(characterId) || heldBack.has(characterId) || isTradeResting(characterId)) return false;
    if (loneSales.has(characterId)) return true;
    if (isResaleBlocked(entry)) return false;
    const listed = (dashboard?.activeListings || []).filter((l) => Number(l?.characterId) === characterId).length;
    return computeSpareCopies({ ...entry, qty: Number(entry.qty) + 1 }, listed, s.autoRecycleKeepCopies) > 0;
  };

  const rawBootChakra = (initialBoot?.me || initialBoot)?.chakra;
  const bootChakra = rawBootChakra != null && rawBootChakra !== '' ? Number(rawBootChakra) : NaN;
  const rawDashChakra = dashboard?.me?.chakra;
  const dashChakra = rawDashChakra != null && (rawDashChakra as unknown) !== '' ? Number(rawDashChakra) : NaN;
  let currentChakra = Number.isFinite(bootChakra)
    ? bootChakra
    : Number.isFinite(dashChakra)
      ? dashChakra
      : 0;

  const { remainingByRarity, liveOwnedCounts } = computeRemainingByRarity(dashboard, ownedSet, s);

  const configuredFocus: Rarity[] =
    Array.isArray(s.renaissanceTargetRarities) && s.renaissanceTargetRarities.length
      ? [...s.renaissanceTargetRarities]
      : ['C', 'U', 'R', 'E'];
  const isLegacyCurDefault =
    configuredFocus.length === 3 &&
    configuredFocus.includes('C') &&
    configuredFocus.includes('U') &&
    configuredFocus.includes('R') &&
    !configuredFocus.includes('E');
  if (s.renaissanceFocusEnabled && isLegacyCurDefault && (remainingByRarity.E === undefined || remainingByRarity.E > 0)) {
    configuredFocus.push('E');
  }
  let activeFocusRarities = configuredFocus.filter(
    (r) => remainingByRarity[r] === undefined || remainingByRarity[r]! > 0
  );
  if (s.renaissanceFocusEnabled && activeFocusRarities.length === 0) {
    // If all explicitly focused rarities are already 100% done, advance to any incomplete Rebirth rarity (C..L)
    activeFocusRarities = (['C', 'U', 'R', 'E', 'L'] as Rarity[]).filter(
      (r) => (remainingByRarity[r] ?? 0) > 0
    );
  }
  const effectiveFocus = activeFocusRarities.length > 0 ? activeFocusRarities : configuredFocus;
  const evalSettings = { ...s, renaissanceTargetRarities: effectiveFocus };

  const deals = await scanMarketDealsInternal(
    ownedSet,
    wishlistMap,
    currentChakra,
    s.renaissanceFocusEnabled ? { focusRarities: effectiveFocus } : {}
  );

  const getRenMaxPrice = (rarity: Rarity, refMedian?: number | null): number => {
    const configured = Number(s.batchBuyDefaultMaxPrice?.[rarity]);
    const baseCap =
      Number.isFinite(configured) && configured > 0
        ? configured
        : Number(s.autoBuyMissingMaxPrice) || DEFAULT_REN_MAX_PRICE[rarity] || 25;
    if (refMedian != null && Number.isFinite(refMedian) && refMedian > 0) {
      if (refMedian > baseCap) {
        return Math.min(Math.round(baseCap * 1.6), Math.round(refMedian));
      }
      if (refMedian < baseCap) {
        return Math.min(
          baseCap,
          Math.max((RARITY_PRICE_FLOORS[rarity] || 3) + 2, Math.round(refMedian * 1.15))
        );
      }
    }
    return baseCap;
  };
  const isWithinRenCap = (rarity: Rarity, deal: MarketDeal): boolean =>
    (deal.refMedian == null || deal.discountPct >= -15) &&
    deal.buyPrice <= getRenMaxPrice(rarity, deal.refMedian);

  // Deep scan fallback: when the player already owns ~90%+ of a rarity (e.g. 487/505 Epics),
  // pages 1-2 of price_asc often contain only already-owned cards. Walk pages 3-5 to find unowned ones.
  if (s.renaissanceFocusEnabled && activeFocusRarities.length > 0) {
    const existingIds = new Set<string>(deals.map((d) => String(d.listingId)));
    for (const r of activeFocusRarities) {
      const hasBuyableForRarity = deals.some(
        (d) => d.rarity === r && !ownedSet.has(d.characterId) && isWithinRenCap(r, d)
      );
      if (hasBuyableForRarity) continue;
      const capPrice = getRenMaxPrice(r, null);
      for (let page = 3; page <= 5; page += 1) {
        const res = await kyaraApi<{ items?: unknown } | null>(
          `/market/listings?type=fixed&sort=price_asc&rarity=${encodeURIComponent(r)}&pageSize=50&page=${page}`,
          { auth: true }
        ).catch(() => ({ items: [] }));
        const items = Array.isArray(res?.items) ? (res.items as RawListing[]) : [];
        if (items.length === 0) break;
        let foundInPage = 0;
        let lowestInPage = Infinity;
        for (const item of items) {
          const price = Number(item?.price);
          if (Number.isFinite(price) && price < lowestInPage) lowestInPage = price;
          if (!item?.id || existingIds.has(String(item.id))) continue;
          const cid = Number(item.character?.id ?? item.characterId);
          if (!Number.isFinite(cid) || cid <= 0 || ownedSet.has(cid)) continue;
          const d = evaluateDeal(item, runtimeCache.collectionPrices.get(cid) || {}, ownedSet, evalSettings);
          if (d && d.isRenaissanceNeed && isWithinRenCap(r, d)) {
            existingIds.add(String(item.id));
            deals.push(d);
            foundInPage += 1;
          }
        }
        if (foundInPage >= 5 || lowestInPage > capPrice * 1.6) break;
      }
    }
  }

  const minReserve = Math.max(0, Number(s.autoBuyMinChakraReserve ?? 500));
  const dailyBudget = Number(s.dailyBuyBudget) || 0;
  let spentToday = dailyBudget > 0 ? await readSpentToday() : 0;
  let boughtCount = 0;
  const risky = new Set(await pickRiskyTrades(deals.filter((d) => canResell(d.characterId))));
  const boughtByRarity: Partial<Record<Rarity, number>> = {};

  for (const deal of deals) {
    if (!options.manual && isInterrupted()) break;
    const rarity = deal.rarity as Rarity;
    const rarityRemaining = remainingByRarity[rarity];
    const rarityStillNeededForRenaissance = rarityRemaining === undefined || rarityRemaining > 0;
    const isRisky = risky.has(deal);
    const shouldBuyFlip = Boolean(
      (isRisky || ((s.autoBuyFlipEnabled || s.autoMarketEnabled) && deal.isGoodFlip)) && canResell(deal.characterId)
    );
    const isRenaissanceBuy =
      Boolean(s.renaissanceFocusEnabled) &&
      (Boolean(deal.isRenaissanceNeed) || effectiveFocus.includes(rarity)) &&
      rarityStillNeededForRenaissance &&
      !ownedSet.has(deal.characterId) &&
      isWithinRenCap(rarity, deal);
    const shouldBuyMissing =
      (Boolean(s.autoBuyMissingEnabled) && !ownedSet.has(deal.characterId) && Boolean(deal.isGoodMissingBuy)) ||
      isRenaissanceBuy;
    const shouldBuyWish = Boolean(s.wishlistAutoBuyEnabled && deal.autoBuyWish && !ownedSet.has(deal.characterId));
    if (!shouldBuyFlip && !shouldBuyMissing && !shouldBuyWish) continue;

    if (currentChakra - deal.buyPrice < minReserve) {
      continue;
    }
    if (dailyBudget > 0 && spentToday + deal.buyPrice > dailyBudget) continue;
    if (!s.dryRun) {
      const target = ownedSet.has(deal.characterId) && deal.targetResalePrice ? { target: deal.targetResalePrice } : {};
      if (!(await mayProceed({
        kind: 'buy', characterId: deal.characterId, name: deal.name, rarity: deal.rarity, qty: 1, amount: deal.buyPrice, listingId: String(deal.listingId), ...target, ...(isRisky ? { isRisky } : {})
      }))) continue;
    }

    try {
      const [freshListing, bootstrap] = await Promise.all([
        kyaraApi<ApiListing | null>(`/market/listings/${encodeURIComponent(deal.listingId)}`, { auth: true }),
        kyaraApi<ChakraBootstrap | null>('/me/bootstrap').catch(() => null)
      ]);
      if (!freshListing || freshListing.status !== 'active' || freshListing.isMine) continue;
      const freshPrice = Number(freshListing.type === 'fixed' ? freshListing.price : freshListing.buyoutPrice);
      if (!Number.isFinite(freshPrice) || freshPrice <= 0 || freshPrice > deal.buyPrice) continue;
      const rawBalance = (bootstrap?.me || bootstrap)?.chakra;
      const balance = rawBalance != null && rawBalance !== '' ? Number(rawBalance) : NaN;
      if (Number.isFinite(balance)) {
        currentChakra = balance;
      }
      if (currentChakra - freshPrice < minReserve) continue;

      if (s.dryRun) {
        boughtCount += 1;
        currentChakra -= freshPrice;
        spentToday += freshPrice;
        const wasUnowned = !ownedSet.has(deal.characterId);
        ownedSet.add(deal.characterId);
        if (shouldBuyFlip) {
          openFlips.add(deal.characterId);
          restTrade(deal.characterId);
        }
        if (wasUnowned && remainingByRarity[rarity] !== undefined) {
          remainingByRarity[rarity] = Math.max(0, remainingByRarity[rarity]! - 1);
        }
        await appendJournal(
          'buy',
          `[SIMULATION] ${shouldBuyFlip ? 'Vendrait son exemplaire puis rachèterait' : 'Achèterait'} ${deal.name} [${deal.rarity}] à ${freshPrice} ◆ (${
            shouldBuyWish ? 'Envie de collection' : isRisky ? 'Trade risqué' : shouldBuyFlip ? `Flip net +${deal.flipProfit} ◆` : isRenaissanceBuy ? `Renaissance [${deal.rarity}]` : 'Carte manquante'
          })`,
          { dryRun: true, characterId: deal.characterId, name: deal.name, rarity: deal.rarity, price: freshPrice }
        );
        continue;
      }

      if (shouldBuyFlip) {
        const trade = await sellThenBuy({ ...deal, buyPrice: freshPrice, target: deal.targetResalePrice ?? freshPrice + 1, isRisky });
        if (!trade) continue;
        openFlips.add(deal.characterId);
        const kind = isRisky ? 'Trade risqué' : 'Trading';
        const gain = computeNetProceeds(trade.price) - freshPrice;
        if (trade.paid === null) {
          notifyDesktop(`${kind} : doublon manqué`, `${deal.name} reste en vente à ${trade.price} ◆, sans exemplaire racheté.`, 'km-buy');
          continue;
        }
        boughtCount += 1;
        currentChakra -= freshPrice;
        spentToday += freshPrice;
        await addSpentToday(freshPrice);
        await appendJournal('buy', `${kind} : ${deal.name} [${deal.rarity}] rachetée ${freshPrice} ◆, l'autre exemplaire est en vente à ${trade.price} ◆ (gain prévu +${gain} ◆)`, {
          characterId: deal.characterId, name: deal.name, rarity: deal.rarity, price: freshPrice,
          mode: isRisky ? 'risky' : 'flip', targetResalePrice: trade.price, flipProfit: gain, refMedian: deal.refMedian ?? null
        });
        notifyDesktop(kind, `${deal.name} rachetée ${freshPrice} ◆, en vente à ${trade.price} ◆ (gain prévu +${gain} ◆).`, 'km-buy');
        continue;
      }

      const buyRes = await kyaraApi<WalletResponse | null>(`/market/listings/${encodeURIComponent(deal.listingId)}/buy`, {
        method: 'POST',
        withPass: true,
        priority: 'high'
      });
      boughtCount += 1;
      currentChakra = Number(buyRes?.user?.chakra ?? currentChakra - freshPrice);
      spentToday += freshPrice;
      await addSpentToday(freshPrice);
      const wasUnowned = !ownedSet.has(deal.characterId);
      ownedSet.add(deal.characterId);
      if (wasUnowned) {
        boughtByRarity[rarity] = (boughtByRarity[rarity] || 0) + 1;
        if (remainingByRarity[rarity] !== undefined) {
          remainingByRarity[rarity] = Math.max(0, remainingByRarity[rarity]! - 1);
        }
      }
      const reasonTag = shouldBuyWish
        ? `Envie de collection (budget max : ${deal.wishlistMatch?.maxBudget} ◆)`
        : isRenaissanceBuy
          ? `Renaissance [${deal.rarity}] (médiane ${deal.refMedian ?? '?'} ◆)`
          : `Nouvelle carte pour la collection (médiane ${deal.refMedian ?? '?'} ◆)`;
      await appendJournal('buy', `Achat auto : ${deal.name} [${deal.rarity}] pour ${freshPrice} ◆ · ${reasonTag}`, {
        characterId: deal.characterId,
        name: deal.name,
        rarity: deal.rarity,
        price: freshPrice,
        mode: shouldBuyWish ? 'wishlist' : isRenaissanceBuy ? 'renaissance' : 'missing',
        targetResalePrice: deal.targetResalePrice ?? null,
        flipProfit: deal.flipProfit ?? null,
        refMedian: deal.refMedian ?? null
      });
      notifyDesktop(
        shouldBuyWish ? 'Carte de vos envies achetée !' : 'Bon plan acheté !',
        `${deal.name} [${deal.rarity}] achetée à ${freshPrice} ◆ (${reasonTag})`,
        'km-buy'
      );
    } catch (err) {
      const code = String(errorCode(err) || '');
      const status = Number(errorStatus(err));
      const isAlreadyGone =
        status === 404 || status === 409 || code === 'listing_closed' || code === 'listing_already_sold';
      if (!isAlreadyGone) {
        await appendJournal('warn', `Achat annulé sur ${deal.name} : ${errorText(err) || code || 'erreur inconnue'}`);
      }
      if (code === 'pass_required' || code === 'market_locked' || code === 'insufficient_chakra') {
        break;
      }
    }
  }

  totalBoughtSession += boughtCount;
  const scannedListings = Math.max(deals.length, getLastScannedListingsCount());
  const lastNote =
    boughtCount > 0
      ? `${boughtCount} achat(s) effectué(s) sur ${deals.length} opportunité(s)`
      : deals.length > 0
        ? `${deals.length} opportunité(s) analysée(s)`
        : 'Aucune opportunité sur ce scan';
  const marketWatch: MarketWatchTelemetry = {
    active: Boolean(s.masterEnabled && isMarketBuyEnabled(s)),
    lastScanAt: Date.now(),
    scannedListings,
    dealsFound: deals.length,
    boughtLastTick: boughtCount,
    totalBoughtSession,
    lastNote
  };

  const { kmDashboard } = (await chrome.storage.local.get('kmDashboard')) as { kmDashboard?: DashboardInput };
  const baseDashboard =
    kmDashboard && typeof kmDashboard === 'object'
      ? kmDashboard
      : dashboard && typeof dashboard === 'object'
        ? dashboard
        : null;
  if (baseDashboard) {
    const nextRenaissance = !s.dryRun
      ? syncDashboardRenaissance(baseDashboard, remainingByRarity, liveOwnedCounts, boughtByRarity)
      : baseDashboard.renaissance;
    await chrome.storage.local
      .set({
        kmDashboard: {
          ...baseDashboard,
          ...(nextRenaissance !== undefined ? { renaissance: nextRenaissance } : {}),
          deals: deals.slice(0, 100),
          marketWatch,
          me: baseDashboard.me
            ? { ...baseDashboard.me, chakra: Number.isFinite(currentChakra) ? currentChakra : baseDashboard.me.chakra }
            : baseDashboard.me,
          updatedAt: Date.now()
        }
      })
      .catch(() => {});
  }

  if (boughtCount > 0 || options.manual) {
    await appendJournal('info', `Observation marché : ${deals.length} opportunité(s) analysée(s), ${boughtCount} achat(s)`);
  }

  return { boughtCount, dealsFound: deals.length };
}
