import type { ApiListing } from '../../types/kyara';
import { kyaraApi } from '../api';
import { computeLiveMarketDepth } from '../../lib/analytics/market-depth';

export interface LiveStats {
  median7d: number | null;
  median30d: number | null;
  sales7d: number | null;
  liveDepth: ReturnType<typeof computeLiveMarketDepth>;
  lowestFixed: number | null;
  highestFixed: number | null;
  bestBuyOrder: number | null;
}

/**
 * Reads the live market for one card (three independent GETs, run together).
 * `ignoredListingId`: an offer about to be bought, which will not compete with ours.
 */
export async function fetchLiveStats(cand: {
  characterId: number;
  referenceMedian?: number | null;
  sales7d?: number | null;
}, ignoredListingId?: string): Promise<LiveStats> {
  const id = cand.characterId;
  const [listings, orders, prices] = await Promise.all([
    kyaraApi<{ items?: ApiListing[] } | null>(`/market/listings?characterId=${id}&type=fixed&sort=price_asc&pageSize=20`, { auth: true }).catch(() => null),
    kyaraApi<unknown>(`/market/buy-orders?characterId=${id}`, { auth: true }).catch(() => null),
    kyaraApi<{ median7d?: number | null; median30d?: number | null; sales7d?: number | null } | null>(`/market/prices/${id}`, { auth: false }).catch(() => null)
  ]);
  const refMedian = prices?.median7d ?? cand.referenceMedian ?? null;
  const liveDepth = computeLiveMarketDepth(listings?.items?.filter((l) => String(l.id) !== ignoredListingId), refMedian);
  const orderItems = (orders as { items?: unknown } | null)?.items;
  const orderList = (Array.isArray(orders) ? orders : Array.isArray(orderItems) ? orderItems : []) as Array<{ isMine?: boolean; price?: number } | null>;
  const bids = orderList.filter((o) => !o?.isMine).map((o) => Number(o?.price) || 0);
  const bestBid = bids.length ? Math.max(...bids) : 0;
  return {
    median7d: refMedian,
    median30d: prices?.median30d ?? cand.referenceMedian ?? null,
    sales7d: prices?.sales7d ?? cand.sales7d ?? null,
    liveDepth,
    lowestFixed: liveDepth.lowestFixed,
    highestFixed: liveDepth.highestFixed,
    bestBuyOrder: bestBid > 0 ? bestBid : null
  };
}
