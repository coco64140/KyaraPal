import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome } from './chrome';
import { evaluateBoosterPack } from '../src/lib/analytics/boosters';
import type { CatalogItem } from '../src/content/types';
const mocks = vi.hoisted(() => ({ api: vi.fn(), metric: vi.fn(), pulls: vi.fn(), notify: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/journal', () => ({ appendJournal: vi.fn(), recordCumulativeMetric: mocks.metric, recordBestPulls: mocks.pulls }));
vi.mock('../src/content/hud', () => ({ setHudStatusText: vi.fn() }));
vi.mock('../src/content/snapshot', () => ({ refreshDashboardSnapshot: vi.fn() }));
vi.mock('../src/content/utils', () => ({ sleep: vi.fn(), newRequestId: () => 'test', notifyDesktop: mocks.notify }));

describe('free booster safeguards', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mockChrome(); });
  it('does not navigate or open even the daily pack in simulation', async () => {
    const { state } = await import('../src/content/state'); state.currentSettings.dryRun = true;
    const { executeAutoOpenBoosters, fallbackApiOpenBooster } = await import('../src/content/automation/live-opening');
    await executeAutoOpenBoosters({ boosters: { all: [{ packId: 'daily', canOpenNow: true }], recommendedNew: null } });
    await fallbackApiOpenBooster('daily', 'Daily', 1);
    expect(mocks.api).not.toHaveBeenCalled();
    expect(mocks.metric).not.toHaveBeenCalled();
  });
  it('preserves the configured free-pack reserve', async () => {
    const { state } = await import('../src/content/state'); state.currentSettings.autoBoosterReserveFree = 3;
    const { executeAutoOpenBoosters } = await import('../src/content/automation/live-opening');
    const result = await executeAutoOpenBoosters({ me: { freePacks: 3 }, boosters: { all: [], recommendedNew: { packId: 'a', canOpenNow: true, openableFreeCount: 3, usesFreePacks: true } } });
    expect(result.openedCount).toBe(0);
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('notifies pulls from the configured minimum rarity only', async () => {
    const { state } = await import('../src/content/state');
    const { fallbackApiOpenBooster } = await import('../src/content/automation/live-opening');
    mocks.api.mockResolvedValue({ results: [{ cards: [{ id: 1, name: 'Alpha', rarity: 'E' }, { id: 2, name: 'Beta', rarity: 'R' }] }] });
    await fallbackApiOpenBooster('a', 'A', 2);
    expect(mocks.notify).not.toHaveBeenCalled();
    state.currentSettings.notifyMinRarity = 'E';
    await fallbackApiOpenBooster('a', 'A', 2);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(mocks.notify.mock.calls[0][1]).toContain('Alpha [E]');
    expect(mocks.notify.mock.calls[0][1]).not.toContain('Beta');
  });
  it('records each batch result once and always sets maxChakra to zero', async () => {
    mocks.api.mockResolvedValue({ results: [{ cards: [{ id: 1, rarity: 'L', isNew: true }] }, { cards: [{ id: 2, rarity: 'C' }] }] });
    const { fallbackApiOpenBooster } = await import('../src/content/automation/live-opening');
    expect(await fallbackApiOpenBooster('a', 'A', 2)).toMatchObject({ openedCount: 2, newCardsCount: 1 });
    expect(mocks.api).toHaveBeenCalledWith('/packs/a/open-many', expect.objectContaining({ body: { count: 2, maxChakra: 0 } }));
    expect(mocks.pulls).toHaveBeenCalledTimes(1);
    expect(mocks.metric).toHaveBeenCalledTimes(1);
  });

  it('opens daily and free packs via direct maxChakra=0 API when Android WebView is hidden (not on Kyara Live)', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const liveOpeningDuringApi: boolean[] = [];
    const { state } = await import('../src/content/state');
    g.__kmAndroidShimReady = true;
    g.__kmMobileLiveVisible = false;
    try {
      mocks.api.mockImplementation(async (path: string) => {
        liveOpeningDuringApi.push(state.isLiveOpening);
        if (path === '/packs/daily/open') {
          return { cards: [{ id: 10, rarity: 'R', isNew: true }] };
        }
        return {
          results: Array.from({ length: 5 }, (_, idx) => ({
            cards: [{ id: 100 + idx, rarity: 'C', isNew: idx === 0 }]
          }))
        };
      });

      const { executeAutoOpenBoosters, pilotLiveBoosterOpening, isBackgroundBoosterContext } = await import('../src/content/automation/live-opening');
      expect(isBackgroundBoosterContext()).toBe(true);

      const snapshotMod = await import('../src/content/snapshot');
      vi.mocked(snapshotMod.refreshDashboardSnapshot).mockResolvedValue(<never>{
        me: { freePacks: 5, freePacksMax: 10, pity: 20 },
        boosters: {
          all: [{ packId: 'alpha', name: 'Alpha', canOpenNow: true, usesFreePacks: true, openableFreeCount: 5 }],
          recommendedNew: { packId: 'alpha', name: 'Alpha', canOpenNow: true, usesFreePacks: true, openableFreeCount: 5 }
        }
      });

      const autoRes = await executeAutoOpenBoosters({
        me: { freePacks: 5, freePacksMax: 10, pity: 20 },
        boosters: {
          all: [
            { packId: 'daily', name: 'Pack du Jour', canOpenNow: true },
            { packId: 'alpha', name: 'Alpha', canOpenNow: true, usesFreePacks: true, openableFreeCount: 5 }
          ],
          recommendedNew: { packId: 'alpha', name: 'Alpha', canOpenNow: true, usesFreePacks: true, openableFreeCount: 5 }
        }
      });

      expect(autoRes.openedCount).toBe(6);
      expect(autoRes.newCardsCount).toBe(2);
      expect(mocks.api).toHaveBeenCalledWith('/packs/daily/open', expect.objectContaining({ method: 'POST', body: { maxChakra: 0 } }));
      expect(mocks.api).toHaveBeenCalledWith('/packs/alpha/open-many', expect.objectContaining({ method: 'POST', body: { count: 5, maxChakra: 0 } }));
      expect(liveOpeningDuringApi).toEqual([true, true]);
      expect(state.isLiveOpening).toBe(false);

      const cockpitRes = await pilotLiveBoosterOpening('alpha', 'Alpha', 3);
      expect(cockpitRes.openedCount).toBe(5);
      expect(state.isLiveOpening).toBe(false);
    } finally {
      delete g.__kmAndroidShimReady;
      delete g.__kmMobileLiveVisible;
    }
  });
});

describe('evaluateBoosterPack rateUp probability', () => {
  it('returns pNewGivenRarity = 1 (not featuredShare) when 100% of a rarity is featured and unowned', () => {
    const catalog = new Map<number, CatalogItem>(<Array<[number, CatalogItem]>>[
      [1, { id: 1, name: 'M1', rarity: 'M' }],
      [2, { id: 2, name: 'M2', rarity: 'M' }]
    ]);
    const pack = {
      id: 'rateup-all',
      name: 'All Featured M',
      rates: { slots: [{ pct: { M: 100 } }] },
      rateUp: { characterIds: [1, 2], rarities: ['M'], share: 0.5 }
    };

    const res = evaluateBoosterPack(pack, [1, 2], catalog, new Set<number>());
    expect(res.expectedNewCards).toBe(1);
    expect(res.probAtLeastOneNewPct).toBe(100);
  });

  it('ignores featuredIds outside poolIds when computing featured probabilities', () => {
    const catalog = new Map<number, CatalogItem>(<Array<[number, CatalogItem]>>[
      [1, { id: 1, name: 'L1', rarity: 'L' }],
      [2, { id: 2, name: 'L2', rarity: 'L' }],
      [99, { id: 99, name: 'OutOfPool', rarity: 'L' }]
    ]);
    const pack = {
      id: 'rateup-out-of-pool',
      name: 'Out of Pool Featured',
      rates: { slots: [{ pct: { L: 100 } }] },
      rateUp: { characterIds: [1, 99], rarities: ['L'], share: 0.5 }
    };

    // Card 1 (in-pool featured) is owned, card 2 (in-pool non-featured) is missing,
    // card 99 is NOT in poolIds so it must be ignored (pFeatNew = 0, pNonFeatNew = 1 -> pNew = 0.5).
    const res = evaluateBoosterPack(pack, [1, 2], catalog, new Set<number>([1]));
    expect(res.expectedNewCards).toBe(0.5);
    expect(res.probAtLeastOneNewPct).toBe(50);
  });

  it('recognizes Kyara daily pack (usesFreePacks=false, chakraPrice=0) using packState.limits.daily.left', () => {
    const dailyPack = {
      id: 'daily',
      name: 'Pack du jour',
      price: 0,
      chakraPrice: 0,
      usesFreePacks: false,
      grantOnly: false,
      limit: { perDay: 1 },
      rates: { slots: [{ pct: { C: 100 } }] }
    };
    const me = { freePacks: 0, bonusPacks: 0, grants: {} };

    const openable = evaluateBoosterPack(
      dailyPack,
      [1],
      new Map([[1, { id: 1, rarity: 'C' }]]),
      new Set<number>(),
      {},
      {},
      me,
      { day: '2026-12-08', limits: { daily: { used: 0, perDay: 1, left: 1 } } }
    );
    expect(openable.chakraPrice).toBe(0);
    expect(openable.openableFreeCount).toBe(1);
    expect(openable.autoOpenableFreeCount).toBe(1);
    expect(openable.canOpenNow).toBe(true);

    const used = evaluateBoosterPack(
      dailyPack,
      [1],
      new Map([[1, { id: 1, rarity: 'C' }]]),
      new Set<number>(),
      {},
      {},
      me,
      { day: '2026-12-08', limits: { daily: { used: 1, perDay: 1, left: 0 } } }
    );
    expect(used.openableFreeCount).toBe(0);
    expect(used.canOpenNow).toBe(false);
  });
});
