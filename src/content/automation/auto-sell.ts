import type { DashboardInput } from '../../types/kyara';
import { kyaraApi } from '../api';
import { mayProceed } from '../approvals';
import { errorCode, errorText } from '../errors';
import { state } from '../state';
import { runtimeCache } from '../cache';
import { appendJournal } from '../journal';
import { evaluateDuplicate } from '../../lib/analytics/duplicates';
import { DEFAULT_RECYCLE_VALUES } from '../../lib/analytics/constants';
import { isRecyclingWorthIt } from '../../lib/analytics/fees';
import { listingHours } from '../../lib/analytics/sell-profile';
import { createLimiter } from '../../lib/concurrency';
import type { DuplicateCard, Rarity } from '../../types/kyara';
import { isRarityAllowedForAutoSell, type SellMode } from '../../types/settings';
import { isInterrupted, loadCardLedger, type CardLedger } from '../safety';
import { fetchLiveStats } from './sell-live';
import { recycleCopies } from './auto-recycle';
import { HINT_TTL_MS, loadRepriceHints, retireStaleListings, saveRepriceHints } from './reprice';

export interface SellOptions {
  /** Overrides the saved sell mode for this run only (e.g. the "sell everything fast" button). */
  mode?: SellMode;
}

export interface SellResult {
  listedCount: number;
  slotsAvailable: number;
  repriced: number;
  recycledCopies: number;
}

const FETCH_CONCURRENCY = 5;
const FLIP_RETRY_MS = 30 * 60_000;

function sellPriority(d: DuplicateCard): number {
  if (d.flip) return Infinity; // chakra is already tied up in the copy bought for resale
  const p = d.saleProb?.p12h ?? 10;
  return p * (d.fees?.netProceeds ?? 0);
}

function evaluateDuplicateFromCache(
  charId: number,
  seed: (DuplicateCard & { median30d?: number | null }) | null,
  book: CardLedger,
  recycleMap: Record<string, number>,
  settings: typeof state.currentSettings
) {
  const avail = book.get(charId);
  const catalogCard = runtimeCache.catalogById?.get(charId) || {
    id: charId,
    name: seed?.name || avail.entry?.name || `Carte #${charId}`,
    rarity: seed?.rarity || avail.entry?.rarity || 'C',
    series: seed?.series || avail.entry?.series || ''
  };
  const cachedStats = runtimeCache.collectionPrices.get(charId);
  const stats =
    cachedStats ??
    (seed
      ? {
          median7d: seed.referenceMedian ?? null,
          median30d:
            seed.median30d ??
            (seed.isSurging && seed.referenceMedian && seed.trendPct
              ? Math.floor(seed.referenceMedian / (1 + seed.trendPct / 100))
              : seed.referenceMedian) ??
            null,
          lowestFixed: seed.lowestFixed ?? null,
          highestFixed: seed.highestFixed ?? null,
          sales7d: seed.sales7d ?? null
        }
      : {});
  const cardRecycleMap =
    seed && Number.isFinite(Number(seed.recycleValue)) && Number(seed.recycleValue) > 0
      ? { ...recycleMap, [catalogCard.rarity]: Number(seed.recycleValue) }
      : recycleMap;
  const pinned = seed?.pinned ? new Set<number>([...avail.pinned, charId]) : avail.pinned;
  return evaluateDuplicate(
    catalogCard,
    avail.entry || { characterId: charId, qty: seed ? 0 : 2 },
    stats,
    cardRecycleMap,
    settings,
    avail.listed,
    pinned
  );
}

