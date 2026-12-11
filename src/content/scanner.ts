import { kyaraApi } from './api';
import { ensureCatalog, ensureCollectionPrices, ensureFairPlayPrices, PRICES_TTL_MS, runtimeCache } from './cache';
import { state } from './state';
import { notifyDesktop } from './utils';
import { evaluateDeal } from '../lib/analytics/deals';
import { evaluateWishlistMatch } from '../lib/analytics/wishlist';
import { mapLimit } from '../lib/concurrency';
import type { MarketDeal, Rarity, WishlistItem } from '../types/kyara';

type RawFields = Record<string, unknown>;

/** Annonce du marché telle que l'API la renvoie (champs variables selon la route). */
export interface RawListing extends RawFields {
  id?: string | number;
  characterId?: number;
  character?: { id?: number; name?: string; rarity?: string; series?: string } & RawFields;
  type?: string;
  price?: number;
  buyoutPrice?: number;
  prices?: unknown;
}

/** Offre d'échange telle que l'API la renvoie. */
interface RawTradeOffer extends RawFields {
  id?: string | number;
  isMine?: boolean;
  status?: string;
  characterId?: number;
  character?: { id?: number; name?: string; rarity?: string };
  offered?: { id?: number; name?: string; rarity?: string };
  wantIds?: unknown[];
  wantedCharacterId?: number;
  wantedCharacter?: { id?: number };
  targetCharacterId?: number;
  wantedId?: number;
  wanted?: { id?: number };
  user?: { pseudo?: string };
  seller?: { pseudo?: string };
  from?: { pseudo?: string };
  createdAt?: string;
}

/** Envie telle que gardée dans `kmWishlist`. */
export type WishlistEntry = Partial<WishlistItem> & { id?: number };

/** Doublon que l'on peut proposer en échange. */
export interface TradeSpare {
  characterId: number;
  name: string;
  rarity: string;
  spare: number;
  pinned?: boolean;
}

export interface TradeSuggestion {
  listingId: string;
  seller: string;
  isWish: boolean;
  offered: { characterId: number; name: string; rarity: string; median7d: number; isMissing: boolean; isWish: boolean };
  wanted: { characterId: number; name: string; rarity: string; median7d: number };
  profit: number;
  roiPct: number;
  createdAt: string | null;
}

const MARKET_PRICE_NEG_CACHE_TTL_MS = 5 * 60 * 1000;

let previousTradesCount = 0;
let lastScannedListingsCount = 0;

function pickNum(allowZero: boolean, ...vals: unknown[]): number | null {
  for (const v of vals) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') continue;
    const n = Number(v);
    if (Number.isFinite(n) && (allowZero ? n >= 0 : n > 0)) return n;
  }
  return null;
}

/**
 * Hydrates `runtimeCache.collectionPrices` from inline listing price payloads (`item.prices`,
 * `item`, `item.character`) and returns the set of character IDs that still require bulk lookup.
 */
