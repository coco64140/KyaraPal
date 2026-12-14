import type { AccountSnapshot } from '../shared/types';
import { extractAccountMetrics } from './dashboard-metrics';
import type { InspectableCard } from './CardSheet';

export interface MergedHourlyBucket {
  hourTs: number;
  label: string;
  salesChakra: number;
  recycleChakra: number;
  totalChakra: number;
}

export interface EconomyAccountRow {
  accountId: string;
  accountName: string;
  pseudo: string | null;
  chakra: number;
  totalGenerated: number;
  spent: number;
  salesChakra: number;
  recycleChakra: number;
  cardsSold: number;
  cardsRecycled: number;
  boostersOpened: number;
  completionPct: number;
  renaissancePct: number;
}

export interface EconomyHallItem extends InspectableCard {
  key: string;
}

export interface EconomyReport {
  totalGenerated: number;
  totalSalesChakra: number;
  totalRecycleChakra: number;
  totalCardsSold: number;
  totalCardsRecycled: number;
  totalBoostersOpened: number;
  totalMythics: number;
  totalLegendaries: number;
  last24hTotal: number;
  totalSpent: number;
  last24hSpent: number;
  chakraPerHour: number;
  avgAlbumPct: number;
  bestRenaissancePct: number;
  hourlyBuckets: MergedHourlyBucket[];
  maxHourlyTotal: number;
  perAccount: EconomyAccountRow[];
  hallOfFame: EconomyHallItem[];
}

function formatHourLabel(hourTs: number): string {
  return `${String(new Date(hourTs).getHours()).padStart(2, '0')}h`;
}

/** Pure analytics aggregator combining cumulative Chakra, 24h hourly buckets, and Hall of Fame drops. */
export function buildEconomyReport(accounts: AccountSnapshot[], now = Date.now()): EconomyReport {
  const currentHourTs = Math.floor(now / 3_600_000) * 3_600_000;
  const startHourTs = currentHourTs - 23 * 3_600_000;
  const bucketMap = new Map<number, MergedHourlyBucket>();
  for (let i = 0; i < 24; i += 1) {
    const h = startHourTs + i * 3_600_000;
    bucketMap.set(h, { hourTs: h, label: formatHourLabel(h), salesChakra: 0, recycleChakra: 0, totalChakra: 0 });
  }

  let totalSalesChakra = 0;
  let totalSpent = 0;
  let last24hSpent = 0;
  let totalRecycleChakra = 0;
  let totalCardsSold = 0;
  let totalCardsRecycled = 0;
  let totalBoostersOpened = 0;
  let totalMythics = 0;
  let totalLegendaries = 0;
  let albumSum = 0;
  let syncedCount = 0;
  let bestRenaissancePct = 0;
  const perAccount: EconomyAccountRow[] = [];
  const hallRaw: Array<EconomyHallItem & { sortPrice: number; sortRarity: number }> = [];

  for (const snap of accounts) {
    const m = extractAccountMetrics(snap, now);
    const stats = snap.cumulativeStats || snap.dashboard?.cumulativeStats || {};
    const salesChakra = Number(stats.chakraFromSales || 0);
    const recycleChakra = Number(stats.chakraFromRecycle || 0);
    const generated = salesChakra + recycleChakra || m.chakraGenerated;
    const cardsSold = Number(stats.cardsSold ?? m.cardsSold);
    const cardsRecycled = Number(stats.cardsRecycled ?? m.cardsRecycled);
    const boostersOpened = Number(stats.boostersOpenedCount ?? m.boostersOpened);

    totalSalesChakra += salesChakra;
    totalSpent += snap.spent?.total ?? 0;
    last24hSpent += snap.spent?.last24h ?? 0;
    totalRecycleChakra += recycleChakra;
    totalCardsSold += cardsSold;
    totalCardsRecycled += cardsRecycled;
    totalBoostersOpened += boostersOpened;
    totalMythics += Number(stats.mythicsPulledCount || 0);
    totalLegendaries += Number(stats.legendariesPulledCount || 0);

    if (m.synced) {
      syncedCount += 1;
      albumSum += m.completionPct;
      if (m.renaissancePct > bestRenaissancePct) bestRenaissancePct = m.renaissancePct;
    }

    const history = Array.isArray(stats.hourlyHistory) ? stats.hourlyHistory : [];
    for (const b of history) {
      const hTs = Math.floor(Number(b?.hourTs || 0) / 3_600_000) * 3_600_000;
      const target = bucketMap.get(hTs);
      if (!target) continue;
      // Below zero when an hour only had listing fees.
      const sC = Number(b?.salesChakra || 0);
      const rC = Math.max(0, Number(b?.recycleChakra || 0));
      target.salesChakra += sC;
      target.recycleChakra += rC;
      target.totalChakra += sC + rC;
    }

    perAccount.push({
      accountId: snap.account.id,
      accountName: snap.account.name,
      pseudo: m.pseudo,
      chakra: m.chakra,
      totalGenerated: generated,
      spent: snap.spent?.total ?? 0,
      salesChakra,
      recycleChakra,
      cardsSold,
      cardsRecycled,
      boostersOpened,
      completionPct: m.completionPct,
      renaissancePct: m.renaissancePct
    });

    const pulls = snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || [];
    for (const p of pulls) {
      if (p?.rarity !== 'M' && p?.rarity !== 'L') continue;
      const price = typeof p.medianPrice === 'number' ? p.medianPrice : 0;
      hallRaw.push({
        key: `${snap.account.id}-${p.characterId}-${p.pulledAt}`,
        characterId: Number(p.characterId),
        name: String(p.name || 'Carte rare'),
        rarity: p.rarity,
        image: p.image || null,
        medianPrice: price || null,
        packName: p.packName || null,
        accountName: snap.account.name,
        sortPrice: price,
        sortRarity: p.rarity === 'M' ? 2 : 1
      });
    }
  }

  const hourlyBuckets = Array.from(bucketMap.values());
  const last24hTotal = hourlyBuckets.reduce((acc, b) => acc + b.totalChakra, 0);
  const activeHours = hourlyBuckets.filter((b) => b.totalChakra > 0).length;
  const chakraPerHour = activeHours > 0 ? Math.round(last24hTotal / activeHours) : 0;
  const maxHourlyTotal = hourlyBuckets.reduce((max, b) => Math.max(max, b.totalChakra), 0);
  const totalGenerated = totalSalesChakra + totalRecycleChakra;

  const hallOfFame = hallRaw
    .sort((a, b) => b.sortPrice - a.sortPrice || b.sortRarity - a.sortRarity)
    .slice(0, 6)
    .map(({ sortPrice: _sp, sortRarity: _sr, ...item }) => item);

  return {
    totalGenerated,
    totalSalesChakra,
    totalRecycleChakra,
    totalCardsSold,
    totalCardsRecycled,
    totalBoostersOpened,
    totalMythics,
    totalLegendaries,
    last24hTotal,
    totalSpent,
    last24hSpent,
    chakraPerHour,
    avgAlbumPct: syncedCount > 0 ? Math.round((albumSum / syncedCount) * 10) / 10 : 0,
    bestRenaissancePct: Math.round(bestRenaissancePct * 10) / 10,
    hourlyBuckets,
    maxHourlyTotal,
    perAccount,
    hallOfFame
  };
}
