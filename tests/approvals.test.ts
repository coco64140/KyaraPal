import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import { approvalState, DECISION_MS, type Approval } from '../src/lib/approvals';
import { DEFAULT_SETTINGS, normalizeSettings, pilotSettings, type KyaraSettings } from '../src/types/settings';
import type { CatalogItem } from '../src/content/types';
import type { CardLedger } from '../src/content/safety';

const mocks = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/snapshot', () => ({ refreshDashboardSnapshot: mocks.refresh }));

const now = Date.now();
const card = (over: Partial<Approval> = {}): Approval => ({ kind: 'sell', characterId: 3, name: 'C3', rarity: 'L', qty: 1, amount: 500, at: now, status: 'pending', ...over });

describe('approvalState', () => {
  const rules = { askBeforeSellRarities: ['L'], askBeforeRecycleRarities: ['R'], askBeforeBuyAbove: 100 } as Partial<KyaraSettings>;

  it('asks only for the chosen cases', () => {
    expect(approvalState([], card(), rules)).toBe('ask');
    expect(approvalState([], card({ rarity: 'E' }), rules)).toBe('go');
    expect(approvalState([], card({ kind: 'buy', amount: 100 }), rules)).toBe('go');
    expect(approvalState([], card({ kind: 'buy', amount: 101 }), rules)).toBe('ask');
    expect(approvalState([], card(), {})).toBe('go');
    expect(approvalState([], card({ target: 600 }), rules)).toBe('go'); // bought to be resold
    expect(approvalState([card({ status: 'refused' })], card({ target: 600 }), rules)).toBe('no');
  });

  it('keeps an answer for seven days, for that action only', () => {
    expect(approvalState([card({ status: 'accepted' })], card({ amount: 450 }), rules)).toBe('go');
    expect(approvalState([card({ status: 'accepted', at: now - DECISION_MS })], card(), rules)).toBe('ask');
    const accepted = card({ kind: 'recycle', rarity: 'R', qty: 2, status: 'accepted' });
    expect(approvalState([accepted], { ...accepted, qty: 2 }, rules)).toBe('go');
    expect(approvalState([accepted], { ...accepted, qty: 3 }, rules)).toBe('ask');
  });

  it('protects a refused card from selling and recycling, even without a rule', () => {
    const list = [card({ status: 'refused' })];
    expect(approvalState(list, card({ kind: 'recycle', rarity: 'E' }), {})).toBe('no');
    expect(approvalState(list, card({ kind: 'buy', amount: 50 }), rules)).toBe('go');
    const refusedBuy = [card({ kind: 'buy', status: 'refused' })];
    expect(approvalState(refusedBuy, card({ kind: 'buy', amount: 500 }), rules)).toBe('no');
    expect(approvalState(refusedBuy, card({ kind: 'buy', amount: 400 }), rules)).toBe('ask');
  });

  it('cleans the rules read from storage', () => {
    const s = normalizeSettings({ askBeforeSellRarities: ['M', 'X', 'L'], askBeforeRecycleRarities: 'R', askBeforeBuyAbove: -5, dailyBuyBudget: 'x' } as never);
    expect(s).toMatchObject({ askBeforeSellRarities: ['L', 'M'], askBeforeRecycleRarities: [], askBeforeBuyAbove: 0, dailyBuyBudget: 0 });
  });
});

