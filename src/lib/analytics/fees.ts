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

export function computeRecyclableCopies(entry: CollectionEntry | null | undefined, activeListedQty = 0, keepCopies = 1): number {
  if (!entry || entry.pinned) return 0;
  const qty = Math.max(0, Math.floor(Number(entry.qty) || 0));
  const keep = Math.max(1, Math.floor(Number(keepCopies) || 1));
  if (qty <= keep) return 0;
  const locked = Math.max(0, Math.floor(Number(entry.locked ?? entry.lockedQty) || 0));
  const listed = Math.max(0, Math.floor(Number(activeListedQty) || 0));
  return Math.max(0, qty - locked - listed - keep);
}

export function computeSpareCopies(entry: CollectionEntry | null | undefined, activeListedQty = 0, keepCopies = 1): number {
  if (!entry || entry.pinned || isResaleBlocked(entry)) return 0;
  if (!Number.isFinite(Number(entry.qty))) return 0;
  const qty = Math.max(0, Math.floor(Number(entry.qty) || 0));
  const keep = Math.max(1, Math.floor(Number(keepCopies) || 1));
  if (qty <= keep) return 0;
  const locked = Math.max(0, Math.floor(Number(entry.locked ?? entry.lockedQty) || 0));
  const listed = Math.max(0, Math.floor(Number(activeListedQty) || 0));
  const resaleLocked =
    typeof entry.resaleLocked === 'number' ? Math.max(0, Math.floor(entry.resaleLocked)) : 0;
  const byFormula = Math.max(0, qty - locked - resaleLocked - listed - keep);
  const serverListable =
    entry.listable !== undefined && entry.listable !== null
      ? Math.max(0, Math.min(qty - listed - keep, Math.floor(Number(entry.listable) || 0)))
      : byFormula;
  return Math.max(0, Math.min(byFormula, serverListable));
}
