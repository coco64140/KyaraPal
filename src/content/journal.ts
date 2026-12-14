import type { CumulativeStats, HourlyChakraBucket } from '../types/journal';
import * as cacheModule from './cache';
import { state } from './state';
import type { PriceInfo, PulledCard, StoredPull } from './types';
import type { Rarity } from '../types/kyara';
import { RARITY_PRICE_FLOORS } from '../lib/analytics/constants';
import { computeNetProceeds } from '../lib/analytics/fees';
import { totalSpent } from '../lib/analytics/spending';

export const JOURNAL_MAX = 500;
export const BUY_HISTORY_MAX = 500;

function updateHourlyHistory(
  existing: HourlyChakraBucket[] | undefined,
  deltaSales: number,
  deltaRecycle: number
): HourlyChakraBucket[] {
  const list = Array.isArray(existing) ? existing.map((b) => ({ ...b })) : [];
  if (!deltaSales && !deltaRecycle) return list;
  const hourTs = Math.floor(Date.now() / 3600000) * 3600000;
  const idx = list.findIndex((b) => b.hourTs === hourTs);
  if (idx >= 0) {
    list[idx].salesChakra = (list[idx].salesChakra || 0) + deltaSales;
    list[idx].recycleChakra = (list[idx].recycleChakra || 0) + deltaRecycle;
    list[idx].totalChakra = list[idx].salesChakra + list[idx].recycleChakra;
  } else {
    list.push({ hourTs, salesChakra: deltaSales, recycleChakra: deltaRecycle, totalChakra: deltaSales + deltaRecycle });
  }
  return list.sort((a, b) => a.hourTs - b.hourTs).slice(-24);
}

export async function recordConfirmedSale(id: string, info: { characterId?: number; name: string; price: number }): Promise<boolean> {
  return navigator.locks.request('kyara-manager-sales', async () => {
    const { kmRecordedSales } = await chrome.storage.local.get('kmRecordedSales');
    const seen = Array.isArray(kmRecordedSales) ? kmRecordedSales : [];
    if (seen.includes(id)) return false;
    const net = computeNetProceeds(info.price);
    await navigator.locks.request('kyara-manager-metrics', async () => {
      const { kmCumulativeStats } = await chrome.storage.local.get('kmCumulativeStats');
      const current = { ...DEFAULT_CUMULATIVE_STATS, ...(kmCumulativeStats as Partial<CumulativeStats> || {}) };
      const hourlyHistory = updateHourlyHistory(current.hourlyHistory, net, 0);
      await chrome.storage.local.set({
        kmRecordedSales: [id, ...seen].slice(0, 1000),
        kmCumulativeStats: { ...current, cardsSold: current.cardsSold + 1, chakraFromSales: current.chakraFromSales + net, hourlyHistory }
      });
    });
    await appendJournal('sold', `Carte vendue : ${info.name} pour ${info.price} ◆ (net +${net} ◆)`, { characterId: info.characterId, price: info.price });
    return true;
  });
}

export const DEFAULT_CUMULATIVE_STATS: CumulativeStats = {
  chakraFromSales: 0,
  chakraFromRecycle: 0,
  cardsSold: 0,
  cardsRecycled: 0,
  boostersOpenedCount: 0,
  newCardsPulledCount: 0,
  mythicsPulledCount: 0,
  legendariesPulledCount: 0,
  startedAt: Date.now(),
  hourlyHistory: []
};

