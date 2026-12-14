import type { ApiListing, CollectionEntry } from '../types/kyara';
import { kyaraApi } from './api';
import { state } from './state';
import { computeSpareCopies, computeRecyclableCopies } from '../lib/analytics/fees';
import { extractActiveListings } from './snapshot';
import { loadFlips, withFlip } from './automation/flips';

export function positiveInteger(value: unknown, label: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`${label} invalide`);
  return number;
}

/** True once the page runtime is gone or the user switched the autopilot off mid-run. */
export function isInterrupted(): boolean {
  return (
    state.disposed ||
    state.updatePending ||
    !chrome.runtime?.id ||
    (state.abortWhenMasterOff && !state.currentSettings.masterEnabled)
  );
}

export interface CardAvailability {
  entry: CollectionEntry | undefined;
  listings: ApiListing[];
  pinned: Set<number>;
  listed: number;
  spare: number;
  recyclable: number;
}

type ReserveKind = 'recycle' | 'list';

/**
 * A fresh, in-memory view of what can still be sold or recycled.
 * It is loaded with two requests instead of two per card, and every action reserves its copies
 * synchronously first, so parallel tasks (recycling and selling) can never spend the same copy twice.
 */
export interface CardLedger {
  readonly listings: ApiListing[];
  get(characterId: number): CardAvailability;
  reserve(characterId: number, qty: number, kind: ReserveKind): boolean;
  release(characterId: number, qty: number, kind: ReserveKind): void;
  listingCreated(listing: { id: string; characterId: number; price: number; createdAt?: string }): void;
  listingCancelled(listingId: string): void;
}

const listingCharacterId = (item: ApiListing): number => Number(item?.character?.id ?? item?.characterId);

export function buildCardLedger(collection: CollectionEntry[], marketListings: ApiListing[], pinnedIds: number[]): CardLedger {
  const pinned = new Set<number>(pinnedIds.map(Number));
  const entries = new Map<number, CollectionEntry>();
  for (const item of collection) entries.set(Number(item.characterId ?? item.id), item);
  const listings = extractActiveListings({ listings: marketListings });
  const recycled = new Map<number, number>();
  const pendingList = new Map<number, number>();
  const add = (map: Map<number, number>, id: number, qty: number) =>
    map.set(id, Math.max(0, (map.get(id) || 0) + qty));

  const get = (characterId: number): CardAvailability => {
    const base = entries.get(characterId);
    const gone = recycled.get(characterId) || 0;
    const entry = !base
      ? base
      : {
          ...base,
          qty: Math.max(0, Number(base.qty) - gone),
          ...(base.listable !== undefined && base.listable !== null
            ? { listable: Math.max(0, Number(base.listable) - gone) }
            : {}),
          ...(base.recyclable !== undefined && base.recyclable !== null
            ? { recyclable: Math.max(0, Number(base.recyclable) - gone) }
            : {})
        };
    const listed =
      (pendingList.get(characterId) || 0) +
      listings.reduce(
        (sum, item) => sum + (listingCharacterId(item) === characterId ? Math.max(1, Number(item.qty) || 1) : 0),
        0
      );
    const keep = Math.max(1, Math.floor(Number(state.currentSettings.autoRecycleKeepCopies) || 1));
    const spare = pinned.has(characterId) ? 0 : computeSpareCopies(entry, listed, keep);
    const recyclable = pinned.has(characterId) ? 0 : computeRecyclableCopies(entry, listed, keep);
    return { entry, listings, pinned, listed, spare, recyclable };
  };

  return {
    listings,
    get,
    reserve(characterId, qty, kind) {
      const avail = get(characterId);
      const maxQty = kind === 'recycle' ? avail.recyclable : avail.spare;
      if (!Number.isInteger(qty) || qty <= 0 || qty > maxQty) return false;
      add(kind === 'recycle' ? recycled : pendingList, characterId, qty);
      return true;
    },
    release(characterId, qty, kind) {
      add(kind === 'recycle' ? recycled : pendingList, characterId, -qty);
    },
    listingCreated(listing) {
      add(pendingList, listing.characterId, -1);
      listings.push({ ...listing, status: 'active', qty: 1 });
    },
    listingCancelled(listingId) {
      const index = listings.findIndex((item) => String(item.id) === String(listingId));
      if (index >= 0) listings.splice(index, 1);
    }
  };
}

/**
 * Never authorize a destructive action from a cached dashboard.
 * `ignoreSisterShield`: copies reserved for sister accounts stay available, for transfers to those sisters.
 */
export async function loadCardLedger(opts: { ignoreSisterShield?: boolean } = {}): Promise<CardLedger> {
  const [collection, market, stored, flips] = await Promise.all([
    kyaraApi<unknown>('/me/collection?lean=1'),
    kyaraApi<{ listings?: unknown } | null>('/me/market'),
    chrome.storage.local.get(['kmPinnedCards', 'kmSisterNeededIds']),
    loadFlips()
  ]);
  if (!Array.isArray(collection) || !Array.isArray(market?.listings)) {
    throw new Error('Collection ou annonces indisponibles. Action annulée.');
  }
  const pinnedIds = Array.isArray(stored.kmPinnedCards) ? stored.kmPinnedCards.map(Number).filter(Number.isFinite) : [];
  const sisterIds =
    !opts.ignoreSisterShield && Array.isArray(stored.kmSisterNeededIds)
      ? stored.kmSisterNeededIds.map(Number).filter((id) => Number.isFinite(id) && !flips.get(id)?.investQty)
      : [];
  return buildCardLedger((collection as CollectionEntry[]).map((e) => withFlip(e, flips)), market.listings as ApiListing[], Array.from(new Set([...pinnedIds, ...sisterIds])));
}

/** Single-card check used by manual commands. */
export async function getCardAvailability(
  characterId: number,
  opts: { ignoreSisterShield?: boolean } = {}
): Promise<CardAvailability> {
  return (await loadCardLedger(opts)).get(characterId);
}
