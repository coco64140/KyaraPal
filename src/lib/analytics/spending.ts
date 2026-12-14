import type { CumulativeStats } from '../../types/journal';

interface StoredPurchase {
  ts?: number;
  price?: unknown;
}

/** shortcut: buy orders filled by Kyara are in no journal, so they are not counted; add them once their end is tracked. */
export const spentSince = (history: unknown, since: number): number =>
  (Array.isArray(history) ? (history as StoredPurchase[]) : []).reduce(
    (sum, p) => sum + (Number(p?.ts) >= since && Number(p?.price) > 0 ? Number(p.price) : 0),
    0
  );

/** Chakra spent on cards since the counters started. */
export const totalSpent = (stats: Partial<CumulativeStats> | null | undefined, history: unknown): number =>
  stats?.chakraSpent ?? spentSince(history, Number(stats?.startedAt) || 0);
