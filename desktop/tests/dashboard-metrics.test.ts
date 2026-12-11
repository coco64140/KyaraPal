import { describe, expect, it } from 'vitest';
import { aggregateMetrics, extractAccountMetrics } from '../src/renderer/dashboard-metrics';
import type { AccountSnapshot } from '../src/shared/types';

function makeSnapshot(overrides: Partial<AccountSnapshot> = {}): AccountSnapshot {
  return {
    account: { id: 'acc-1', name: 'Compte 1', mode: 'silent', createdAt: 1 },
    settings: { masterEnabled: true, autoSellMaxListings: 10 },
    dashboard: null,
    bestPulls: [],
    journal: [],
    cumulativeStats: null,
    pinnedCards: [],
    wishlist: [],
    url: 'https://kyara.games/',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: false,
    ...overrides
  };
}

describe('dashboard-metrics', () => {
  it('extracts real snapshot booster, Mythic pity, market, album and arcade fields', () => {
    const now = Date.UTC(2026, 10, 29, 17, 0, 0);
    const snap = makeSnapshot({
      cumulativeStats: {
        chakraFromSales: 410,
        chakraFromRecycle: 90,
        cardsSold: 7,
        cardsRecycled: 18,
        boostersOpenedCount: 25
      },
      dashboard: {
        authenticated: true,
        updatedAt: now - 5_000,
        me: {
          id: 42,
          pseudo: 'HIBO-2',
          chakra: 1450,
          chakraHeld: 320,
          freePacks: 7,
          freePacksMax: 10,
          bonusPacks: 2,
          nextFreeAt: new Date(now + 24 * 60_000).toISOString(),
          goldenIn: 3,
          pity: 242,
          boostersOpened: 25
        },
        activeListings: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }],
        deals: [{ listingId: 'd1' }, { listingId: 'd2' }],
        claimableMissions: 2,
        collectionStats: {
          uniqueOwned: 1200,
          catalogSize: 6000,
          completionPct: 20,
          sellableDuplicatesCount: 14,
          sellableNetTotal: 380,
          recyclableDuplicatesCount: 30,
          recyclableChakraTotal: 60
        },
        renaissance: { overallPct: 64 },
        arcade: { balance: 217, today: 40, dayCap: 60, week: 180, weekCap: 300 }
      }
    });

    const m = extractAccountMetrics(snap, now);
    expect(m.synced).toBe(true);
    expect(m.pseudo).toBe('HIBO-2');
    expect(m.freePacks).toBe(7);
    expect(m.freePacksMax).toBe(10);
    expect(m.bonusPacks).toBe(2);
    expect(m.goldenIn).toBe(3);
    expect(m.isGoldenReady).toBe(false);
    expect(m.nextFreeLabel).toBe('24 min');
    expect(m.pity).toBe(242);
    expect(m.pityRemaining).toBe(8);
    expect(m.pityPct).toBe(97);
    expect(m.isPityNear).toBe(true);
    expect(m.pityHeat).toBe('hot');
    expect(m.nextFreeAt).toBe(now + 24 * 60_000);
    expect(m.listingsUsed).toBe(3);
    expect(m.listingsMax).toBe(10);
    expect(m.sellableCount).toBe(14);
    expect(m.sellableNetTotal).toBe(380);
    expect(m.dealsCount).toBe(2);
    expect(m.completionPct).toBe(20);
    expect(m.renaissancePct).toBe(64);
    expect(m.chakraGenerated).toBe(500);
    expect(m.ticketsBalance).toBe(217);
    expect(m.claimableMissions).toBe(2);
  });

  it('aggregates totals across multiple accounts and tracks the account closest to 250 Mythic pity', () => {
    const a1 = makeSnapshot({
      account: { id: 'acc-1', name: 'Principal', mode: 'silent', createdAt: 1 },
      dashboard: {
        authenticated: true,
        me: { id: 1, pseudo: 'P1', chakra: 1000, freePacks: 4, freePacksMax: 10, bonusPacks: 1, goldenIn: 1, pity: 110 },
        arcade: { balance: 50, today: 15, dayCap: 60 },
        activeListings: [{ id: '1' }],
        deals: []
      }
    });
    const a2 = makeSnapshot({
      account: { id: 'acc-2', name: 'Smurf', mode: 'silent', createdAt: 2 },
      dashboard: {
        authenticated: true,
        me: { id: 2, pseudo: 'P2', chakra: 600, freePacks: 9, freePacksMax: 10, bonusPacks: 0, goldenIn: 5, pity: 244 },
        arcade: { balance: 120, today: 60, dayCap: 60 },
        activeListings: [{ id: '2' }, { id: '3' }],
        deals: [{ listingId: 'd' }],
        claimableMissions: 1
      }
    });
    const a3 = makeSnapshot({
      account: { id: 'acc-3', name: 'À connecter', mode: 'silent', createdAt: 3 },
      dashboard: { authenticated: false }
    });

    const agg = aggregateMetrics([a1, a2, a3]);
    expect(agg.syncedCount).toBe(2);
    expect(agg.totalChakra).toBe(1600);
    expect(agg.totalFreePacks).toBe(13);
    expect(agg.totalFreeMax).toBe(20);
    expect(agg.totalBonusPacks).toBe(1);
    expect(agg.goldenReadyAccounts).toBe(1);
    expect(agg.maxPity).toBe(244);
    expect(agg.maxPityRemaining).toBe(6);
    expect(agg.closestPityAccountName).toBe('Smurf');
    expect(agg.pityNearAccounts).toBe(1);
    expect(agg.totalListingsUsed).toBe(3);
    expect(agg.totalDealsCount).toBe(1);
    expect(agg.totalTickets).toBe(170);
    expect(agg.totalClaimableMissions).toBe(1);
  });

  it('classifies pityHeat stages across calm, warm, and hot thresholds', () => {
    const calm = extractAccountMetrics(makeSnapshot({ dashboard: { authenticated: true, me: { pity: 150 } } }));
    const warm = extractAccountMetrics(makeSnapshot({ dashboard: { authenticated: true, me: { pity: 215 } } }));
    const hot = extractAccountMetrics(makeSnapshot({ dashboard: { authenticated: true, me: { pity: 245 } } }));

    expect(calm.pityHeat).toBe('calm');
    expect(warm.pityHeat).toBe('warm');
    expect(hot.pityHeat).toBe('hot');
  });
});