export function hydrateInlineListingPrices(combined: RawListing[], now = Date.now()): Set<number> {
  const missingPriceIds = new Set<number>();
  for (const item of combined) {
    const charId = Number(item?.character?.id ?? item?.characterId);
    if (!Number.isFinite(charId) || charId <= 0) continue;

    const cached = runtimeCache.collectionPrices.get(charId);
    const pricesObj =
      item?.prices && typeof item.prices === 'object' && !Array.isArray(item.prices)
        ? (item.prices as RawFields)
        : null;
    const inlineM24 = pickNum(false, pricesObj?.median24h, pricesObj?.median1d, item?.median24h);
    const inlineM7 = pickNum(false, pricesObj?.median7d, item?.median7d, item?.character?.median7d);
    const inlineM30 = pickNum(false, pricesObj?.median30d, item?.median30d, item?.character?.median30d);
    const inlineLast = pickNum(false, pricesObj?.lastPrice, item?.lastPrice, item?.character?.lastPrice);
    const inlineS7 = pickNum(true, pricesObj?.sales7d, item?.sales7d, item?.character?.sales7d);
    const inlineS30 = pickNum(true, pricesObj?.sales30d, item?.sales30d, item?.character?.sales30d);
    const inlineLowest = pickNum(false, pricesObj?.lowestFixed, pricesObj?.lowestPrice, item?.lowestFixed, item?.character?.lowestFixed);

    const isPositiveCached = Boolean(cached && Number(cached.median7d) > 0);
    const isPosExpired = !cached || now - Number(cached.at || 0) > PRICES_TTL_MS;
    const shouldRefresh = !cached || isPosExpired || !isPositiveCached;

    const hasInline = Boolean(pricesObj) || inlineM7 !== null || inlineM30 !== null || inlineLast !== null;
    if (hasInline && shouldRefresh) {
      const cachedFresh = Boolean(cached && now - Number(cached.at || 0) <= PRICES_TTL_MS);
      const hasFreshInlineTs = Boolean(pricesObj) || inlineM7 !== null || inlineM30 !== null;
      runtimeCache.collectionPrices.set(charId, {
        ...cached,
        median24h: inlineM24 ?? (cachedFresh ? (cached?.median24h ?? null) : null),
        median7d: inlineM7 ?? (cachedFresh && isPositiveCached ? cached!.median7d : null),
        median30d: inlineM30 ?? (cachedFresh ? (cached?.median30d ?? null) : null),
        lastPrice: inlineLast ?? (cachedFresh ? (cached?.lastPrice ?? null) : null),
        sales7d: inlineS7 ?? (cachedFresh ? (cached?.sales7d ?? 0) : 0),
        sales30d: inlineS30 ?? (cachedFresh ? (cached?.sales30d ?? null) : null),
        lowestFixed: inlineLowest ?? cached?.lowestFixed ?? null,
        at: hasFreshInlineTs ? now : (cached?.at ?? 0),
        source: pricesObj || inlineM7 !== null ? 'listing' : cached?.source,
        ...(hasFreshInlineTs ? { _marketPriceAt: now } : {})
      });
    }
    if (pricesObj || inlineM7 !== null) {
      missingPriceIds.delete(charId);
      continue;
    }

    if (!cached) {
      missingPriceIds.add(charId);
    } else if (isPositiveCached) {
      if (now - Number(cached.at || 0) > PRICES_TTL_MS) {
        missingPriceIds.add(charId);
      }
    } else {
      const negTs = Math.max(Number(cached.at || 0), Number(cached._marketPriceAt || 0));
      if (!negTs || now - negTs > MARKET_PRICE_NEG_CACHE_TTL_MS) {
        missingPriceIds.add(charId);
      }
    }
  }
  return missingPriceIds;
}

export function getLastScannedListingsCount(): number {
  return lastScannedListingsCount;
}