export async function executeAutoSell(dashboard: DashboardInput, ledger?: CardLedger, options: SellOptions = {}): Promise<SellResult> {
  const settings = options.mode ? { ...state.currentSettings, autoSellMode: options.mode } : state.currentSettings;
  const result: SellResult = { listedCount: 0, slotsAvailable: 0, repriced: 0, recycledCopies: 0 };
  const book = ledger ?? (await loadCardLedger());
  const hints = await loadRepriceHints();
  const recycleMap = runtimeCache.recycleMap || { ...DEFAULT_RECYCLE_VALUES };

  // Dashboard duplicates come from evaluateDuplicate (snapshot.ts), so they are full DuplicateCards.
  const sourceDuplicates = dashboard?.duplicates ? [...(dashboard.duplicates as DuplicateCard[])] : [];
  const duplicates: DuplicateCard[] = options.mode
    ? sourceDuplicates.map((d) => evaluateDuplicateFromCache(Number(d.characterId), d, book, recycleMap, settings))
    : sourceDuplicates;

  const stale = await retireStaleListings({ book, duplicates, hints, settings });
  result.repriced = stale.cancelled;

  // Ensure cards in stale.chars that are NOT in duplicates are added to duplicates
  // using book.get(charId) and runtimeCache.catalogById?.get(charId) so they are never orphaned after cancellation
  const knownDupIds = new Set<number>(duplicates.map((d) => Number(d.characterId)));
  for (const charId of stale.chars) {
    if (!knownDupIds.has(charId)) {
      duplicates.push(evaluateDuplicateFromCache(charId, null, book, recycleMap, settings));
      knownDupIds.add(charId);
    }
  }

  const maxSlots = Math.max(1, Math.min(10, Number(settings.autoSellMaxListings ?? 10)));
  let slots = Math.max(0, maxSlots - book.listings.length);
  result.slotsAvailable = slots;
  if (slots <= 0) return result;

  const recycleRarities: string[] = Array.isArray(settings.autoRecycleRarities) ? settings.autoRecycleRarities : ['C', 'U', 'R'];
  const eligible = (d: DuplicateCard) => {
    const customThreshold = Number(settings.autoRecycleMaxNetByRarity?.[d.rarity as Rarity] ?? 0);
    return (
      !d.pinned &&
      d.spare > 0 &&
      (Boolean(d.flip) || isRarityAllowedForAutoSell((d.rarity || 'C') as Rarity, settings)) &&
      Boolean(
        d.canAutoSell ||
          (d.canAutoRecycle &&
            settings.autoRecycleEnabled &&
            recycleRarities.includes(d.rarity) &&
            (d.sellProfile?.turbo || customThreshold > 0))
      )
    );
  };
  const listedChars = new Set<number>(book.listings.map((l) => Number(l.character?.id ?? l.characterId)));
  const rawPool = duplicates
    .filter((d) => !listedChars.has(d.characterId) && (stale.chars.has(d.characterId) || eligible(d)))
    .sort((a, b) => (sellPriority(b) - sellPriority(a)) || 0);

  // Exclude candidates currently in eviction cooldown so evicted cards are not immediately re-listed.
  const now = Date.now();
  const isEvicted = (d: DuplicateCard) => {
    const hint = hints.get(d.characterId);
    return Boolean(hint?.evictedUntil && hint.evictedUntil > now);
  };
  const pool = rawPool.filter((d) => !isEvicted(d));
  if (pool.length === 0) return result;

  // Market reads for upcoming cards run ahead while the current card is being listed.
  const conservative = Boolean(settings.multiAccountSafeMode || globalThis.__kmAndroidShimReady);
  const lookahead = conservative
    ? Math.min(pool.length, Math.max(1, Math.min(3, slots)))
    : Math.min(pool.length, Math.max(1, Math.min(8, slots * 2)));
  const fetchLimiter = createLimiter(conservative ? 2 : FETCH_CONCURRENCY);
  const live = new Map<number, ReturnType<typeof fetchLiveStats>>();
  const prefetch = (i: number) => {
    if (i < pool.length && !live.has(i)) live.set(i, fetchLimiter(() => fetchLiveStats(pool[i])));
  };
  for (let i = 0; i < lookahead; i += 1) prefetch(i);

  try {
    for (let i = 0; i < pool.length; i += 1) {
      if (slots <= 0 || isInterrupted()) break;
      prefetch(i + lookahead);
      const cand = pool[i];
      const stats = await live.get(i)!;
      const avail = book.get(cand.characterId);
      if (avail.spare <= 0) continue;

      const ev = evaluateDuplicate(
        { id: cand.characterId, name: cand.name, rarity: cand.rarity, series: cand.series },
        avail.entry,
        stats,
        { [cand.rarity]: cand.recycleValue },
        settings,
        avail.listed,
        avail.pinned
      );
      const canRecycle = settings.autoRecycleEnabled && recycleRarities.includes(cand.rarity);
      const customThreshold = Number(settings.autoRecycleMaxNetByRarity?.[cand.rarity as Rarity] ?? 0);

      if (ev.canAutoRecycle && canRecycle && (ev.sellProfile?.turbo || customThreshold > 0)) {
        const recQty = avail.recyclable ?? avail.spare;
        if (recQty <= 0 || !book.reserve(cand.characterId, recQty, 'recycle')) continue;
        const done = await recycleCopies(
          book,
          cand,
          recQty,
          customThreshold > 0 && !ev.sellProfile?.turbo ? 'Recyclage Seuil Net' : 'Recyclage Turbo'
        );
        if (done) result.recycledCopies += done.qty;
        continue;
      }
      // canAutoSell implies a priced evaluation; skip defensively if pricing is missing.
      if (!ev.canAutoSell || !ev.prices || !ev.fees) continue;

      let price = ev.prices.recommended;
      const hint = hints.get(cand.characterId);
      if (hint && Date.now() - hint.at < HINT_TTL_MS) {
        if (
          !ev.flip && hint.ceiling < ev.prices.minSafe && ev.sellProfile?.recycleStale && canRecycle &&
          isRecyclingWorthIt(ev.prices.minSafe, ev.recycleValue, settings.autoSellMinNetOverRecycle)
        ) {
          // Stalled below the safety floor: free the slot by recycling instead of dumping.
          hints.delete(cand.characterId);
          if (book.reserve(cand.characterId, 1, 'recycle')) {
            const done = await recycleCopies(book, cand, 1, 'Recyclé après stagnation');
            if (done) result.recycledCopies += done.qty;
          }
          continue;
        }
        price = Math.min(price, Math.max(hint.ceiling, ev.prices.minSafe));
      }
      const durationHours = ev.sellProfile ? listingHours(ev.sellProfile, ev.sales7d) : 12;

      if (settings.dryRun) {
        slots -= 1;
        result.listedCount += 1;
        await appendJournal(
          'sell',
          `[SIMULATION] Mettrait en vente ${cand.name} [${cand.rarity}] à ${price} ◆ (${ev.sellTier}, net ${ev.fees.netProceeds} ◆)`
        );
        continue;
      }
      if (!(await mayProceed({ kind: 'sell', characterId: cand.characterId, name: cand.name, rarity: cand.rarity, qty: 1, amount: price, ...(ev.flip ? { target: ev.flip.target } : {}) }))) continue;
      if (!book.reserve(cand.characterId, 1, 'list')) continue;
      try {
        const created = await kyaraApi<{ id?: string | number; endsAt?: string; createdAt?: string } | null>('/market/listings', {
          method: 'POST',
          withPass: true,
          priority: 'high',
          body: { characterId: cand.characterId, type: 'fixed', price, buyoutPrice: null, durationHours }
        });
        slots -= 1;
        result.listedCount += 1;
        const info = {
          characterId: cand.characterId,
          name: cand.name,
          price,
          endsAt: created?.endsAt || null,
          createdAt: created?.createdAt || new Date().toISOString()
        };
        book.listingCreated({ id: String(created?.id ?? `local-${cand.characterId}-${Date.now()}`), ...info });
        if (created?.id) state.previousActiveListings.set(String(created.id), info);
        await appendJournal(
          'sell',
          `Mise en vente ${ev.sellTier === 'fast' ? '⚡ rapide' : ev.sellTier === 'patient' ? 'patiente' : 'auto'} : ${cand.name} [${cand.rarity}] à ${price} ◆ (net +${ev.fees.netProceeds} ◆ · prob 24h ${ev.saleProb?.p24h ?? '?'}%)`
        );
      } catch (err) {
        book.release(cand.characterId, 1, 'list');
        // Likely still locked by Kyara: try again later instead of at every cycle.
        if (ev.flip) hints.set(cand.characterId, { steps: 0, ...hint, ceiling: price, at: Date.now(), evictedUntil: Date.now() + FLIP_RETRY_MS });
        await appendJournal(ev.flip?.investQty ? 'info' : 'warn', `Échec mise en vente ${cand.name} : ${errorText(err)}`);
        if (errorCode(err) === 'too_many_listings' || errorCode(err) === 'pass_required') break;
      }
    }
  } finally {
    result.slotsAvailable = slots;
    await saveRepriceHints(hints).catch(() => {});
  }
  return result;
}