export async function recordCumulativeMetric(deltas: Partial<CumulativeStats> = {}): Promise<CumulativeStats | null> {
  return navigator.locks.request('kyara-manager-metrics', async () => {
    try {
      const { kmCumulativeStats, kmBuyHistory } = (await chrome.storage.local.get(['kmCumulativeStats', 'kmBuyHistory'])) as {
        kmCumulativeStats?: Partial<CumulativeStats>;
        kmBuyHistory?: unknown[];
      };
      const current = { ...DEFAULT_CUMULATIVE_STATS, ...(kmCumulativeStats || {}) };
      const deltaSales = deltas.chakraFromSales || 0;
      const deltaRecycle = deltas.chakraFromRecycle || 0;
      const hourlyHistory = updateHourlyHistory(current.hourlyHistory, deltaSales, deltaRecycle);
      const updated: CumulativeStats = {
        chakraFromSales: (current.chakraFromSales || 0) + deltaSales,
        chakraFromRecycle: (current.chakraFromRecycle || 0) + deltaRecycle,
        cardsSold: (current.cardsSold || 0) + (deltas.cardsSold || 0),
        cardsRecycled: (current.cardsRecycled || 0) + (deltas.cardsRecycled || 0),
        boostersOpenedCount: (current.boostersOpenedCount || 0) + (deltas.boostersOpenedCount || 0),
        newCardsPulledCount: (current.newCardsPulledCount || 0) + (deltas.newCardsPulledCount || 0),
        mythicsPulledCount: (current.mythicsPulledCount || 0) + (deltas.mythicsPulledCount || 0),
        legendariesPulledCount: (current.legendariesPulledCount || 0) + (deltas.legendariesPulledCount || 0),
        chakraSpent: totalSpent(kmCumulativeStats, kmBuyHistory) + (deltas.chakraSpent || 0),
        startedAt: current.startedAt || Date.now(),
        hourlyHistory
      };
      await chrome.storage.local.set({ kmCumulativeStats: updated });
      return updated;
    } catch (err) {
      console.warn('[KyaraPal] Failed to record cumulative metric:', err);
      return null;
    }
  });
}

export async function appendJournal(kind: string, text: string, details: unknown = null): Promise<void> {
  if (kind === 'error' || (kind === 'warn' && state.cycleProblem?.kind !== 'error')) state.cycleProblem = { kind, text };
  const d = details && typeof details === 'object' ? (details as Record<string, unknown>) : null;
  // Before the purchase joins kmBuyHistory, which the counter starts from.
  if (kind === 'buy' && !d?.dryRun && Number(d?.price) > 0) await recordCumulativeMetric({ chakraSpent: Number(d!.price) });
  await navigator.locks.request('kyara-manager-journal', async () => {
    try {
      const { kmJournal, kmBuyHistory } = (await chrome.storage.local.get(['kmJournal', 'kmBuyHistory'])) as {
        kmJournal?: unknown[];
        kmBuyHistory?: unknown[];
      };
      const now = Date.now();
      const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
      const entry = {
        id,
        ts: now,
        at: now,
        kind,
        type: kind,
        text,
        message: text,
        details
      };
      const past = (Array.isArray(kmJournal) ? kmJournal : []) as Array<Partial<typeof entry>>;
      // During an outage the same error comes back at every cycle: it must not push the rest out of the journal.
      const isRepeat = (kind === 'error' || kind === 'warn') && past[0]?.type === kind && past[0]?.message === text;
      const updated = [entry, ...(isRepeat ? past.slice(1) : past)].slice(0, JOURNAL_MAX);
      const patch: Record<string, unknown> = { kmJournal: updated };
      if (kind === 'buy' && !d?.dryRun) {
        const buyEntry = {
          id,
          ts: now,
          message: text,
          ...(d
            ? {
                characterId: d.characterId,
                name: d.name,
                rarity: d.rarity,
                price: d.price,
                mode: d.mode,
                targetResalePrice: d.targetResalePrice ?? null,
                flipProfit: d.flipProfit ?? null,
                refMedian: d.refMedian ?? null
              }
            : {})
        };
        patch.kmBuyHistory = [buyEntry, ...(Array.isArray(kmBuyHistory) ? kmBuyHistory : [])].slice(0, BUY_HISTORY_MAX);
      }
      await chrome.storage.local.set(patch);
    } catch (err) {
      console.warn('[KyaraPal] Journal write error:', err);
    }
  });
}

const PULL_RARITY_WEIGHT: Record<string, number> = { M: 6, L: 5, E: 4, R: 3, U: 2, C: 1 };

export interface RecordBestPullsMeta {
  pullId?: string;
  pullFingerprint?: string;
  packId?: string;
  isManual?: boolean;
}

