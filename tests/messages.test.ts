import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import type { CommandResponse } from '../src/types/messages';
const mocks = vi.hoisted(() => ({ api: vi.fn(), snapshot: vi.fn(), availability: vi.fn(), ledger: vi.fn(), journal: vi.fn(), metric: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/snapshot', () => ({ refreshDashboardSnapshot: mocks.snapshot }));
vi.mock('../src/content/journal', () => ({ appendJournal: mocks.journal, recordCumulativeMetric: mocks.metric, DEFAULT_CUMULATIVE_STATS: {} }));
vi.mock('../src/content/safety', async (original) => ({ ...await original<Record<string, unknown>>(), getCardAvailability: mocks.availability, loadCardLedger: mocks.ledger }));
vi.mock('../src/content/automation/cycle', () => ({ runAutomationCycle: vi.fn() }));
vi.mock('../src/content/automation/auto-sell', () => ({ executeAutoSell: vi.fn() }));
vi.mock('../src/content/automation/live-opening', () => ({ executeAutoOpenBoosters: vi.fn(), pilotLiveBoosterOpening: vi.fn() }));
vi.mock('../src/content/utils', () => ({ sleep: vi.fn() }));

const fakeLedger = (spare: number) => ({
  listings: [], get: () => ({ spare }), reserve: (_id: number, qty: number) => qty <= spare, release: vi.fn(),
  listingCreated: vi.fn(), listingCancelled: vi.fn()
});

describe('content command safeguards', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mockLocks(); });
  async function start(dryRun = false) {
    const { chrome, data } = mockChrome({ settings: { dryRun } });
    const { state } = await import('../src/content/state');
    const { setupMessageListener } = await import('../src/content/messages');
    setupMessageListener();
    const message = (payload: { type: string; [key: string]: unknown }) => new Promise<CommandResponse>((resolve) => chrome.runtime.onMessage.emit(payload, {}, resolve));
    return { state, message, data };
  }
  it('rejects negative quantities and protected cards before sending a recycle request', async () => {
    const { message } = await start();
    expect((await message({ type: 'km:cmd:single-recycle', characterId: 1, qty: -1 })).ok).toBe(false);
    mocks.availability.mockResolvedValue({ spare: 0 });
    expect((await message({ type: 'km:cmd:single-recycle', characterId: 1, qty: 1 })).ok).toBe(false);
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('forgets a lone trade and counts the fee when its listing is taken down by hand', async () => {
    const { state, message, data } = await start();
    data.kmDeals = [{ id: 'd', characterId: 7, name: 'A', paid: 0, target: 180, at: Date.now(), isLone: true }];
    state.previousActiveListings.set('l1', { characterId: 7, name: 'A', price: 180, endsAt: null, createdAt: null });
    mocks.api.mockResolvedValue({});
    expect((await message({ type: 'km:cmd:cancel-listing', listingId: 'l1', name: 'A' })).ok).toBe(true);
    expect(data.kmDeals).toEqual([]);
    expect(mocks.metric).toHaveBeenCalledWith({ chakraFromSales: -4 });
  });
  it('caps bulk recycle to fresh availability and reports actual counts', async () => {
    const { message } = await start();
    mocks.snapshot.mockResolvedValue({ duplicates: [{ characterId: 1, name: 'A', rarity: 'C', spare: 7, recycleValue: 2, verdict: 'RECYCLER' }] });
    mocks.ledger.mockResolvedValue(fakeLedger(1));
    mocks.api.mockResolvedValue({ gained: 2 });
    const response = await message({ type: 'km:cmd:bulk-recycle' });
    expect(response).toMatchObject({ ok: true, recycledCount: 1, chakraGained: 2 });
    expect(mocks.api).toHaveBeenCalledWith('/me/collection/1/recycle', { method: 'POST', body: { qty: 1 } });
  });
  it('never writes or fabricates gains for bulk simulation', async () => {
    const { message } = await start(true);
    mocks.snapshot.mockResolvedValue({ duplicates: [{ characterId: 1, rarity: 'C', spare: 7, verdict: 'RECYCLER' }] });
    mocks.ledger.mockResolvedValue(fakeLedger(3));
    const response = await message({ type: 'km:cmd:bulk-recycle' });
    expect(response.recycledCount).toBe(0);
    expect(mocks.api).not.toHaveBeenCalled();
    expect(mocks.metric).not.toHaveBeenCalled();
  });
  it('rejects a purchase when the displayed price is stale', async () => {
    const { message } = await start();
    mocks.api.mockResolvedValue({ status: 'active', type: 'fixed', price: 99 });
    const response = await message({ type: 'km:cmd:buy-listing', listingId: 'a', price: 10 });
    expect(response.ok).toBe(false);
    expect(mocks.api).toHaveBeenCalledTimes(1);
  });
  it('advertises busy state and suspends new operations before an update', async () => {
    const { state, message } = await start();
    expect(await message({ type: 'km:prepare-update' })).toMatchObject({ ok: true, busy: false });
    state.isOperationRunning = true;
    expect(await message({ type: 'km:prepare-update' })).toMatchObject({ ok: true, busy: true });
    expect(state.updatePending).toBe(true);
  });
  it('reports busy: true on km:prepare-update when isCycleRunning or isMarketWatchRunning is active', async () => {
    const cycleCtx = await start();
    cycleCtx.state.isCycleRunning = true;
    expect(await cycleCtx.message({ type: 'km:prepare-update' })).toMatchObject({ ok: true, busy: true });
    expect(cycleCtx.state.updatePending).toBe(true);

    const watchCtx = await start();
    watchCtx.state.isMarketWatchRunning = true;
    expect(await watchCtx.message({ type: 'km:prepare-update' })).toMatchObject({ ok: true, busy: true });
    expect(watchCtx.state.updatePending).toBe(true);
  });
  it('rejects invalid wishlist ids and budgets instead of silently inventing a budget', async () => {
    const { message, data } = await start();
    expect((await message({ type: 'km:cmd:wishlist-add', characterId: 0, budgetChakra: 20 })).ok).toBe(false);
    expect((await message({ type: 'km:cmd:wishlist-add', characterId: 1, budgetChakra: -5 })).ok).toBe(false);
    expect(data.kmWishlist).toBeUndefined();
  });
  it('persists explicit per-card auto-buy consent and the exact budget', async () => {
    const { message, data } = await start();
    mocks.snapshot.mockResolvedValue({ authenticated: true });
    expect((await message({ type: 'km:cmd:wishlist-add', characterId: 1, name: 'A', budgetChakra: 17, autoBuy: true })).ok).toBe(true);
    expect(data.kmWishlist?.[0]).toMatchObject({ characterId: 1, budgetChakra: 17, autoBuy: true });
  });
  it('skips non-manual km:cmd:run-games-farm immediately when state.isGamesRunning is already true', async () => {
    const { state, message } = await start();
    state.isGamesRunning = true;
    const response = await message({ type: 'km:cmd:run-games-farm', manual: false, gameId: 'expedition' });
    expect(response).toEqual({ ok: true, skipped: true, reason: 'already_running' });
  });
});