export async function scanMarketDealsInternal(
  ownedSet: Set<number>,
  wishlistMap: Map<number, WishlistEntry> = new Map(),
  userChakra = 0,
  options: { rarity?: string; focusRarities?: Rarity[] } = {}
): Promise<MarketDeal[]> {
  const queries = [
    '/market/listings?sort=newest&pageSize=50&page=1',
    '/market/listings?type=fixed&sort=price_asc&pageSize=50&page=1',
    '/market/listings?type=fixed&sort=price_asc&pageSize=50&page=2'
  ];

  if (options.rarity && options.rarity !== 'ALL') {
    queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${encodeURIComponent(options.rarity)}&pageSize=50&page=1`);
    queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${encodeURIComponent(options.rarity)}&pageSize=50&page=2`);
  } else if (state.currentSettings.renaissanceFocusEnabled || options.focusRarities?.length) {
    const rawFocus = options.focusRarities?.length
      ? options.focusRarities
      : state.currentSettings.renaissanceTargetRarities?.length
        ? state.currentSettings.renaissanceTargetRarities
        : (['C', 'U', 'R', 'E'] as Rarity[]);
    for (const r of rawFocus) {
      queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${encodeURIComponent(r)}&pageSize=50&page=1`);
      queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${encodeURIComponent(r)}&pageSize=50&page=2`);
      queries.push(`/market/listings?type=fixed&sort=newest&rarity=${encodeURIComponent(r)}&pageSize=50&page=1`);
    }
    if (state.currentSettings.autoMarketEnabled || state.currentSettings.autoBuyFlipEnabled) {
      for (const highR of ['L', 'M'] as Rarity[]) {
        if (!rawFocus.includes(highR)) {
          queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${highR}&pageSize=50&page=1`);
        }
      }
    }
  } else if (state.currentSettings.autoBuyMissingEnabled || state.currentSettings.autoMarketEnabled || state.currentSettings.autoBuyFlipEnabled) {
    for (const r of ['U', 'R', 'E', 'L', 'M'] as Rarity[]) {
      queries.push(`/market/listings?type=fixed&sort=price_asc&rarity=${r}&pageSize=50&page=1`);
    }
  }

  const scanConc = state.currentSettings.multiAccountSafeMode ? 2 : 4;
  const pageResults = await mapLimit(queries, scanConc, async (q) => {
    if ((state.apiCooldownUntil || 0) > Date.now()) return { items: [] };
    try {
      return (await kyaraApi<{ items?: unknown } | null>(q, { auth: true })) || { items: [] };
    } catch {
      return { items: [] };
    }
  });
  const pages = pageResults.map((r) => (r.status === 'fulfilled' ? r.value : { items: [] }));

  const seen = new Set<string>();
  const combined: RawListing[] = [];
  const pushUniqueListings = (items: unknown) => {
    if (!Array.isArray(items)) return;
    for (const item of items as RawListing[]) {
      if (!item?.id) continue;
      const idKey = String(item.id);
      if (seen.has(idKey)) continue;
      seen.add(idKey);
      combined.push(item);
    }
  };
  for (const page of pages) {
    pushUniqueListings(page?.items);
  }

  if (wishlistMap && wishlistMap.size > 0) {
    const wishIds: number[] = [];
    const seenWishIds = new Set<number>();
    for (const [key, wish] of wishlistMap.entries()) {
      const cid = Number(wish?.characterId ?? wish?.id ?? key);
      if (!Number.isFinite(cid) || cid <= 0) continue;
      if (ownedSet?.has(cid)) continue;
      if (seenWishIds.has(cid)) continue;
      seenWishIds.add(cid);
      wishIds.push(cid);
      if (wishIds.length >= 20) break;
    }
    if (wishIds.length > 0) {
      const wishResults = await mapLimit(wishIds, 4, async (cid) => {
        try {
          const res = await kyaraApi<{ items?: unknown } | null>(
            `/market/listings?characterId=${cid}&type=fixed&sort=price_asc&pageSize=3`,
            { auth: true }
          );
          return Array.isArray(res?.items) ? res.items : [];
        } catch {
          return [];
        }
      });
      for (const res of wishResults) {
        if (res.status === 'fulfilled') {
          pushUniqueListings(res.value);
        }
      }
    }
  }

  lastScannedListingsCount = combined.length;

  // Hydrate inline & collection prices first, then probe /market/prices/:id for unowned cards
  const missingPriceIds = hydrateInlineListingPrices(combined, Date.now());
  if (missingPriceIds.size > 0) {
    await ensureCollectionPrices(Array.from(missingPriceIds), false);
  }

  const priceCheckNow = Date.now();
  const hasFreshPriceOrNegCache = (cid: number): boolean => {
    const p = runtimeCache.collectionPrices.get(cid);
    if (!p) return false;
    const hasValidPrice =
      (Number.isFinite(Number(p.median7d)) && Number(p.median7d) > 0) ||
      (Number.isFinite(Number(p.median30d)) && Number(p.median30d) > 0);
    if (hasValidPrice && priceCheckNow - Number(p.at || 0) <= PRICES_TTL_MS) {
      return true;
    }
    if (p._marketPriceAt && priceCheckNow - p._marketPriceAt < MARKET_PRICE_NEG_CACHE_TTL_MS) {
      return true;
    }
    return false;
  };
  const newestItems = Array.isArray(pages[0]?.items) ? (pages[0].items as RawListing[]) : [];
  const cheapestItems = [...combined].sort((a, b) => (Number(a?.price) || Infinity) - (Number(b?.price) || Infinity));
  const stillMissingSet = new Set<number>();
  const maxLen = Math.max(newestItems.length, cheapestItems.length);
  for (let i = 0; i < maxLen && stillMissingSet.size < 24; i += 1) {
    for (const candidate of [newestItems[i], cheapestItems[i]]) {
      if (!candidate || stillMissingSet.size >= 24) continue;
      const cid = Number(candidate.character?.id ?? candidate.characterId);
      if (Number.isFinite(cid) && cid > 0 && !hasFreshPriceOrNegCache(cid)) {
        stillMissingSet.add(cid);
      }
    }
  }
  if (stillMissingSet.size > 0 && (state.apiCooldownUntil || 0) <= Date.now()) {
    await mapLimit(Array.from(stillMissingSet), state.currentSettings.multiAccountSafeMode ? 2 : 4, async (cid) => {
      if ((state.apiCooldownUntil || 0) > Date.now()) return;
      let res: RawFields | null = null;
      try {
        res = await kyaraApi<RawFields | null>(`/market/prices/${cid}`, { auth: false });
      } catch {
        res = null;
      }
      if (!res || typeof res !== 'object') return;
      const fetchedAt = Date.now();
      const existing = runtimeCache.collectionPrices.get(cid);
      const validM24 = pickNum(false, res.median24h, res.median1d);
      const m7 = Number(res.median7d);
      const m30 = Number(res.median30d);
      const validM7 = Number.isFinite(m7) && m7 > 0 ? m7 : null;
      const validM30 = Number.isFinite(m30) && m30 > 0 ? m30 : null;
      const validLast = pickNum(false, res.lastPrice);
      if (validM7 || validM30 || validM24) {
        runtimeCache.collectionPrices.set(cid, {
          ...existing,
          median24h: validM24 ?? existing?.median24h ?? null,
          median7d: validM7,
          median30d: validM30,
          lastPrice: validLast ?? existing?.lastPrice ?? null,
          sales7d: res.sales7d != null && Number.isFinite(Number(res.sales7d)) ? Number(res.sales7d) : 0,
          sales30d: res.sales30d != null && Number.isFinite(Number(res.sales30d)) ? Number(res.sales30d) : null,
          at: fetchedAt,
          _marketPriceAt: fetchedAt
        });
      } else {
        runtimeCache.collectionPrices.set(cid, {
          ...existing,
          median7d: existing?.median7d ?? null,
          median30d: existing?.median30d ?? null,
          sales7d: existing?.sales7d ?? 0,
          sales30d: existing?.sales30d ?? null,
          at: existing?.at ?? fetchedAt,
          _marketPriceAt: fetchedAt
        });
      }
    });
  }

  const deals: MarketDeal[] = [];
  const minReserve = Math.max(0, Number(state.currentSettings.autoBuyMinChakraReserve ?? 500));
  const evalSettings = options.focusRarities?.length
    ? { ...state.currentSettings, renaissanceTargetRarities: options.focusRarities }
    : state.currentSettings;

  const pricesByChar = new Map<number, number[]>();
  for (const item of combined) {
    const cid = Number(item.character?.id ?? item.characterId);
    const p = item.type === 'fixed' ? Number(item.price) : Number(item.buyoutPrice);
    if (Number.isFinite(cid) && cid > 0 && Number.isFinite(p) && p > 0) {
      const list = pricesByChar.get(cid) || [];
      list.push(p);
      if (list.length > 2) list.sort((a, b) => a - b).length = 2;
      pricesByChar.set(cid, list);
    }
  }

  for (const item of combined) {
    const charId = Number(item.character?.id ?? item.characterId);
    const cachedStats = runtimeCache.collectionPrices.get(charId) || {};
    const p = item.type === 'fixed' ? Number(item.price) : Number(item.buyoutPrice);
    const topPrices = pricesByChar.get(charId) || [];
    const competingLowestFixed = topPrices.find((v) => v > p) ?? (topPrices[0] === p && topPrices.length > 1 ? topPrices[1] : undefined);
    const deal = evaluateDeal(item, competingLowestFixed ? { ...cachedStats, competingLowestFixed } : cachedStats, ownedSet, evalSettings);
    if (!deal) continue;

    // Croisement Wishlist (Mes envies)
    if (wishlistMap && wishlistMap.has(charId)) {
      const wish = wishlistMap.get(charId);
      const match = evaluateWishlistMatch(wish, item, userChakra, minReserve);
      if (match) {
        deal.isWishlistMatch = true;
        deal.wishlistMatch = match;
        if (match.shouldAutoBuy && state.currentSettings.wishlistAutoBuyEnabled) {
          deal.autoBuyWish = true;
        }
      }
    }

    if (
      deal.isWishlistMatch ||
      deal.isGoodFlip ||
      deal.isGoodMissingBuy ||
      deal.isRenaissanceNeed ||
      (deal.discountPct && deal.discountPct >= 15) ||
      (deal.isMissing && deal.buyPrice <= 10)
    ) {
      deals.push(deal);
    }
  }

  const renaissanceFocus = Boolean(state.currentSettings.renaissanceFocusEnabled);
  deals.sort((a, b) => {
    const wishDiff = Number(Boolean(b.isWishlistMatch)) - Number(Boolean(a.isWishlistMatch));
    if (wishDiff !== 0) return wishDiff;
    if (renaissanceFocus) {
      const renDiff = Number(Boolean(b.isRenaissanceNeed)) - Number(Boolean(a.isRenaissanceNeed));
      if (renDiff !== 0) return renDiff;
      if (a.isRenaissanceNeed && b.isRenaissanceNeed) {
        const renPriceDiff = (a.buyPrice ?? Infinity) - (b.buyPrice ?? Infinity);
        if (renPriceDiff !== 0) return renPriceDiff;
      }
    }
    const flipDiff = Number(Boolean(b.isGoodFlip)) - Number(Boolean(a.isGoodFlip));
    if (flipDiff !== 0) return flipDiff;
    if (a.isGoodFlip && b.isGoodFlip) {
      const profitDiff = (b.flipProfit ?? -9999) - (a.flipProfit ?? -9999);
      if (profitDiff !== 0) return profitDiff;
    }
    const missDiff = Number(Boolean(b.isMissing)) - Number(Boolean(a.isMissing));
    if (missDiff !== 0) return missDiff;
    return (a.buyPrice ?? Infinity) - (b.buyPrice ?? Infinity);
  });

  return deals;
}

export async function scanProfitableTrades(
  ownedSet: Set<number>,
  duplicateEntries: TradeSpare[],
  wishlistMap: Map<number, WishlistEntry> = new Map()
): Promise<TradeSuggestion[]> {
  try {
    const [baseRes, mythicRes, legRes] = await Promise.all([
      kyaraApi<unknown>('/trades/offers', { auth: true }).catch(() => null),
      kyaraApi<unknown>('/trades/offers?rarity=M&pageSize=50&page=1', { auth: true }).catch(() => null),
      kyaraApi<unknown>('/trades/offers?rarity=L&pageSize=50&page=1', { auth: true }).catch(() => null)
    ]);
    const fallbackRes = !baseRes ? await kyaraApi<unknown>('/me/trades', { auth: true }).catch(() => null) : null;
    const extractItems = (r: unknown): RawTradeOffer[] => {
      if (Array.isArray(r)) return r as RawTradeOffer[];
      const o = (r && typeof r === 'object' ? r : {}) as RawFields;
      return (Array.isArray(o.items) ? o.items : Array.isArray(o.incoming) ? o.incoming : []) as RawTradeOffer[];
    };
    const seenOfferIds = new Set<string>();
    const rawItems: RawTradeOffer[] = [];
    for (const item of [
      ...extractItems(baseRes),
      ...extractItems(mythicRes),
      ...extractItems(legRes),
      ...extractItems(fallbackRes)
    ]) {
      const id = String(item?.id ?? '');
      if (!id || seenOfferIds.has(id)) continue;
      seenOfferIds.add(id);
      rawItems.push(item);
    }
    if (!rawItems.length) return [];

    const catalog = runtimeCache.catalogById || (await ensureCatalog(false).catch(() => new Map()));
    const spareMap = new Map<number, TradeSpare>();
    for (const d of duplicateEntries || []) {
      if (d.spare > 0 && !d.pinned) {
        spareMap.set(Number(d.characterId), d);
      }
    }

    const priceIdsToLoad = new Set<number>();
    for (const item of rawItems) {
      if (!item || item.isMine || (item.status && item.status !== 'active' && item.status !== 'pending')) continue;
      const offeredId = Number(item.character?.id ?? item.offered?.id ?? item.characterId);
      if (Number.isFinite(offeredId) && offeredId > 0) priceIdsToLoad.add(offeredId);
      const wantList: number[] = Array.isArray(item.wantIds)
        ? item.wantIds.map(Number).filter(Number.isFinite)
        : [
            Number(
              item.wantedCharacterId ??
              item.wantedCharacter?.id ??
              item.targetCharacterId ??
              item.wantedId ??
              item.wanted?.id
            )
          ].filter(Number.isFinite);
      for (const wid of wantList) {
        if (spareMap.has(wid)) priceIdsToLoad.add(wid);
      }
    }
    if (priceIdsToLoad.size > 0) {
      await ensureFairPlayPrices(Array.from(priceIdsToLoad), false);
    }

    const profitable: TradeSuggestion[] = [];
    for (const item of rawItems) {
      if (!item || item.isMine || (item.status && item.status !== 'active' && item.status !== 'pending')) continue;

      const offeredChar = item.character || item.offered || {};
      const offeredId = Number(offeredChar.id ?? item.characterId);
      if (!Number.isFinite(offeredId) || offeredId <= 0) continue;

      const wantList: number[] = Array.isArray(item.wantIds)
        ? item.wantIds.map(Number).filter(Number.isFinite)
        : [
            Number(
              item.wantedCharacterId ??
              item.wantedCharacter?.id ??
              item.targetCharacterId ??
              item.wantedId ??
              item.wanted?.id
            )
          ].filter(Number.isFinite);
      const matchingWants = wantList.filter((wid) => spareMap.has(wid));
      if (matchingWants.length === 0) continue;

      // Pick the cheapest spare duplicate the trade creator accepts
      matchingWants.sort(
        (a, b) =>
          (runtimeCache.collectionPrices.get(a)?.median7d || 0) -
          (runtimeCache.collectionPrices.get(b)?.median7d || 0)
      );
      const wantedId = matchingWants[0];
      const myCard = spareMap.get(wantedId)!;
      const catOffered = catalog.get(offeredId);
      const offeredPrice = runtimeCache.collectionPrices.get(offeredId)?.median7d || 0;
      const myPrice = runtimeCache.collectionPrices.get(wantedId)?.median7d || 0;
      const isMissing = ownedSet ? !ownedSet.has(offeredId) : false;
      const isWish = wishlistMap && wishlistMap.has(offeredId);
      const profit = offeredPrice - myPrice;

      if (isWish || profit >= 3 || (isMissing && profit >= -5)) {
        profitable.push({
          listingId: String(item.id),
          seller: item.user?.pseudo || item.seller?.pseudo || item.from?.pseudo || '?',
          isWish: Boolean(isWish),
          offered: {
            characterId: offeredId,
            name: offeredChar.name || catOffered?.name || `Carte #${offeredId}`,
            rarity: offeredChar.rarity || catOffered?.rarity || 'C',
            median7d: offeredPrice,
            isMissing,
            isWish: Boolean(isWish)
          },
          wanted: {
            characterId: wantedId,
            name: myCard.name,
            rarity: myCard.rarity,
            median7d: myPrice
          },
          profit,
          roiPct: myPrice > 0 ? Math.round((profit / myPrice) * 100) : 0,
          createdAt: item.createdAt || null
        });
      }
    }

    profitable.sort((a, b) => {
      if (Number(b.isWish) !== Number(a.isWish)) return Number(b.isWish) - Number(a.isWish);
      const aHighMissing = a.offered?.isMissing && (a.offered?.rarity === 'M' || a.offered?.rarity === 'L') ? (a.offered.rarity === 'M' ? 2 : 1) : 0;
      const bHighMissing = b.offered?.isMissing && (b.offered?.rarity === 'M' || b.offered?.rarity === 'L') ? (b.offered.rarity === 'M' ? 2 : 1) : 0;
      if (bHighMissing !== aHighMissing) return bHighMissing - aHighMissing;
      return b.profit - a.profit;
    });

    if (profitable.length > previousTradesCount && profitable.length > 0) {
      const top = profitable[0];
      notifyDesktop(
        top.isWish ? 'Échange pour carte de vos envies !' : 'Échange rentable disponible !',
        `Donne ${top.wanted.name} (${top.wanted.median7d} ◆) contre ${top.offered.name} (${top.offered.median7d} ◆) ${top.isWish ? '★ Dans vos envies !' : `· Gain +${top.profit} ◆`}`,
        'km-trade'
      );
    }
    previousTradesCount = profitable.length;
    return profitable;
  } catch {
    return [];
  }
}
