import type { ApiListing, CatalogLike, PriceLike, Rarity, WishlistMatch, WishlistSuggestion } from '../../types/kyara';
import { RARITY_PRICE_FLOORS } from './constants';

function pickPositive(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function generateDailyWishlist(
  catalogById: Map<number, CatalogLike | null> | Record<number, CatalogLike | null>,
  ownedSet: Set<number> | number[] | null,
  collectionPrices: Map<number, PriceLike> | Record<number, PriceLike>,
  limit = 20,
  rarityAvgPrices?: Record<string, number> | null
): WishlistSuggestion[] {
  const entries = catalogById instanceof Map ? Array.from(catalogById.entries()) : Object.entries(catalogById || {});
  const seriesStats = new Map<string, { total: number; owned: number }>();

  for (const [id, card] of entries) {
    const numId = Number(id);
    const s = card?.series || 'Autre';
    if (!seriesStats.has(s)) {
      seriesStats.set(s, { total: 0, owned: 0 });
    }
    const st = seriesStats.get(s)!;
    st.total++;
    const isOwned = ownedSet instanceof Set ? ownedSet.has(numId) : Array.isArray(ownedSet) && ownedSet.includes(numId);
    if (isOwned) st.owned++;
  }

  const missingCandidates: WishlistSuggestion[] = [];
  for (const [id, card] of entries) {
    const numId = Number(id);
    const isOwned = ownedSet instanceof Set ? ownedSet.has(numId) : Array.isArray(ownedSet) && ownedSet.includes(numId);
    if (isOwned) continue;

    const rarity = (card?.rarity || 'C') as Rarity;
    const s = card?.series || 'Autre';
    const st = seriesStats.get(s);
    const completionPct = st && st.total > 0 ? (st.owned / st.total) * 100 : 0;

    const priceData = collectionPrices instanceof Map ? collectionPrices.get(numId) : collectionPrices?.[numId];
    const median7d =
      pickPositive(priceData?.median7d) ??
      pickPositive(priceData?.median30d) ??
      pickPositive(priceData?.lastPrice) ??
      pickPositive(rarityAvgPrices?.[rarity]) ??
      Number(RARITY_PRICE_FLOORS[rarity] ?? 5);
    const rawSales = priceData?.sales7d;
    const sales7d =
      rawSales !== null && rawSales !== undefined && rawSales !== '' && Number.isFinite(Number(rawSales))
        ? Number(rawSales)
        : 0;

    const affordabilityScore = Math.max(0, 100 - Math.min(100, median7d));
    const liquidityScore = Math.min(100, sales7d * 10);
    const score = Math.round(completionPct * 0.4 + affordabilityScore * 0.4 + liquidityScore * 0.2);

    missingCandidates.push({
      characterId: numId,
      name: card?.name || `Carte #${numId}`,
      series: s,
      rarity,
      completionPct: Math.round(completionPct),
      seriesCompletionPct: Math.round(completionPct),
      refMedian: median7d,
      priorityScore: score
    });
  }

  missingCandidates.sort((a, b) => b.priorityScore - a.priorityScore);
  return missingCandidates.slice(0, limit);
}

export function evaluateWishlistMatch(
  wishItem: {
    characterId?: number;
    id?: number;
    name?: string;
    series?: string;
    rarity?: string;
    maxBudget?: number | string | null;
    budget?: number | string | null;
    budgetChakra?: number | string | null;
    autoBuy?: boolean;
  } | null | undefined,
  listing: ApiListing | null | undefined,
  userChakra = 0,
  reserve = 0
): WishlistMatch | null {
  if (!wishItem || !listing) return null;
  const wishCharId = Number(wishItem.characterId || wishItem.id);
  const listingCharId = Number(listing.character?.id ?? listing.characterId);
  if (wishCharId !== listingCharId) return null;

  const buyout = Number(listing.buyoutPrice);
  if (listing.type !== 'fixed' && !(buyout > 0)) return null;

  const buyPrice = listing.type === 'fixed' ? Number(listing.price) : buyout;
  if (!Number.isFinite(buyPrice) || buyPrice <= 0) return null;

  const rawBudget = [wishItem.maxBudget, wishItem.budget, wishItem.budgetChakra].find(
    (v) => v !== undefined && v !== null && v !== ''
  );
  const parsedBudget =
    rawBudget !== undefined && typeof rawBudget !== 'boolean' && String(rawBudget).trim() !== ''
      ? Number(rawBudget)
      : NaN;
  const maxBudget = Number.isFinite(parsedBudget) && parsedBudget >= 0 ? parsedBudget : Infinity;
  const isUnderBudget = buyPrice <= maxBudget;
  const canAfford = userChakra >= buyPrice + reserve;
  const savings = maxBudget !== Infinity ? Math.max(0, maxBudget - buyPrice) : 0;

  return {
    matches: true,
    listingId: listing.id,
    characterId: wishCharId,
    name: wishItem.name || listing.character?.name || `Carte #${wishCharId}`,
    series: wishItem.series || listing.character?.series || '',
    rarity: wishItem.rarity || listing.character?.rarity || 'C',
    buyPrice,
    maxBudget,
    isUnderBudget,
    canAfford,
    savings,
    shouldAutoBuy: Boolean(wishItem.autoBuy && isUnderBudget && canAfford)
  };
}
