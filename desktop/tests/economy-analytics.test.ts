import { describe, expect, it } from 'vitest';
import { buildEconomyReport } from '../src/renderer/economy-analytics';
import type { AccountSnapshot } from '../src/shared/types';

function makeAcc(id: string, name: string, hourTs: number): AccountSnapshot {
  return {
    account: { id, name, mode: 'silent', createdAt: 1 },
    settings: { masterEnabled: true },
    dashboard: {
      authenticated: true,
      me: { id, pseudo: name, chakra: 500 },
      collectionStats: { completionPct: 40 },
      renaissance: { overallPct: 55 }
    },
    bestPulls: [
      { characterId: 101, name: 'Gojo', rarity: 'M', medianPrice: 2000, pulledAt: hourTs },
      { characterId: 102, name: 'Yuji', rarity: 'L', medianPrice: 250, pulledAt: hourTs }
    ],
    journal: [],
    cumulativeStats: {
      chakraFromSales: 1000,
      chakraFromRecycle: 200,
      cardsSold: 10,
      cardsRecycled: 25,
      boostersOpenedCount: 80,
      mythicsPulledCount: 1,
      legendariesPulledCount: 4,
      hourlyHistory: [{ hourTs, salesChakra: 180, recycleChakra: 45, totalChakra: 225 }]
    },
    pinnedCards: [],
    wishlist: [],
    url: 'https://kyara.games/',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: false
  };
}

describe('buildEconomyReport', () => {
  it('merges cumulative Chakra, 24h hourly buckets, and Hall of Fame across accounts', () => {
    const now = Date.UTC(2026, 10, 30, 10, 15, 0);
    const hourTs = Math.floor((now - 2 * 3_600_000) / 3_600_000) * 3_600_000;
    const report = buildEconomyReport([{ ...makeAcc('a1', 'Main', hourTs), spent: { total: 900, last24h: 500 } }, makeAcc('a2', 'Smurf', hourTs)], now);

    expect([report.totalSpent, report.last24hSpent]).toEqual([900, 500]);

    expect(report.totalGenerated).toBe(2400);
    expect(report.totalSalesChakra).toBe(2000);
    expect(report.totalRecycleChakra).toBe(400);
    expect(report.totalMythics).toBe(2);
    expect(report.totalLegendaries).toBe(8);
    expect(report.hourlyBuckets).toHaveLength(24);
    expect(report.last24hTotal).toBe(450);
    expect(report.maxHourlyTotal).toBe(450);
    expect(report.perAccount).toHaveLength(2);
    expect(report.hallOfFame[0].name).toBe('Gojo');
  });
});
