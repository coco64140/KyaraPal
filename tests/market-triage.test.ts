import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome } from './chrome';
import { DEFAULT_SETTINGS } from '../src/types/settings';
import { evaluateDuplicate } from '../src/lib/analytics/duplicates';
import { computeRecyclableCopies, computeSpareCopies } from '../src/lib/analytics/fees';
import { buildCardLedger } from '../src/content/safety';
import { resolveSellProfile } from '../src/lib/analytics/sell-profile';
import { state } from '../src/content/state';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  journal: vi.fn(),
  metric: vi.fn()
}));

vi.mock('../src/content/api', () => ({
  kyaraApi: mocks.api
}));

vi.mock('../src/content/journal', () => ({
  appendJournal: mocks.journal,
  recordCumulativeMetric: mocks.metric
}));

describe('v2.0.0 market triage & auto-recycle engine', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockChrome();
    state.currentSettings = { ...DEFAULT_SETTINGS };
  });

  describe('evaluateDuplicate unpriced bulk cards (C, U, R)', () => {
    const emptyMarketStats = {
      median7d: null,
      median30d: null,
      lowestFixed: null,
      sales7d: 0
    };

    it('marks unpriced C/U/R duplicates as RECYCLER with canAutoRecycle: true', () => {
      const resC = evaluateDuplicate(
        { id: 101, name: 'Gobelin Inconnu', rarity: 'C' },
        { characterId: 101, qty: 3, locked: 0 },
        emptyMarketStats
      );
      expect(resC.verdict).toBe('RECYCLER');
      expect(resC.canAutoRecycle).toBe(true);
      expect(resC.canAutoSell).toBe(false);
      expect(resC.verdictReason).toContain('Aucune demande marché');

      const resU = evaluateDuplicate(
        { id: 102, name: 'Loup Inconnu', rarity: 'U' },
        { characterId: 102, qty: 2, locked: 0 },
        emptyMarketStats
      );
      expect(resU.verdict).toBe('RECYCLER');
      expect(resU.canAutoRecycle).toBe(true);
      expect(resU.canAutoSell).toBe(false);

      const resR = evaluateDuplicate(
        { id: 103, name: 'Golem Inconnu', rarity: 'R' },
        { characterId: 103, qty: 2, locked: 0 },
        emptyMarketStats
      );
      expect(resR.verdict).toBe('RECYCLER');
      expect(resR.canAutoRecycle).toBe(true);
      expect(resR.canAutoSell).toBe(false);
    });

    it('keeps high-tier unpriced cards (E, L, M) as CONSERVER', () => {
      const resE = evaluateDuplicate(
        { id: 104, name: 'Dragon Épique', rarity: 'E' },
        { characterId: 104, qty: 2, locked: 0 },
        emptyMarketStats
      );
      expect(resE.verdict).toBe('CONSERVER');
      expect(resE.canAutoRecycle).toBe(false);

      const resL = evaluateDuplicate(
        { id: 105, name: 'Seigneur Légendaire', rarity: 'L' },
        { characterId: 105, qty: 2, locked: 0 },
        emptyMarketStats
      );
      expect(resL.verdict).toBe('CONSERVER');
      expect(resL.canAutoRecycle).toBe(false);
    });

    it('keeps unpriced cards as CONSERVER if their rarity is excluded from autoRecycleRarities', () => {
      const resR = evaluateDuplicate(
        { id: 103, name: 'Golem Inconnu', rarity: 'R' },
        { characterId: 103, qty: 2, locked: 0 },
        emptyMarketStats,
        undefined,
        { ...DEFAULT_SETTINGS, autoRecycleRarities: ['C', 'U'] }
      );
      expect(resR.verdict).toBe('CONSERVER');
      expect(resR.canAutoRecycle).toBe(false);
    });
  });

  describe('v2.0.1 Rare cards market net vs commission-free recycling fix', () => {
    it('advises RECYCLER for a Rare card at market price 3 ◆ (net 1 ◆ <= 3 ◆) even with legacy [C, U] settings', () => {
      const res = evaluateDuplicate(
        { id: 601, name: 'Rare à 3 chakra', rarity: 'R' },
        { characterId: 601, qty: 3, locked: 0 },
        { median7d: 3, lowestFixed: 3, sales7d: 5 },
        undefined,
        { ...DEFAULT_SETTINGS, autoRecycleRarities: ['C', 'U'] }
      );
      expect(res.verdict).toBe('RECYCLER');
      expect(res.canAutoRecycle).toBe(true);
      expect(res.canAutoSell).toBe(false);
      expect(res.verdictReason).toContain('net après commission) ≤ recyclage sans frais');
    });

    it('advises RECYCLER for a Rare card at market price 4 ◆ (net 2 ◆ <= 3 ◆ recycle)', () => {
      const res = evaluateDuplicate(
        { id: 602, name: 'Rare à 4 chakra', rarity: 'R' },
        { characterId: 602, qty: 2, locked: 0 },
        { median7d: 4, lowestFixed: 4, sales7d: 10 }
      );
      expect(res.verdict).toBe('RECYCLER');
      expect(res.canAutoRecycle).toBe(true);
      expect(res.canAutoSell).toBe(false);
      expect(res.verdictReason).toContain('net après commission) ≤ recyclage sans frais');
    });

    it('advises RECYCLER for a Rare card at market price 5 ◆ (net 3 ◆ <= 3 ◆ recycle)', () => {
      const res = evaluateDuplicate(
        { id: 603, name: 'Rare à 5 chakra', rarity: 'R' },
        { characterId: 603, qty: 2, locked: 0 },
        { median7d: 5, lowestFixed: 5, sales7d: 8 }
      );
      expect(res.verdict).toBe('RECYCLER');
      expect(res.canAutoRecycle).toBe(true);
      expect(res.canAutoSell).toBe(false);
    });

    it('advises VENDRE for a Rare card when market net strictly exceeds recycle value (price 12 ◆ -> net 10 ◆ > 3 ◆)', () => {
      const res = evaluateDuplicate(
        { id: 604, name: 'Rare rentable', rarity: 'R' },
        { characterId: 604, qty: 2, locked: 0 },
        { median7d: 12, lowestFixed: 12, sales7d: 10 }
      );
      expect(res.verdict).toBe('VENDRE');
      expect(res.canAutoSell).toBe(true);
      expect(res.canAutoRecycle).toBe(false);
    });
  });

  describe('computeRecyclableCopies and buildCardLedger resale isolation', () => {
    it('allows recycling copies on resale cooldown or listable: 0 while blocking market listing', () => {
      const cooldownEntry = {
        characterId: 201,
        qty: 4,
        locked: 0,
        resaleLocked: true
      };

      expect(computeSpareCopies(cooldownEntry, 0)).toBe(0);
      expect(computeRecyclableCopies(cooldownEntry, 0)).toBe(3);

      const listableZeroEntry = {
        characterId: 202,
        qty: 3,
        locked: 0,
        listable: 0
      };

      expect(computeSpareCopies(listableZeroEntry, 0)).toBe(0);
      expect(computeRecyclableCopies(listableZeroEntry, 0)).toBe(2);

      const book = buildCardLedger([cooldownEntry, listableZeroEntry], [], []);
      const avail201 = book.get(201);
      expect(avail201.spare).toBe(0);
      expect(avail201.recyclable).toBe(3);
      expect(book.reserve(201, 1, 'list')).toBe(false);
      expect(book.reserve(201, 2, 'recycle')).toBe(true);
      expect(book.get(201).recyclable).toBe(1);

      const avail202 = book.get(202);
      expect(avail202.spare).toBe(0);
      expect(avail202.recyclable).toBe(2);
      expect(book.reserve(202, 1, 'list')).toBe(false);
      expect(book.reserve(202, 1, 'recycle')).toBe(true);
      expect(book.get(202).recyclable).toBe(1);
    });
  });

  describe('executeAutoRecycle with live market triage', () => {
    it('recycles unpriced bulk C/U/R cards and queries live triage', async () => {
      const { executeAutoRecycle } = await import('../src/content/automation/auto-recycle');

      mocks.api.mockImplementation(async (path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}) => {
        if (options.method === 'POST' && path.includes('/recycle')) {
          const qty = Number((options.body as { qty?: number } | undefined)?.qty) || 1;
          const val = path.includes('301') ? 1 : 2;
          return { gained: qty * val };
        }
        if (path.startsWith('/market/listings?')) return { items: [] };
        if (path.startsWith('/market/buy-orders')) return [];
        if (path.startsWith('/market/prices')) return { median7d: null, lowestFixed: null };
        return [];
      });

      const book = buildCardLedger(
        [
          { characterId: 301, qty: 3, locked: 0 },
          { characterId: 302, qty: 2, locked: 0 }
        ],
        [],
        []
      );

      const rawDuplicates = [
        {
          characterId: 301,
          name: 'Bulk Common',
          rarity: 'C',
          spare: 2,
          recyclableSpare: 2,
          recycleValue: 1,
          referenceMedian: null,
          lowestFixed: null,
          verdict: 'CONSERVER', // will be triaged to RECYCLER
          canAutoRecycle: false
        },
        {
          characterId: 302,
          name: 'Bulk Uncommon',
          rarity: 'U',
          spare: 1,
          recyclableSpare: 1,
          recycleValue: 2,
          referenceMedian: null,
          lowestFixed: null,
          verdict: 'CONSERVER', // will be triaged to RECYCLER
          canAutoRecycle: false
        }
      ];

      state.currentSettings = {
        ...DEFAULT_SETTINGS,
        autoRecycleEnabled: true,
        autoRecycleRarities: ['C', 'U', 'R'],
        dryRun: false
      };

      const res = await executeAutoRecycle({ duplicates: rawDuplicates as never }, book);

      expect(res.recycledCards).toBe(2);
      expect(res.recycledCopies).toBe(3);
      expect(res.chakraGained).toBe(4); // 2 * 1 + 1 * 2 = 4
      expect(mocks.api).toHaveBeenCalledWith(
        '/me/collection/301/recycle',
        expect.objectContaining({ method: 'POST', body: { qty: 2 } })
      );
      expect(mocks.api).toHaveBeenCalledWith(
        '/me/collection/302/recycle',
        expect.objectContaining({ method: 'POST', body: { qty: 1 } })
      );
    });
  });

  describe('retireStaleListings v2.0.0 triggers', () => {
    it('lists again under the competition once the usual time between two sales has passed', async () => {
      const { retireStaleListings, loadRepriceHints } = await import('../src/content/automation/reprice');

      mocks.api.mockImplementation(async (path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}) => {
        if (options.method === 'POST' && path.includes('/cancel')) return { ok: true };
        if (path.startsWith('/market/listings?characterId=401')) {
          // Live market has an undercut listing at 18
          return { items: [{ price: 18 }, { price: 20 }] };
        }
        if (path.startsWith('/market/prices/401')) return { median7d: 22, sales7d: 10 };
        return { items: [] };
      });

      const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const listing = {
        id: 'list-401',
        status: 'active',
        characterId: 401,
        character: { id: 401, rarity: 'R' },
        price: 20,
        createdAt: anHourAgo
      };

      const book = buildCardLedger([{ characterId: 401, qty: 2 }], [listing], []);
      const dup = {
        characterId: 401,
        name: 'Undercut Card',
        sales7d: 200,
        rarity: 'R',
        spare: 0,
        canAutoSell: false,
        sellProfile: resolveSellProfile({ ...DEFAULT_SETTINGS, autoSellMode: 'normal' }, 22),
        prices: { minSafe: 10 }
      };

      const hints = new Map();
      const res = await retireStaleListings({
        book,
        duplicates: [dup] as never,
        hints,
        settings: { ...DEFAULT_SETTINGS, autoSellMode: 'normal' }
      });

      expect(res.cancelled).toBe(1);
      expect(mocks.api).toHaveBeenCalledWith(
        '/market/listings/list-401/cancel',
        expect.objectContaining({ method: 'POST', priority: 'high' })
      );

      const savedHints = await loadRepriceHints();
      const hint = savedHints.get(401);
      expect(hint).toBeDefined();
      // Undercut live lowest was 18, so ceiling must be liveLowest - 1 = 17
      expect(hint?.ceiling).toBe(17);
    });

    it('evicts a floor-locked listing after twice the usual wait when slots are full or other cards wait', async () => {
      const { retireStaleListings, loadRepriceHints } = await import('../src/content/automation/reprice');

      mocks.api.mockImplementation(async (path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}) => {
        if (options.method === 'POST' && path.includes('/cancel')) return { ok: true };
        if (path.startsWith('/market/listings?')) return { items: [{ price: 13 }] };
        return [];
      });

      // 600 sales a week: the wait is the 20 minutes minimum of the fast mode, 40 minutes for two.
      // 1) Test at 25 minutes (between 20 and 40): should NOT be cancelled
      const twentyFiveMinAgo = new Date(Date.now() - 25 * 60 * 1000).toISOString();
      const listing1 = {
        id: 'list-floor-1',
        status: 'active',
        characterId: 501,
        character: { id: 501, rarity: 'R' },
        price: 13,
        createdAt: twentyFiveMinAgo
      };

      const book1 = buildCardLedger([{ characterId: 501, qty: 2 }], [listing1], []);
      const dup1 = {
        characterId: 501,
        name: 'Floor Locked Card',
        sales7d: 600,
        rarity: 'R',
        spare: 0,
        canAutoSell: false,
        sellProfile: resolveSellProfile({ ...DEFAULT_SETTINGS, autoSellMode: 'fast' }, 13),
        prices: { minSafe: 13 }
      };

      const waitingCard = {
        characterId: 502,
        name: 'Waiting Card',
        rarity: 'R',
        spare: 2,
        canAutoSell: true
      };

      const res1 = await retireStaleListings({
        book: book1,
        duplicates: [dup1, waitingCard] as never,
        hints: new Map(),
        settings: { ...DEFAULT_SETTINGS, autoSellMode: 'fast', autoRecycleEnabled: false }
      });
      expect(res1.cancelled).toBe(0);

      // 2) Test at 45 minutes (> 40 min = 2 * 20m): should be cancelled & evicted
      const fortyFiveMinAgo = new Date(Date.now() - 45 * 60 * 1000).toISOString();
      const listing2 = {
        id: 'list-floor-2',
        status: 'active',
        characterId: 501,
        character: { id: 501, rarity: 'R' },
        price: 13,
        createdAt: fortyFiveMinAgo
      };

      const book2 = buildCardLedger([{ characterId: 501, qty: 2 }], [listing2], []);
      const hints2 = new Map();
      const res2 = await retireStaleListings({
        book: book2,
        duplicates: [dup1, waitingCard] as never,
        hints: hints2,
        settings: { ...DEFAULT_SETTINGS, autoSellMode: 'fast', autoRecycleEnabled: false }
      });

      expect(res2.cancelled).toBe(1);
      expect(res2.chars.has(501)).toBe(false);
      expect(mocks.api).toHaveBeenCalledWith(
        '/market/listings/list-floor-2/cancel',
        expect.objectContaining({ method: 'POST', priority: 'high' })
      );

      const savedHints2 = await loadRepriceHints();
      const hint = savedHints2.get(501);
      expect(hint).toBeDefined();
      expect(hint?.evictedUntil).toBeGreaterThan(Date.now());
    });

    it('does not evict a floor-locked listing when other duplicates are not sellable, already listed, or on eviction cooldown', async () => {
      const { retireStaleListings } = await import('../src/content/automation/reprice');

      mocks.api.mockImplementation(async (path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}) => {
        if (options.method === 'POST' && path.includes('/cancel')) return { ok: true };
        if (path.startsWith('/market/listings?')) return { items: [{ price: 13 }] };
        return [];
      });

      const fortyFiveMinAgo = new Date(Date.now() - 45 * 60 * 1000).toISOString();
      const listingFloor = {
        id: 'list-floor-keep',
        status: 'active',
        characterId: 510,
        character: { id: 510, rarity: 'R' },
        price: 13,
        createdAt: fortyFiveMinAgo
      };
      const listingOther = {
        id: 'list-other-active',
        status: 'active',
        characterId: 511,
        character: { id: 511, rarity: 'R' },
        price: 25,
        createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString()
      };

      const book = buildCardLedger(
        [
          { characterId: 510, qty: 2 },
          { characterId: 511, qty: 3 },
          { characterId: 512, qty: 3 },
          { characterId: 513, qty: 3 }
        ],
        [listingFloor, listingOther],
        []
      );

      const dupFloor = {
        characterId: 510,
        name: 'Floor Card',
        sales7d: 600,
        rarity: 'R',
        spare: 0,
        canAutoSell: false,
        sellProfile: resolveSellProfile({ ...DEFAULT_SETTINGS, autoSellMode: 'fast' }, 13),
        prices: { minSafe: 13 }
      };
      const dupAlreadyListed = {
        characterId: 511,
        name: 'Already Listed',
        rarity: 'R',
        spare: 1,
        canAutoSell: true
      };
      const dupNonSellable = {
        characterId: 512,
        name: 'Conserver / Recycler Card',
        rarity: 'R',
        spare: 2,
        canAutoSell: false,
        verdict: 'CONSERVER'
      };
      const dupOnCooldown = {
        characterId: 513,
        name: 'Evicted Cooldown Card',
        rarity: 'R',
        spare: 2,
        canAutoSell: true
      };

      const hints = new Map([
        [513, { ceiling: 13, steps: 1, at: Date.now(), evictedUntil: Date.now() + 60 * 60 * 1000 }]
      ]);

      const res = await retireStaleListings({
        book,
        duplicates: [dupFloor, dupAlreadyListed, dupNonSellable, dupOnCooldown] as never,
        hints,
        settings: { ...DEFAULT_SETTINGS, autoSellMode: 'fast', autoRecycleEnabled: false, autoSellMaxListings: 10 }
      });

      expect(res.cancelled).toBe(0);
      expect(res.chars.size).toBe(0);
      expect(mocks.api).not.toHaveBeenCalledWith(
        '/market/listings/list-floor-keep/cancel',
        expect.anything()
      );
    });
  });
});