describe('the pilot waiting for an answer', () => {
  let ctx: ReturnType<typeof mockChrome>;
  const list = () => (ctx.data.kmApprovals || []) as Approval[];
  const writes = () => mocks.api.mock.calls.filter(([, o]) => o?.method === 'POST').map(([p]) => p);
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); ctx = mockChrome(); mockLocks(); });

  const send = async (message: object) => {
    const { setupMessageListener } = await import('../src/content/messages');
    const off = setupMessageListener();
    const res = await new Promise<{ ok: boolean; error?: string }>((resolve) => ctx.chrome.runtime.onMessage.emit(message, {}, resolve as never));
    off?.();
    return res;
  };

  it('recycles only after the answer, and asks again for the next copies', async () => {
    const { state } = await import('../src/content/state');
    const { recycleCopies } = await import('../src/content/automation/auto-recycle');
    state.currentSettings = { ...DEFAULT_SETTINGS, askBeforeRecycleRarities: ['R'] };
    mocks.api.mockResolvedValue({ gained: 8 });
    const release = vi.fn();
    const book = { release } as unknown as CardLedger;
    const item = { characterId: 7, name: 'C7', rarity: 'R', recycleValue: 4 };
    expect(await recycleCopies(book, item, 2)).toBeNull();
    expect(release).toHaveBeenCalledWith(7, 2, 'recycle');
    expect(writes()).toEqual([]);
    expect(list()).toMatchObject([{ kind: 'recycle', qty: 2, amount: 8, status: 'pending' }]);

    expect((await send({ type: 'km:cmd:decide-approval', kind: 'recycle', characterId: 7, amount: 4, decision: 'accept' })).ok).toBe(false); // not what is shown
    expect((await send({ type: 'km:cmd:decide-approval', kind: 'recycle', characterId: 7, amount: 8, decision: 'accept' })).ok).toBe(true);
    expect(await recycleCopies(book, item, 2)).toEqual({ qty: 2, gained: 8 });
    expect(list()).toEqual([]);
  });

  it('offers a dear card of the goal, buys it on acceptance and counts it in the day', async () => {
    const { runtimeCache } = await import('../src/content/cache');
    const { state } = await import('../src/content/state');
    runtimeCache.catalogById = new Map([1, 2, 3, 4].map((id) => [id, { id, name: `C${id}`, rarity: 'E', series: 'Saga' } as CatalogItem]));
    runtimeCache.ownedIds = new Set([1]);
    const price: Record<number, number> = { 2: 50, 3: 60, 4: 200 };
    for (const id of [2, 3, 4]) runtimeCache.collectionPrices.set(id, { median7d: price[id], at: Date.now() } as never);
    let chakra = 1000;
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (o.method === 'POST') return {};
      if (path === '/me/bootstrap') return { me: { chakra } };
      if (path.startsWith('/me/collection?')) return [{ characterId: 1, qty: 1 }];
      const id = Number(/characterId=(\d+)/.exec(path)?.[1] ?? /listings\/l(\d+)$/.exec(path)?.[1]);
      const listing = { id: `l${id}`, status: 'active', type: 'fixed', price: price[id], character: { id, name: `C${id}`, rarity: 'E' } };
      return path.startsWith('/market/listings?') ? { items: [listing] } : listing;
    });
    state.currentSettings = pilotSettings({ goal: { kind: 'series', series: 'Saga' }, askBeforeBuyAbove: 55, dailyBuyBudget: 115 });
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    expect((await executeAutoBuy(null)).boughtCount).toBe(1);
    expect(writes()).toEqual(['/market/listings/l2/buy']); // 3 waits for an answer, 4 is over the day's limit
    expect(list()).toMatchObject([{ kind: 'buy', characterId: 3, amount: 60, listingId: 'l3' }]);
    expect(ctx.data.kmBuySpent).toMatchObject({ amount: 50 });

    const accept = { type: 'km:cmd:decide-approval', kind: 'buy', characterId: 3, amount: 60, decision: 'accept' };
    chakra = 240; // 240 - 60 is under the reserve of 200
    expect(await send(accept)).toMatchObject({ ok: false, error: expect.stringContaining('réserve') });
    expect(writes()).toHaveLength(1);
    chakra = 1000;
    expect(await send(accept)).toEqual({ ok: true });
    expect(writes()).toEqual(['/market/listings/l2/buy', '/market/listings/l3/buy']);
    expect(ctx.data.kmBuySpent).toMatchObject({ amount: 110 });
    expect(list()).toEqual([]);
  });

  it('buys the offer the player invests in, within the reserve, and keeps it to be resold', async () => {
    let chakra = 240;
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) =>
      o.method === 'POST' ? {} : path === '/me/bootstrap' ? { me: { chakra } } : { id: 'l3', status: 'active', type: 'fixed', price: 60 });
    const invest = { type: 'km:cmd:invest', listingId: 'l3', characterId: 3, name: 'C3', rarity: 'E', price: 60, target: 120 };
    expect(await send(invest)).toMatchObject({ ok: false, error: expect.stringContaining('réserve') });
    chakra = 1000;
    expect(await send({ ...invest, price: 59 })).toMatchObject({ ok: false, error: expect.stringContaining('prix modifié') });
    expect(writes()).toEqual([]);
    expect(await send(invest)).toEqual({ ok: true });
    expect(writes()).toEqual(['/market/listings/l3/buy']);
    expect(ctx.data.kmDeals).toMatchObject([{ characterId: 3, paid: 60, target: 120, isInvest: true }]);
    expect(ctx.data.kmBuySpent).toMatchObject({ amount: 60 });
  });

  it('buys nothing on acceptance during a simulation', async () => {
    const { state } = await import('../src/content/state');
    ctx.data.settings = { ...DEFAULT_SETTINGS, dryRun: true };
    state.currentSettings = { ...DEFAULT_SETTINGS, dryRun: true };
    ctx.data.kmApprovals = [card({ kind: 'buy', listingId: 'l3' })];
    expect(await send({ type: 'km:cmd:decide-approval', kind: 'buy', characterId: 3, amount: 500, decision: 'accept' })).toMatchObject({ ok: false, error: expect.stringContaining('Simulation') });
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
