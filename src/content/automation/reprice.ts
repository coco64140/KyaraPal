import { approvalState } from '../../lib/approvals';
import { readApprovals } from '../approvals';
import { kyaraApi } from '../api';
import { state } from '../state';
import { appendJournal } from '../journal';
import { mapLimit } from '../../lib/concurrency';
import { computeLiveMarketDepth } from '../../lib/analytics/market-depth';
import { DEFAULT_RECYCLE_VALUES, RARITY_PRICE_FLOORS } from '../../lib/analytics/constants';
import { computeListingFee, computeNetProceeds, isRecyclingWorthIt } from '../../lib/analytics/fees';
import { nextRepriceCeiling, patienceMinutes, resolveSellProfile } from '../../lib/analytics/sell-profile';
import type { CardLedger } from '../safety';
import { loadLoneSales, recordUnsoldListing } from './flips';
import type { ApiListing, DuplicateCard, Rarity } from '../../types/kyara';
import { isRarityAllowedForAutoSell } from '../../types/settings';

const HINTS_KEY = 'kmRepriceHints';
export const HINT_TTL_MS = 24 * 3600 * 1000;
/** Failed tries are remembered longer than the price ceiling: two of them can be days apart. */
const TRIES_TTL_MS = 14 * 24 * 3600 * 1000;
const MAX_TRIES = 5;
export const REST_MS = 7 * 24 * 3600 * 1000;

/** After a listing stalls, the next listing of that card must start below this price. */
export interface RepriceHint {
  ceiling: number;
  /** Listings in a row without a buyer, and what they cost in fees. */
  steps: number;
  fees?: number;
  at: number;
  /** No new listing before this time. */
  evictedUntil?: number;
}

export async function loadRepriceHints(now = Date.now()): Promise<Map<number, RepriceHint>> {
  const stored = (await chrome.storage.local.get(HINTS_KEY)) as Record<string, Record<string, RepriceHint> | undefined>;
  const hints = new Map<number, RepriceHint>();
  for (const [id, hint] of Object.entries(stored[HINTS_KEY] || {})) {
    if (hint && (now - Number(hint.at) < TRIES_TTL_MS || Number(hint.evictedUntil) > now) && Number(hint.ceiling) > 0) hints.set(Number(id), hint);
  }
  return hints;
}

export async function saveRepriceHints(hints: Map<number, RepriceHint>): Promise<void> {
  await chrome.storage.local.set({ [HINTS_KEY]: Object.fromEntries(hints) });
}

/** Called when a sale is confirmed: the market accepted our price, so stop stepping it down. */
export async function clearRepriceHint(characterId: number): Promise<void> {
  const hints = await loadRepriceHints();
  if (hints.delete(Number(characterId))) await saveRepriceHints(hints);
}

/**
 * Adds one listing without a buyer. The card rests once the fees have eaten half of what selling would bring over
 * recycling, or after MAX_TRIES listings: going on would only pay more fees.
 */
export function countUnsold(prev: RepriceHint | undefined, price: number, ceiling: number, recycleValue: number, now = Date.now()): RepriceHint & { isResting: boolean } {
  const steps = (prev?.steps || 0) + 1;
  const fees = (prev?.fees || 0) + computeListingFee(price);
  const isResting = steps >= MAX_TRIES || (steps >= 2 && fees * 2 >= computeNetProceeds(price) - recycleValue);
  return { ceiling, steps, fees, at: now, isResting };
}

/** Rests the card: its tries start again from zero afterwards. */
async function rest(hints: Map<number, RepriceHint>, characterId: number, name: string, { steps, fees, ceiling, at }: RepriceHint): Promise<void> {
  hints.set(characterId, { ceiling, steps: 0, fees: 0, at, evictedUntil: at + REST_MS });
  await appendJournal('info', `${name} : plus d'annonce pendant 7 jours, ${steps} sans acheteur (${fees} ◆ de frais).`, { characterId });
}

/** A listing that reached its end while nobody was watching it. */
export async function noteEndedListing(info: { characterId: number; name: string; price: number }, recycleValue: number): Promise<void> {
  const hints = await loadRepriceHints();
  const { isResting, ...hint } = countUnsold(hints.get(info.characterId), info.price, info.price, recycleValue);
  if (isResting) await rest(hints, info.characterId, info.name, hint);
  else hints.set(info.characterId, hint);
  await saveRepriceHints(hints);
}

const listingCharacterId = (listing: ApiListing): number => Number(listing?.character?.id ?? listing?.characterId);