/** Computes a deterministic signature of all cards in a booster pull for duplicate detection. */
export function computePullFingerprint(cards: PulledCard[]): string {
  if (!Array.isArray(cards) || cards.length === 0) return '';
  return cards
    .map((c) => `${Number(c?.id ?? c?.characterId) || 0}:${String(c?.rarity || 'C').toUpperCase()}:${c?.isNew ? 1 : 0}`)
    .sort()
    .join(',');
}

async function withPullsLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('kyara-manager-pulls', fn);
  }
  return fn();
}

export async function recordBestPulls(cards: PulledCard[], packName: string, meta?: RecordBestPullsMeta): Promise<void> {
  if (!Array.isArray(cards) || cards.length === 0) return;
  const runtimeCache = cacheModule.runtimeCache;
  const fingerprint = meta?.pullFingerprint || computePullFingerprint(cards);
  const pullId = typeof meta?.pullId === 'string' && meta.pullId ? meta.pullId : undefined;
  const seenOccByCid = new Map<number, number>();
  const eligible: Array<{ card: PulledCard; cid: number; rarity: string; occurrenceIndex: number }> = [];
  for (const card of cards) {
    const cid = Number(card?.id ?? card?.characterId);
    if (!Number.isFinite(cid) || cid <= 0) continue;
    const rarity = String(card?.rarity || 'C').toUpperCase();
    if (!['M', 'L', 'E', 'R'].includes(rarity) && !card?.isNew) continue;
    const occurrenceIndex = seenOccByCid.get(cid) ?? 0;
    seenOccByCid.set(cid, occurrenceIndex + 1);
    eligible.push({ card, cid, rarity, occurrenceIndex });
  }
  if (eligible.length === 0) return;

  const missingIds = Array.from(
    new Set(
      [...eligible]
        .sort((a, b) => (PULL_RARITY_WEIGHT[b.rarity] || 0) - (PULL_RARITY_WEIGHT[a.rarity] || 0))
        .filter(({ cid }) => {
          const p = runtimeCache?.collectionPrices?.get?.(cid);
          const m = Number(p?.median7d ?? p?.median30d ?? p?.lastPrice);
          return !Number.isFinite(m) || m <= 0;
        })
        .map(({ cid }) => cid)
    )
  );

  let hydrateFn: typeof cacheModule.hydrateCharacterPrices | undefined;
  // Read guarded: test mocks of the cache module may not define this export.
  try { hydrateFn = cacheModule.hydrateCharacterPrices; } catch {}
  if (missingIds.length > 0 && typeof hydrateFn === 'function') {
    await hydrateFn(missingIds, { fallbackDetailIds: missingIds, detailLimit: 10 }).catch(() => {});
  }

  await withPullsLock(async () => {
    try {
      const { kmBestPulls } = (await chrome.storage.local.get('kmBestPulls')) as { kmBestPulls?: StoredPull[] };
      const existing = Array.isArray(kmBestPulls) ? kmBestPulls.map((e) => ({ ...e })) : [];
      const now = Date.now();
      let upgradedExisting = false;

      const newEntries: StoredPull[] = [];
      for (const { card: c, cid, rarity: r, occurrenceIndex } of eligible) {
        const dup = existing.find((e) => {
          const eCid = Number(e?.characterId);
          const eOcc = Number(e?.occurrenceIndex ?? 0);
          const ePulledAt = Number(e?.pulledAt || 0);
          const within60s = Math.abs(now - ePulledAt) < 60_000;
          const within120s = Math.abs(now - ePulledAt) < 120_000;
          const within8s = Math.abs(now - ePulledAt) < 8_000;

          if (pullId && e?.pullId === pullId && eCid === cid && eOcc === occurrenceIndex) return true;
          if (fingerprint && e?.pullFingerprint === fingerprint && eCid === cid && eOcc === occurrenceIndex && within60s) {
            return true;
          }
          if (Boolean(c?.isNew) && Boolean(e?.isNew) && eCid === cid && within120s) return true;

          const hasDistinctIdentity = Boolean(
            pullId &&
              e?.pullId &&
              pullId !== e.pullId &&
              fingerprint &&
              e?.pullFingerprint &&
              fingerprint !== e.pullFingerprint
          );
          if (!hasDistinctIdentity && eCid === cid && e?.rarity === r && eOcc === occurrenceIndex && within8s) {
            return true;
          }
          return false;
        });

        if (dup) {
          if (packName && packName !== 'Booster Live' && dup.packName === 'Booster Live') {
            const samePullOrFp =
              (pullId && dup.pullId === pullId) ||
              (fingerprint && dup.pullFingerprint === fingerprint && Math.abs(now - Number(dup.pulledAt || 0)) < 60_000);
            if (samePullOrFp) {
              dup.packName = packName;
              upgradedExisting = true;
            }
          }
          continue;
        }

        const catalogCard = runtimeCache?.catalogById?.get?.(cid) || { name: '', series: '', image: '' };
        const priceInfo = runtimeCache?.collectionPrices?.get?.(cid);
        const rawReal =
          priceInfo?.median7d ??
          priceInfo?.median30d ??
          priceInfo?.lastPrice ??
          c?.medianPrice ??
          c?.price;
        const parsedReal = Number(rawReal);
        const hasRealPrice = Number.isFinite(parsedReal) && parsedReal > 0;
        const medianPrice = hasRealPrice
          ? parsedReal
          : (RARITY_PRICE_FLOORS[r as keyof typeof RARITY_PRICE_FLOORS] || 5);

        newEntries.push({
          characterId: cid,
          name: c.name || catalogCard.name || `Carte #${cid}`,
          rarity: r as Rarity,
          series: c.series || catalogCard.series || 'Autre',
          packName: packName || 'Booster',
          pulledAt: now,
          isNew: Boolean(c.isNew),
          occurrenceIndex,
          ...(pullId ? { pullId } : {}),
          ...(fingerprint ? { pullFingerprint: fingerprint } : {}),
          ...(meta?.isManual ? { isManual: true } : {}),
          image: c.image || c.imageUrl || catalogCard.image || undefined,
          medianPrice,
          ...(hasRealPrice ? {} : { isFloorFallback: true })
        });
      }

      if (newEntries.length === 0 && !upgradedExisting) return;

      const combined = [...newEntries, ...existing];
      combined.sort((a, b) => {
        const wA = PULL_RARITY_WEIGHT[a.rarity] || 0;
        const wB = PULL_RARITY_WEIGHT[b.rarity] || 0;
        if (wB !== wA) return wB - wA;
        return b.pulledAt - a.pulledAt;
      });

      const trimmed = combined.slice(0, 60);
      await chrome.storage.local.set({ kmBestPulls: trimmed });
    } catch {}
  });
}

/** Refreshes cached market prices on stored pulls atomically under the pulls lock. */
export async function rehydrateStoredBestPulls(prices: Map<number, PriceInfo>): Promise<StoredPull[]> {
  return withPullsLock(async () => {
    try {
      const { kmBestPulls } = (await chrome.storage.local.get('kmBestPulls')) as { kmBestPulls?: StoredPull[] };
      const bestPulls = Array.isArray(kmBestPulls) ? kmBestPulls : [];
      if (bestPulls.length === 0) return [];

      let changed = false;
      const list = bestPulls.map((pull) => {
        const cid = Number(pull?.characterId);
        const p = cid > 0 ? prices.get(cid) : null;
        const realMedian = Number(p?.median7d ?? p?.median30d ?? p?.lastPrice);
        if (Number.isFinite(realMedian) && realMedian > 0 && (pull?.medianPrice !== realMedian || pull?.isFloorFallback)) {
          changed = true;
          const next = { ...pull, medianPrice: realMedian };
          delete next.isFloorFallback;
          return next;
        }
        return pull;
      });

      if (changed) {
        await chrome.storage.local.set({ kmBestPulls: list });
      }
      return list;
    } catch {
      return [];
    }
  });
}
