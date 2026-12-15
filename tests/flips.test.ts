import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import { DEFAULT_SETTINGS } from '../src/types/settings';
import type { DuplicateCard, Flip, MarketDeal, ResaleDeal } from '../src/types/kyara';
import { computeBreakEvenPrice, computeNetProceeds, computeRecyclableCopies, computeSpareCopies } from '../src/lib/analytics/fees';
import { dealGain } from '../src/lib/analytics/resale';
import { rankBargains, rankRiskyTrades } from '../src/lib/analytics/trading';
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

  it('sells a copy bought only to be resold once unlocked, even alone, and keeps the others', () => {
    const invest = { ...flip, investQty: 1 };
    expect(computeSpareCopies({ qty: 1, resaleLocked: true, flip: invest })).toBe(0);
    expect(computeSpareCopies({ qty: 1, listable: 0, flip: invest })).toBe(0);
    expect(computeSpareCopies({ qty: 1, flip: invest })).toBe(1);
    expect(computeSpareCopies({ qty: 1, flip: invest }, 1)).toBe(0);
    expect(computeSpareCopies({ qty: 2, flip: invest })).toBe(1);
    expect(computeSpareCopies({ qty: 2, flip: invest }, 0, 2)).toBe(1);
    expect(computeRecyclableCopies({ qty: 1, flip: invest })).toBe(0);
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

  type Offer = { id: string; characterId: number; price?: number; median?: number; sales7d?: number };
  async function trading(settings: object, offers: Offer[], opts: { stored?: object; refuse?: (path: string) => boolean } = {}) {
    const { data } = mockChrome({ kmPinnedCards: [9], ...opts.stored });
    const items = offers.map(({ id, characterId, price = 40, median = 100, sales7d = 20 }) => ({
      id, status: 'active', type: 'fixed', price, character: { id: characterId, name: `Card ${characterId}`, rarity: 'E' },
      prices: { median7d: median, median30d: median, sales7d }
    }));
    const listings: Array<{ id: string; characterId: number; price: number; status: string }> = [];
    const writes: string[] = [];
    mocks.api.mockImplementation(async (path: string, o: { method?: string; body?: { characterId: number; price: number } } = {}) => {
      if (o.method === 'POST') {
        writes.push(path === '/market/listings' ? `sell ${o.body!.characterId}` : path.split('/').slice(-2).reverse().join(' '));
        if (opts.refuse?.(path)) throw new Error('refused');
        if (path === '/market/listings') {
          listings.push({ id: `mine-${listings.length}`, status: 'active', ...o.body! });
          return listings.at(-1);
        }
        return { user: { chakra: 5000 } };
      }
      if (path.startsWith('/me/collection?')) return [{ characterId: 7, qty: 1 }, { characterId: 9, qty: 1 }, { characterId: 10, qty: 1, resaleLocked: true }, { characterId: 11, qty: 1 }, { characterId: 12, qty: 1 }];
      if (path === '/me/bootstrap') return { me: { chakra: 5000 } };
      if (path === '/me/market') return { listings };
      const priced = items.find((l) => path === `/market/prices/${l.character.id}`);
      if (priced) return priced.prices;
      const ofCard = path.match(/characterId=(\d+)/);
      if (path.startsWith('/market/listings?')) return { items: ofCard ? items.filter((l) => l.character.id === Number(ofCard[1])) : items };
      return items.find((l) => path === `/market/listings/${l.id}`) ?? {};
    });
    const { state } = await import('../src/content/state');
    state.currentSettings = { ...DEFAULT_SETTINGS, ...settings };
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    return { data, writes, listings, scan: () => executeAutoBuy(null), deals: () => data.kmDeals as ResaleDeal[] };
  }
  const tradingOn = { autoMarketEnabled: true, autoBuyFlipEnabled: true };

  it('lists the owned copy at its best price, then buys the cheaper one, once at a time', async () => {
    const t = await trading(tradingOn, [
      { id: 'owned', characterId: 7 }, { id: 'owned-again', characterId: 7 }, { id: 'unowned', characterId: 8 },
      { id: 'protected', characterId: 9 }, { id: 'locked', characterId: 10 }
    ]);
    await t.scan();
    await t.scan();
    expect(t.writes).toEqual(['sell 7', 'buy owned']);
    expect(t.listings[0].price).toBeGreaterThan(40);
    expect(t.deals()).toEqual([expect.objectContaining({ characterId: 7, paid: 40, target: t.listings[0].price })]);
  });

  it('buys nothing when the copy cannot be listed', async () => {
    const t = await trading(tradingOn, [{ id: 'owned', characterId: 7 }], { refuse: (path) => path === '/market/listings' });
    await t.scan();
    await t.scan();
    expect(t.writes).toEqual(['sell 7']);
    expect(t.deals()).toBeUndefined();
  });

  it('leaves the card on sale when its replacement is gone, then takes the next cheap one', async () => {
    let isGone = true;
    const t = await trading(tradingOn, [{ id: 'owned', characterId: 7 }], { refuse: (path) => isGone && path.endsWith('/buy') });
    await t.scan();
    expect(t.writes).toEqual(['sell 7', 'buy owned']);
    expect(t.deals()).toEqual([expect.objectContaining({ characterId: 7, paid: 0, isLone: true })]);

    const { retireStaleListings } = await import('../src/content/automation/reprice');
    const { state } = await import('../src/content/state');
    const { loadCardLedger } = await import('../src/content/safety');
    Object.assign(t.listings[0], { rarity: 'R', createdAt: new Date(Date.now() - 23 * 3.6e6).toISOString(), endsAt: new Date(Date.now() + 3.6e6).toISOString() });
    expect((await retireStaleListings({ book: await loadCardLedger(), duplicates: [], hints: new Map(), settings: state.currentSettings })).cancelled).toBe(0);

    isGone = false;
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000, toFake: ['Date'] });
    await t.scan();
    vi.useRealTimers();
    expect(t.writes.slice(2)).toEqual(['buy owned']);
    expect(t.deals()).toEqual([expect.objectContaining({ characterId: 7, paid: 40, target: t.listings[0].price })]);
    expect(t.deals()[0].isLone).toBeUndefined();
  });

  it('forgets a lone sale that ended without a buyer', async () => {
    const { data } = mockChrome();
    const { recordLoneSale, recordUnsoldListing } = await import('../src/content/automation/flips');
    await recordLoneSale({ characterId: 7, name: 'Card 7', rarity: 'E', target: 180 });
    await recordUnsoldListing('l1', { characterId: 7, price: 180 });
    expect(data.kmDeals).toEqual([]);
  });

  const risky = { tradingEnabled: true, autoMarketEnabled: false, autoBuyFlipEnabled: false };

  it('takes several risky trades a day, each with the minimum gain rate', async () => {
    const t = await trading(risky, [
      { id: 'good', characterId: 7, price: 70, median: 110, sales7d: 2 }, { id: 'best', characterId: 11, price: 200, median: 310, sales7d: 2 }
    ]);
    await t.scan();
    await t.scan();
    expect([...t.writes].sort()).toEqual(['buy best', 'buy good', 'sell 11', 'sell 7']);
    for (const d of t.deals()) expect(dealGain(d, d.target)).toBeGreaterThanOrEqual(d.paid * 0.25);
  });

  it('keeps dear cards with the gain rate, the stake and two sales in the week, best gain first', () => {
    const offer = (listingId: string, buyPrice: number, refMedian: number, sales7d = 2) => ({ listingId, buyPrice, refMedian, sales7d, characterId: 1 }) as MarketDeal;
    const offers = [offer('good', 70, 110), offer('thin', 80, 105), offer('best', 200, 310), offer('too-dear', 301, 900), offer('one-sale', 100, 300, 1), offer('cheap', 10, 49)];
    expect(rankRiskyTrades(offers, { ...DEFAULT_SETTINGS, ...risky }).map((d) => d.listingId)).toEqual(['best', 'good']);
  });

  it('offers the best gains at half price, or the most discounted cards when they are too few', () => {
    const offer = (characterId: number, discountPct: number, flipProfit: number, over = {}) =>
      ({ listingId: `${characterId}-${discountPct}`, characterId, discountPct, flipProfit, buyPrice: 50, sales7d: 9, ...over }) as MarketDeal;
    const ids = (deals: MarketDeal[]) => rankBargains(deals, 100, new Set([99])).map((d) => d.listingId);
    const bad = [offer(99, 90, 500), offer(98, 90, 500, { buyPrice: 101 }), offer(97, 90, 500, { sales7d: 1 }), offer(96, 90, -1)];
    expect(ids([offer(1, 30, 80), offer(2, 60, 10), offer(2, 55, 5), ...bad])).toEqual(['2-60', '1-30']);
    const half = Array.from({ length: 12 }, (_, i) => offer(i + 1, 70 - i, i + 1));
    expect(ids([...half, offer(50, 49, 900)])).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => `${n}-${71 - n}`));
  });

  it('opens no risky trade that would pass the maximum of the day', async () => {
    const opened = { id: 'd', characterId: 20, name: 'A', paid: 100, target: 1000, at: Date.now(), soldAt: Date.now(), soldFor: 1000 };
    const offers = [{ id: 'best', characterId: 11, price: 200, median: 310, sales7d: 2 }];
    const full = await trading({ ...risky, tradingDailyMax: 850 }, offers, { stored: { kmDeals: [opened] } });
    await full.scan();
    expect(full.writes).toEqual([]);
    const nextDay = await trading({ ...risky, tradingDailyMax: 850 }, offers, { stored: { kmDeals: [{ ...opened, at: Date.now() - 48 * 3.6e6 }] } });
    await nextDay.scan();
    expect(nextDay.writes).toEqual(['sell 11', 'buy best']);
  });

  it('waits when three cards are already on sale without their replacement', async () => {
    const lone = [20, 21, 22].map((characterId) => ({ id: String(characterId), characterId, name: 'A', paid: 0, target: 90, at: Date.now(), isLone: true }));
    const t = await trading(risky, [{ id: 'best', characterId: 11, price: 200, median: 310, sales7d: 2 }], { stored: { kmDeals: lone } });
    await t.scan();
    expect(t.writes).toEqual([]);
  });

  it('asks before a risky trade above the limit, and goes on with the cheaper ones', async () => {
    const t = await trading({ ...risky, askBeforeBuyAbove: 100 }, [
      { id: 'small', characterId: 7, price: 70, median: 110, sales7d: 2 }, { id: 'best', characterId: 11, price: 200, median: 310, sales7d: 2 }
    ]);
    await t.scan();
    await t.scan();
    expect(t.writes).toEqual(['sell 7', 'buy small']);
    expect(t.data.kmApprovals).toEqual([expect.objectContaining({ kind: 'buy', characterId: 11, isRisky: true, status: 'pending' })]);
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

it('prices a sale at the usual price, but never far above the cheapest offer', async () => {
  const { salePrices } = await import('../src/lib/analytics/duplicates');
  const prices = { recommended: 400, undercut: 450, median: 500, minSafe: 10, quick: 450, balanced: 500 };
  expect(salePrices({ lowestFixed: 460, prices })).toEqual({ quick: 450, best: 483 });
  expect(salePrices({ lowestFixed: 900, prices })).toEqual({ quick: 450, best: 500 });
  expect(salePrices({ lowestFixed: null, prices: { ...prices, recommended: 520 } })).toEqual({ quick: 450, best: 520 });
});