function resolveListingProfile(
  dup: DuplicateCard | undefined,
  listing: ApiListing,
  settings: RetireInput['settings']
): ReturnType<typeof resolveSellProfile> {
  const refPrice = dup?.referenceMedian ?? (Number(listing?.price) || null);
  const resolved = resolveSellProfile(settings, refPrice);
  return dup?.sellProfile?.tier === resolved.tier ? dup.sellProfile : resolved;
}

function resolveListingFloor(
  dup: DuplicateCard | undefined,
  rarity: string | undefined,
  profile: ReturnType<typeof resolveSellProfile>
): number {
  if (!dup?.sellProfile || dup.flip || dup.sellProfile.tier === profile.tier) {
    return Number(dup?.prices?.minSafe) || 0;
  }
  const refMedian = Number(dup?.referenceMedian) > 0 ? Number(dup.referenceMedian) : 0;
  const medianFloorPct = Math.max(30, Math.min(100, profile.medianFloorPct));
  const baseFloor = refMedian ? Math.ceil((refMedian * medianFloorPct) / 100) : 0;
  const key = (rarity || dup?.rarity || 'C') as keyof typeof DEFAULT_RECYCLE_VALUES;
  const recycleVal = Number(dup?.recycleValue) || DEFAULT_RECYCLE_VALUES[key] || 1;
  const rarityFloor = RARITY_PRICE_FLOORS[key] ?? 3;
  return Math.max(recycleVal + 1, rarityFloor, baseFloor);
}

interface RetireInput {
  book: CardLedger;
  duplicates: DuplicateCard[];
  hints: Map<number, RepriceHint>;
  settings: typeof state.currentSettings;
}

/**
 * Cancels, in parallel, listings that found no buyer in the time such a card usually takes to sell, and records
 * a lower price ceiling (or eviction cooldown). Being undercut is no reason to act sooner: each listing costs a
 * fee, and the cheaper offer leaves with the next buyer.
 */
