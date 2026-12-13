import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import { DEFAULT_SETTINGS } from '../src/types/settings';
import type { DuplicateCard, Flip, ResaleDeal } from '../src/types/kyara';
import { computeBreakEvenPrice, computeNetProceeds, computeRecyclableCopies, computeSpareCopies } from '../src/lib/analytics/fees';
import { dealGain } from '../src/lib/analytics/resale';
import { evaluateDuplicate } from '../src/lib/analytics/duplicates';

const mocks = vi.hoisted(() => ({ api: vi.fn(), journal: vi.fn(), metric: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/snapshot', () => ({ extractActiveListings: (m: { listings: unknown[] }) => m.listings }));
vi.mock('../src/content/journal', () => ({ appendJournal: mocks.journal, recordCumulativeMetric: mocks.metric }));

const bought = { characterId: 7, name: 'Card 7', rarity: 'E' as const, paid: 100, target: 180 };
const flip: Flip = { qty: 1, paid: 100, target: 180, at: Date.now() };

describe('copies available when one was bought for resale', () => {
  it('sells the older copy while the bought one is locked, whatever way Kyara reports the lock', () => {
    expect(computeSpareCopies({ qty: 2, resaleLocked: 1 })).toBe(1);
    expect(computeSpareCopies({ qty: 2, resaleLocked: true, listable: 1 })).toBe(1);
    expect(computeSpareCopies({ qty: 2, resaleLocked: true, flip })).toBe(1);
    expect(computeSpareCopies({ qty: 2, resaleUntil: new Date(Date.now() + 3.6e6).toISOString(), flip })).toBe(1);
    expect(computeSpareCopies({ qty: 2, locked: 1, flip })).toBe(1);
  });

  it('never sells the last copy, nor a second one while the first is listed', () => {
    expect(computeSpareCopies({ qty: 1, flip })).toBe(0);
    expect(computeSpareCopies({ qty: 2, resaleLocked: true, flip }, 1)).toBe(0);
    expect(computeSpareCopies({ qty: 2, resaleLocked: true })).toBe(0); // unknown number of locked copies
    expect(computeSpareCopies({ qty: 2, locked: 1, listable: 1 })).toBe(0); // locked elsewhere, may leave
  });

  it('keeps both copies out of recycling, but not the other duplicates', () => {
    expect(computeRecyclableCopies({ qty: 2, flip })).toBe(0);
    expect(computeRecyclableCopies({ qty: 5, flip })).toBe(3);
  });

  it('asks at least the announced resale price and never sells at a loss', () => {
    const market = { median7d: 120, median30d: 120, sales7d: 1, lowestFixed: 60 };
    const ev = evaluateDuplicate({ id: 7, rarity: 'L' }, { characterId: 7, qty: 2, resaleLocked: true, flip }, market);
    expect(ev).toMatchObject({ verdict: 'VENDRE', canAutoSell: true, canAutoRecycle: false });
    expect(ev.prices!.recommended).toBe(180);
    expect(computeNetProceeds(ev.prices!.minSafe)).toBeGreaterThanOrEqual(100);
    expect(computeNetProceeds(computeBreakEvenPrice(100) - 1)).toBeLessThan(100);
  });
});

describe('resale after a purchase', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mockChrome(); mockLocks(); });

  it('records, sells the owned copy first and forgets the purchase once sold', async () => {
    const { loadFlips, recordFlip, settleFlip } = await import('../src/content/automation/flips');
    await recordFlip(bought);
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (path.startsWith('/me/collection')) return [{ characterId: 7, qty: 2, resaleLocked: true }, { characterId: 8, qty: 3 }];
      if (path === '/me/market') return { listings: [] };
      if (o.method === 'POST') return { id: 'new' };
      if (path.startsWith('/market/prices')) return { median7d: 150, median30d: 150, sales7d: 20 };
      return { items: [{ price: 170 }] };
    });
    const { state } = await import('../src/content/state');
    state.currentSettings = { ...DEFAULT_SETTINGS, autoSellMaxListings: 1 };
    const { loadCardLedger } = await import('../src/content/safety');
    const { executeAutoSell } = await import('../src/content/automation/auto-sell');
    const dup = (id: number, over = {}) =>
      ({ characterId: id, name: `Card ${id}`, series: '', rarity: 'E', spare: 1, canAutoSell: true, recycleValue: 5, saleProb: { p12h: 90 }, fees: { netProceeds: 900 }, ...over }) as DuplicateCard;
    const book = await loadCardLedger();
    expect(book.reserve(7, 1, 'recycle')).toBe(false);
    await executeAutoSell({ duplicates: [dup(8), dup(7, { rarity: 'L', flip })] }, book);
    const sales = mocks.api.mock.calls.filter(([p, o]) => p === '/market/listings' && o?.method === 'POST');
    expect(sales.map(([, o]) => [o.body.characterId, o.body.price])).toEqual([[7, 180]]);

    await settleFlip(7, 180);
    expect((await loadFlips()).size).toBe(0);
  });

  it('keeps each purchase with its own sale, oldest first, including those saved by the previous version', async () => {
    const { chrome, data } = mockChrome({ kmFlips: { 7: { ...flip, paid: 90 } } });
    const { loadFlips, recordFlip, settleFlip } = await import('../src/content/automation/flips');
    await recordFlip(bought);
    expect((await loadFlips()).get(7)).toMatchObject({ qty: 2, paid: 100 });
    await settleFlip(7, 200);
    expect(data.kmDeals).toEqual([
      expect.objectContaining({ ...bought }),
      expect.objectContaining({ paid: 90, soldFor: 200, soldAt: expect.any(Number) })
    ]);
    expect((data.kmDeals as ResaleDeal[])[0].soldAt).toBeUndefined();
    expect((await loadFlips()).get(7)?.qty).toBe(1);
    await settleFlip(99, 10);
    expect(data.kmDeals).toHaveLength(2);
    // A card that never sells stops being reserved after 30 days, but stays in the history.
    expect((await loadFlips(Date.now() + 31 * 86_400_000)).size).toBe(0);
    expect(chrome.storage.local.set).toHaveBeenCalled();
  });

  it('takes the fee of a listing that found no buyer off the gain, once, and raises the lowest price', async () => {
    const { data } = mockChrome();
    const { loadFlips, recordFlip, recordUnsoldListing } = await import('../src/content/automation/flips');
    await recordFlip(bought);
    await recordUnsoldListing('l1', { characterId: 7, price: 180 });
    await recordUnsoldListing('l1', { characterId: 7, price: 180 });
    expect(mocks.metric.mock.calls).toEqual([[{ chakraFromSales: -4 }]]);
    const deal = (data.kmDeals as ResaleDeal[])[0];
    expect(deal.fees).toBe(4);
    expect(dealGain(deal, 180)).toBe(computeNetProceeds(180) - 104);
    const flipWithFees = (await loadFlips()).get(7);
    const ev = evaluateDuplicate({ id: 7, rarity: 'E' }, { characterId: 7, qty: 2, flip: flipWithFees }, { median7d: 50, sales7d: 9 });
    expect(ev.prices!.minSafe).toBe(computeBreakEvenPrice(104));
  });

  it('buys for resale only a card whose owned copy can be sold, once at a time', async () => {
    const item = (id: string, characterId: number) => ({ id, status: 'active', type: 'fixed', price: 40, character: { id: characterId, name: `Card ${characterId}`, rarity: 'E' }, prices: { median7d: 100, median30d: 100, sales7d: 20 } });
    const market = [item('owned', 7), item('owned-again', 7), item('unowned', 8), item('protected', 9), item('locked', 10)];
    mockChrome({ kmPinnedCards: [9] });
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (o.method === 'POST') return { user: { chakra: 5000 } };
      if (path.startsWith('/me/collection?')) return [{ characterId: 7, qty: 1 }, { characterId: 9, qty: 1 }, { characterId: 10, qty: 1, resaleLocked: true }];
      if (path === '/me/bootstrap') return { me: { chakra: 5000 } };
      if (path.startsWith('/market/listings?')) return { items: market };
      return market.find((l) => path === `/market/listings/${l.id}`) ?? {};
    });
    const { state } = await import('../src/content/state');
    state.currentSettings = { ...DEFAULT_SETTINGS, autoMarketEnabled: true, autoBuyFlipEnabled: true };
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    const buys = () => mocks.api.mock.calls.filter(([p, o]) => String(p).endsWith('/buy') && o?.method === 'POST').map(([p]) => p);
    await executeAutoBuy(null);
    expect(buys()).toHaveLength(1);
    expect(buys()[0]).toContain('/owned');
    await executeAutoBuy(null);
    expect(buys()).toHaveLength(1);
  });

  it('waits before trying again when Kyara refuses the sale', async () => {
    const { recordFlip } = await import('../src/content/automation/flips');
    await recordFlip(bought);
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (path.startsWith('/me/collection')) return [{ characterId: 7, qty: 2 }];
      if (path === '/me/market') return { listings: [] };
      if (o.method === 'POST') throw new Error('locked');
      return path.startsWith('/market/prices') ? { median7d: 150, sales7d: 20 } : { items: [] };
    });
    const { state } = await import('../src/content/state');
    state.currentSettings = { ...DEFAULT_SETTINGS };
    const { executeAutoSell } = await import('../src/content/automation/auto-sell');
    const dup = { characterId: 7, name: 'Card 7', series: '', rarity: 'E', spare: 1, canAutoSell: true, recycleValue: 5, flip } as DuplicateCard;
    await executeAutoSell({ duplicates: [dup] });
    await executeAutoSell({ duplicates: [dup] });
    expect(mocks.api.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(1);
  });
});
