import type { ApiListing, Rarity, MarketDeal } from '../../types/kyara';
import { KyaraSettings, DEFAULT_SETTINGS } from '../../types/settings';
import { computeNetProceeds } from './fees';

type OwnedIds = Set<number> | number[] | null | undefined;

/** Market numbers that refine a deal; values come raw from the API or the price cache. */
export interface DealMarketStats {
  median24h?: unknown;
  median1d?: unknown;
  median7d?: unknown;
  median30d?: unknown;
  lastPrice?: unknown;
  sales7d?: unknown;
  competingLowestFixed?: unknown;
  secondLowestFixed?: unknown;
}

export function evaluateDeal(listing: ApiListing | null | undefined, ownedSet?: OwnedIds, settings?: Partial<KyaraSettings> | null): MarketDeal | null;
export function evaluateDeal(
  listing: ApiListing | null | undefined,
  marketStats: DealMarketStats,
  ownedSet: OwnedIds,
  settings?: Partial<KyaraSettings> | null
): MarketDeal | null;
export function evaluateDeal(
  listing: ApiListing | null | undefined,
  arg2: unknown = null,
  arg3: unknown = null,
  arg4: unknown = null
): MarketDeal | null {
  if (!listing || listing.status !== 'active' || listing.isMine || listing.isSisterAccount) return null;
  const endsAtMs = listing.endsAt ? Date.parse(listing.endsAt) : Infinity;
  if (Number.isFinite(endsAtMs) && endsAtMs <= Date.now()) return null;

  const buyPrice =
    listing.type === 'fixed'
      ? Number(listing.price)
      : Number.isFinite(listing.buyoutPrice) && Number(listing.buyoutPrice) > 0
        ? Number(listing.buyoutPrice)
        : null;
  if (!Number.isFinite(buyPrice) || buyPrice === null || buyPrice <= 0) return null;

  // Determine parameters: evaluateDeal(listing, ownedSet, settings) vs evaluateDeal(listing, marketStats, ownedSet, settings)
  const isDirectCall = arg2 instanceof Set || Array.isArray(arg2) || arg2 === null;
  // The overloads above guarantee which argument holds what.
  const ownedSet = (isDirectCall ? arg2 : arg3) as OwnedIds;
  const marketStats = (isDirectCall ? {} : arg2 || {}) as DealMarketStats;
  const settings = ((isDirectCall ? arg3 : arg4) || DEFAULT_SETTINGS) as Partial<KyaraSettings>;

  const char: NonNullable<ApiListing['character']> = listing.character || {};
  const rawCharId = Number(char.id ?? listing.characterId);
  const characterId = Number.isFinite(rawCharId) ? rawCharId : 0;
  const rarity = (char.rarity || 'C') as Rarity;
  const focusRarities =
    Array.isArray(settings.renaissanceTargetRarities) && settings.renaissanceTargetRarities.length
      ? settings.renaissanceTargetRarities
      : (['C', 'U', 'R'] as Rarity[]);
  const isMissing = Boolean(
    ownedSet &&
    (ownedSet instanceof Set ? !ownedSet.has(characterId) : Array.isArray(ownedSet) && !ownedSet.includes(characterId))
  );
  const isRenaissanceNeed = Boolean(isMissing && focusRarities.includes(rarity));
  const missingMaxPrice = Number.isFinite(Number(settings.autoBuyMissingMaxPrice))
    ? Number(settings.autoBuyMissingMaxPrice)
    : 25;

  const pickPositive = (...vals: unknown[]): number | null => {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
  };
  const median24h = pickPositive(marketStats?.median24h, marketStats?.median1d, listing.prices?.median24h, listing.prices?.median1d, listing.median24h);
  const median7d = pickPositive(marketStats?.median7d, listing.prices?.median7d, listing.median7d, char.median7d);
  const median30d = pickPositive(marketStats?.median30d, listing.prices?.median30d, listing.median30d, char.median30d);
  const lastPrice = pickPositive(marketStats?.lastPrice, listing.prices?.lastPrice, listing.lastPrice, char.lastPrice);
  const competingRaw = pickPositive(
    marketStats?.competingLowestFixed,
    marketStats?.secondLowestFixed
  );
  const refMedian = median7d ?? median30d ?? median24h ?? lastPrice ?? null;
  const rawSales = marketStats?.sales7d ?? listing.prices?.sales7d ?? listing.sales7d ?? char.sales7d;
  const sales7d = Number.isFinite(Number(rawSales)) && Number(rawSales) >= 0 ? Number(rawSales) : 0;

  if (!refMedian || refMedian <= 0) {
    return {
      listingId: String(listing.id),
      characterId,
      name: char.name || `Carte #${characterId}`,
      series: char.series || '',
      rarity,
      type: listing.type,
      buyPrice,
      refMedian: null,
      sales7d,
      discountPct: 0,
      targetResalePrice: null,
      netResale: null,
      flipProfit: null,
      roiPct: null,
      isMissing,
      isRenaissanceNeed,
      isGoodFlip: false,
      isGoodMissingBuy: Boolean(isMissing && buyPrice <= missingMaxPrice)
    };
  }

  // Conservative resale estimation: anchor on the lowest fresh market signal (never exceed today's
  // median/last sale or live competition) and apply a bearish-trend 48h haircut when prices decline.
  let anchorPrice = refMedian;
  if (median24h && median24h < anchorPrice) anchorPrice = median24h;
  if (lastPrice && lastPrice < anchorPrice) anchorPrice = lastPrice;
  if (competingRaw && competingRaw > buyPrice && competingRaw - 1 < anchorPrice) {
    anchorPrice = competingRaw - 1;
  }

  const drop7vs30 = median7d && median30d && median7d < median30d ? (median30d - median7d) / median30d : 0;
  const dropRecentVs7 = median7d && anchorPrice < median7d ? (median7d - anchorPrice) / median7d : 0;
  const bearishHaircut = Math.min(0.15, Math.max(drop7vs30, dropRecentVs7) * 0.6);
  const resaleMultiplier = Math.max(0.75, 0.93 - bearishHaircut);

  let rawTarget = Math.floor(anchorPrice * resaleMultiplier);
  if (competingRaw && competingRaw > buyPrice + 1) {
    rawTarget = Math.min(rawTarget, competingRaw - 1);
  }
  const discountPct = Math.round(((refMedian - buyPrice) / refMedian) * 100);
  const targetResalePrice = Math.max(buyPrice + 1, rawTarget);
  const netResale = computeNetProceeds(targetResalePrice);
  const flipProfit = netResale - buyPrice;
  const roiPct = Math.round((flipProfit / buyPrice) * 100);

  const rawMinDiscount = settings.autoBuyMinDiscountPct ?? settings.autoMarketMinMarginPct ?? 18;
  const minDiscount = Number.isFinite(Number(rawMinDiscount)) ? Number(rawMinDiscount) : 18;
  const rawMinProfit = settings.autoMarketMinProfit ?? settings.autoBuyMinFlipProfit ?? 5;
  const minProfit = Number.isFinite(Number(rawMinProfit)) ? Number(rawMinProfit) : 5;
  const rawMinMargin = settings.autoMarketMinMarginPct ?? 15;
  const minMargin = Number.isFinite(Number(rawMinMargin)) ? Number(rawMinMargin) : 15;
  // Below that, one odd sale is enough to fake a usual price, and the card waits too long for a buyer.
  const rawMinSales = settings.autoBuyMinSales7d ?? 3;
  const minSales = Number.isFinite(Number(rawMinSales)) ? Number(rawMinSales) : 3;
  const rawMaxUnit = settings.autoBuyMaxUnitPrice ?? 400;
  const maxUnit = Number.isFinite(Number(rawMaxUnit)) ? Number(rawMaxUnit) : 400;

  const isGoodFlip =
    discountPct >= minDiscount &&
    flipProfit >= minProfit &&
    roiPct >= minMargin &&
    sales7d >= minSales &&
    buyPrice <= maxUnit;

  const isGoodMissingBuy = Boolean(
    isMissing &&
    buyPrice <= missingMaxPrice &&
    discountPct >= -10
  );

  return {
    listingId: String(listing.id),
    characterId,
    name: char.name || `Carte #${characterId}`,
    series: char.series || '',
    rarity,
    type: listing.type,
    buyPrice,
    refMedian,
    sales7d,
    discountPct,
    targetResalePrice,
    netResale,
    flipProfit,
    roiPct,
    isMissing,
    isRenaissanceNeed,
    isGoodFlip,
    isGoodMissingBuy
  };
}