export async function retireStaleListings({ book, duplicates, hints, settings }: RetireInput) {
  const chars = new Set<number>();
  if (Number(settings.autoSellExpireHours ?? 12) <= 0 || !book.listings.length) return { cancelled: 0, chars };

  const now = Date.now();
  const { kmPinnedCards = [] } = await chrome.storage.local.get('kmPinnedCards');
  const pinned = new Set<number>((Array.isArray(kmPinnedCards) ? kmPinnedCards : []).map(Number));
  const recycleRarities: string[] = Array.isArray(settings.autoRecycleRarities) ? settings.autoRecycleRarities : ['C', 'U'];
  const approvals = await readApprovals();
  const loneSales = await loadLoneSales();
  const dupById = new Map<number, DuplicateCard>(duplicates.map((d) => [Number(d.characterId), d]));
  const listedIds = new Set<number>(book.listings.map((l) => listingCharacterId(l)).filter(Boolean));

  const eligible: Array<{
    listing: ApiListing;
    characterId: number;
    rarity: string | undefined;
    dup: DuplicateCard | undefined;
    profile: ReturnType<typeof resolveSellProfile>;
    ageMinutes: number;
    patience: number;
  }> = [];

  for (const listing of book.listings) {
    const characterId = listingCharacterId(listing);
    const rarity = listing.character?.rarity || listing.rarity || dupById.get(characterId)?.rarity;
    const createdMs = Date.parse(listing.createdAt || '');
    // Without its replacement, the copy stays on sale at the price it was given.
    if (!Number.isFinite(createdMs) || pinned.has(characterId) || loneSales.has(characterId)) continue;
    const dup = dupById.get(characterId);
    if (rarity && !dup?.flip && !isRarityAllowedForAutoSell(rarity as Rarity, settings)) continue;

    // Taken down, it could not go back on sale without the player's consent.
    const sale = { kind: 'sell' as const, characterId, rarity: String(rarity || ''), amount: Number(listing.price), qty: 1 };
    if (approvalState(approvals, sale, settings) !== 'go') continue;

    const profile = resolveListingProfile(dup, listing, settings);
    const ageMinutes = (now - createdMs) / 60000;
    const lifeMinutes = (Date.parse(listing.endsAt || '') - createdMs) / 60000;
    const patience = patienceMinutes(profile, dup?.sales7d, lifeMinutes > 0 ? lifeMinutes : profile.durationHours * 60);
    if (ageMinutes < patience) continue;

    eligible.push({ listing, characterId, rarity, dup, profile, ageMinutes, patience });
  }

  if (!eligible.length) return { cancelled: 0, chars };

  // Fetch live lowest fixed listing price in parallel only for eligible listings (1 GET each).
  const liveLowestResults = await mapLimit(eligible, 5, async ({ characterId }) => {
    const listings = await kyaraApi<{ items?: ApiListing[] } | null>(
      `/market/listings?characterId=${characterId}&type=fixed&sort=price_asc&pageSize=20`,
      { auth: true }
    ).catch(() => null);
    return computeLiveMarketDepth(listings?.items).lowestFixed;
  });

  const staleItems: Array<{
    listing: ApiListing;
    liveLowest: number | null;
    isEvicted: boolean;
    canRecycle: boolean;
    recycleValue: number;
    name: string;
    profile: ReturnType<typeof resolveSellProfile>;
  }> = [];

  eligible.forEach(({ listing, characterId, rarity, dup, profile, ageMinutes, patience }, idx) => {
    const res = liveLowestResults[idx];
    const liveLowest = res && res.status === 'fulfilled' ? res.value : null;

    const floor = resolveListingFloor(dup, rarity, profile);
    const recycleValue = Number(dup?.recycleValue) || DEFAULT_RECYCLE_VALUES[rarity as Rarity] || 1;
    const canRecycle =
      !dup?.flip && profile.recycleStale && settings.autoRecycleEnabled && Boolean(rarity && recycleRarities.includes(rarity)) &&
      isRecyclingWorthIt(floor, recycleValue, settings.autoSellMinNetOverRecycle);
    let isEvicted = false;

    // Eliminate the Floor Deadlock
    if (floor > 0 && Number(listing.price) <= floor) {
      if (canRecycle) {
        // Cancel it so auto-sell recycles it immediately
      } else if (ageMinutes >= patience * 2) {
        // Stalled at floor for twice the wait: free the slot if slots are full or other cards wait in inventory
        const maxSlots = Math.max(1, Math.min(10, Number(settings.autoSellMaxListings ?? 10)));
        const hasWaiting = duplicates.some((d) => {
          const id = Number(d.characterId);
          return (
            id !== characterId &&
            !listedIds.has(id) &&
            !pinned.has(id) &&
            Boolean(d.canAutoSell) &&
            Number(d.spare) > 0 &&
            !((hints.get(id)?.evictedUntil || 0) > now)
          );
        });
        if (book.listings.length >= maxSlots || hasWaiting) {
          isEvicted = true;
        } else {
          return;
        }
      } else {
        // Within 2x window at floor with no recycle: keep listing
        return;
      }
    }

    const name = listing.name || listing.character?.name || dup?.name || `Carte #${characterId}`;
    staleItems.push({ listing, liveLowest, isEvicted, canRecycle, recycleValue, name, profile });
  });

  if (!staleItems.length) return { cancelled: 0, chars };
  if (settings.dryRun) {
    for (const item of staleItems) {
      await appendJournal(
        'sell',
        `[SIMULATION] Réévaluerait l'annonce stagnante : ${item.listing.name || item.listing.character?.name || listingCharacterId(item.listing)}${item.isEvicted ? ' (éviction temporaire)' : ''}`
      );
    }
    return { cancelled: 0, chars };
  }

  const results = await mapLimit(staleItems, 3, async (item) => {
    await kyaraApi(`/market/listings/${encodeURIComponent(String(item.listing.id))}/cancel`, { method: 'POST', priority: 'high' });
    return item;
  });

  let cancelled = 0;
  const failures: string[] = [];
  for (const result of results) {
    if (result.status === 'rejected') {
      failures.push(String(result.reason?.message || result.reason));
      continue;
    }
    const { listing, liveLowest, isEvicted, canRecycle, recycleValue, name, profile } = result.value;
    const characterId = listingCharacterId(listing);
    book.listingCancelled(String(listing.id));
    state.previousActiveListings.delete(String(listing.id));
    await recordUnsoldListing(String(listing.id), { characterId, price: Number(listing.price) }).catch(() => {});

    let ceiling = nextRepriceCeiling(Number(listing.price), profile.repriceDiscountPct);
    if (liveLowest !== null && liveLowest < Number(listing.price)) {
      ceiling = Math.min(ceiling, Math.max(1, liveLowest - 1));
    }

    cancelled += 1;
    const { isResting, ...hintEntry } = countUnsold(hints.get(characterId), Number(listing.price), ceiling, recycleValue, now);
    if (isResting && !canRecycle) {
      await rest(hints, characterId, name, hintEntry);
      continue;
    }
    if (isEvicted) {
      hintEntry.evictedUntil = now + 2 * 3600 * 1000;
    } else {
      chars.add(characterId);
    }
    hints.set(characterId, hintEntry);
  }

  if (cancelled) {
    await saveRepriceHints(hints);
    await appendJournal('info', `${cancelled} annonce(s) stagnante(s) retirée(s) : relancées moins chères après réévaluation.`);
  }
  if (failures.length) await appendJournal('warn', `Retrait impossible (${failures.length}) : ${failures[0]}`);
  return { cancelled, chars };
}
