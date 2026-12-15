import type { CollectionEntry } from '../../types/kyara';
import { MARKET_FEES } from './constants';

export async function yieldIfNeeded(deadline: number): Promise<number> {
  if (typeof performance !== 'undefined' && performance.now() >= deadline) {
    // scheduler.yield() is not in every browser or in the DOM typings yet.
    const scheduler = typeof window !== 'undefined' ? (window as { scheduler?: { yield?: () => Promise<void> } }).scheduler : undefined;
    if (scheduler?.yield) {
      await scheduler.yield();
    } else {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return performance.now() + 50;
  }
  return deadline;
}

export function computeListingFee(price: number): number {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  if (p <= 0) return 0;
  return Math.max(MARKET_FEES.listingFeeMin, Math.ceil((p * MARKET_FEES.listingFeePct) / 100));
}

export function computeSaleTax(price: number): number {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  if (p <= 0) return 0;
  return Math.ceil((p * MARKET_FEES.saleTaxPct) / 100);
}

export function computeNetProceeds(price: number): number {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  if (p <= 0) return 0;
  const fee = computeListingFee(p);
  const tax = computeSaleTax(p);
  return Math.max(0, p - fee - tax);
}

export function isResaleBlocked(entry: CollectionEntry | null | undefined, now = Date.now()): boolean {
  if (!entry) return false;
  if (entry.sellBlock || entry.resaleLocked === true) return true;
  if (entry.resaleUntil) {
    const untilMs = Date.parse(entry.resaleUntil);
    if (Number.isFinite(untilMs) && untilMs > now) return true;
  }
  return false;
}

/** Lowest price whose net proceeds pay back `paid`. */
export function computeBreakEvenPrice(paid: number): number {
  let price = Math.max(1, Math.ceil(paid));
  while (computeNetProceeds(price) < paid) price += 1;
  return price;
}

/** Recycling an unsold card only makes sense when selling it at its lowest price, fees paid, brings about as much. */
export const isRecyclingWorthIt = (lowestPrice: number, recycleValue: number, minNetOverRecycle = 2): boolean =>
  computeNetProceeds(lowestPrice) - recycleValue < minNetOverRecycle;

const count = (value: unknown): number => Math.max(0, Math.floor(Number(value) || 0));

export function computeRecyclableCopies(entry: CollectionEntry | null | undefined, activeListedQty = 0, keepCopies = 1): number {
  if (!entry || entry.pinned) return 0;
  // Kyara does not say which copy it recycles: copies bought for resale are off limits until one is sold.
  const reserved = count(entry.locked ?? entry.lockedQty) + count(entry.flip?.qty);
  return Math.max(0, count(entry.qty) - reserved - count(activeListedQty) - Math.max(1, count(keepCopies)));
}

/**
 * Copies that can be listed now while `keepCopies` stay in the collection.
 * A copy under resale lock cannot be listed, but it counts as a kept one: with 2 copies, one of them
 * just bought and locked, the older copy can be sold.
 * Copies the player bought only to resell them (`investQty`) are not kept, even the last one.
 */
/** `keepNone`: the player chose to part with the last copy too. */
export function computeSpareCopies(entry: CollectionEntry | null | undefined, activeListedQty = 0, keepCopies = 1, keepNone = false): number {
  if (!entry || entry.pinned) return 0;
  const qty = count(entry.qty);
  const listed = count(activeListedQty);
  const flipQty = count(entry.flip?.qty);
  const locked = count(entry.locked ?? entry.lockedQty);
  // `locked` may hold copies engaged elsewhere: only our own resale purchases are known to stay.
  const lockedElsewhere = Math.max(0, locked - flipQty);
  const kept = keepNone ? 0 : Math.min(Math.max(1, count(keepCopies)), Math.max(0, qty - count(entry.flip?.investQty)));
  const beyondKept = qty - lockedElsewhere - listed - kept;

  const serverListable = entry.listable !== undefined && entry.listable !== null ? count(entry.listable) : null;
  let available: number;
  if (serverListable !== null) {
    available = serverListable;
  } else if (isResaleBlocked(entry)) {
    // The lock says nothing about how many copies it holds, unless we bought them ourselves.
    available = flipQty > 0 ? qty - Math.max(locked, flipQty) - listed : 0;
  } else {
    available = qty - locked - (typeof entry.resaleLocked === 'number' ? count(entry.resaleLocked) : 0) - listed;
  }
  return Math.max(0, Math.min(beyondKept, available));
}
