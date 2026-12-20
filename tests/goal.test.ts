import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import { DEFAULT_SETTINGS, isMarketBuyEnabled, mergeSettings, normalizeSettings, pilotSettings } from '../src/types/settings';
import type { CatalogItem } from '../src/content/types';

const mocks = vi.hoisted(() => ({ api: vi.fn(), journal: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/journal', () => ({ appendJournal: mocks.journal }));
vi.mock('../src/content/utils', () => ({ notifyDesktop: vi.fn() }));

const allOn = { autoMarketEnabled: true, autoBuyMissingEnabled: true, wishlistAutoBuyEnabled: true, renaissanceFocusEnabled: true };

describe('settings under a goal', () => {
  it('drops a malformed goal', () => {
    for (const goal of [{ kind: 'series', series: ' ' }, { kind: 'chakra', amount: 0 }, { kind: 'other' }, 'x']) {
      expect(normalizeSettings({ goal } as never).goal).toBeNull();
    }
  });

  it('holds back the other purchases without touching the stored switches', () => {
    const stored = mergeSettings(allOn, { goal: { kind: 'series', series: 'Saga' } });
    expect(stored).toMatchObject(allOn);
    const pilot = pilotSettings(stored);
    expect(pilot).toMatchObject({ autoMarketEnabled: false, autoBuyFlipEnabled: false, autoBuyMissingEnabled: false, wishlistAutoBuyEnabled: false, renaissanceFocusEnabled: false });
    expect(isMarketBuyEnabled(pilot)).toBe(true); // the series itself
    expect(pilotSettings(mergeSettings(stored, { goal: null }))).toMatchObject(allOn);
  });

  it('turns the renaissance on for its goal and keeps resales while saving', () => {
    expect(pilotSettings({ goal: { kind: 'renaissance' } }).renaissanceFocusEnabled).toBe(true);
    expect(pilotSettings({ ...allOn, goal: { kind: 'chakra', amount: 10 } })).toMatchObject({ autoMarketEnabled: true, autoBuyMissingEnabled: false, renaissanceFocusEnabled: false });
  });

  it('saves a change without storing the switches altered by the goal', async () => {
    const { chrome, data } = mockChrome({ settings: { ...DEFAULT_SETTINGS, ...allOn, goal: { kind: 'chakra', amount: 10 } } });
    const { loadSettings } = await import('../src/content/state');
    await loadSettings();
    const { setupMessageListener } = await import('../src/content/messages');
    setupMessageListener();
    await new Promise((resolve) => chrome.runtime.onMessage.emit({ type: 'km:save-settings', settings: { soundEnabled: false } }, {}, resolve));
    expect(data.settings).toMatchObject({ ...allOn, soundEnabled: false });
  });
});

describe('buying for a series', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mockChrome(); mockLocks(); });

  it('buys only fairly priced missing cards, keeps the reserve and does not rescan at every tick', async () => {
    const { runtimeCache } = await import('../src/content/cache');
    const { state } = await import('../src/content/state');
    runtimeCache.catalogById = new Map([1, 2, 3, 4, 5, 6].map((id) => [id, { id, name: `C${id}`, rarity: 'E', series: id === 6 ? 'Other' : 'Saga' } as CatalogItem]));
    runtimeCache.ownedIds = new Set([1]);
    for (const [id, median7d] of [[2, 50], [3, 50], [4, 300], [6, 50]]) runtimeCache.collectionPrices.set(id, { median7d, at: Date.now() } as never);
    state.currentSettings = pilotSettings({ ...DEFAULT_SETTINGS, autoMarketReserveChakra: 200, goal: { kind: 'series', series: 'Saga' } });
    const price: Record<number, number> = { 2: 54, 3: 70, 4: 290, 5: 10, 6: 1 }; // 5 has no known price
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (o.method === 'POST') return {};
      if (path === '/me/bootstrap') return { me: { chakra: 500 } };
      if (path.startsWith('/me/collection?')) return [{ characterId: 1, qty: 1 }];
      const id = Number(/characterId=(\d+)/.exec(path)?.[1] ?? /listings\/l(\d+)$/.exec(path)?.[1]);
      const listing = { id: `l${id}`, status: 'active', type: 'fixed', price: price[id], character: { id, name: `C${id}`, rarity: 'E' } };
      if (path.startsWith('/market/listings?')) return { items: [listing] };
      return path.startsWith('/market/listings/') ? listing : null;
    });
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    expect((await executeAutoBuy(null)).boughtCount).toBe(1);
    // 4 is fairly priced, but 500 - 54 - 290 would go under the reserve.
    expect(mocks.api.mock.calls.filter(([, o]) => o?.method === 'POST').map(([p]) => p)).toEqual(['/market/listings/l2/buy']);
    expect(mocks.journal).toHaveBeenCalledWith('buy', expect.stringContaining('Objectif « Saga »'), { price: 54, qty: 1, dryRun: false, cards: [{ characterId: 2, price: 54 }] });
    const calls = mocks.api.mock.calls.length;
    expect((await executeAutoBuy(null)).boughtCount).toBe(0);
    expect(mocks.api.mock.calls).toHaveLength(calls);
  });
});

describe('buying one card', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mockChrome(); mockLocks(); });

  it('pays the price the player chose, even above the batch and daily limits, but never the reserve', async () => {
    const { runtimeCache } = await import('../src/content/cache');
    const { state } = await import('../src/content/state');
    runtimeCache.ownedIds = new Set([1]);
    let [chakra, price] = [6_100, 6_000];
    mocks.api.mockImplementation(async (path: string, o: { method?: string } = {}) => {
      if (o.method === 'POST') return {};
      if (path === '/me/bootstrap') return { me: { chakra } };
      if (path.startsWith('/me/collection?')) return [{ characterId: 1, qty: 1 }];
      const listing = { id: 'l2', status: 'active', type: 'fixed', price, character: { id: 2, name: 'C2', rarity: 'M' } };
      if (path.startsWith('/market/listings?')) return { items: [listing] };
      return path.startsWith('/market/listings/') ? listing : null;
    });
    state.currentSettings = pilotSettings({ ...DEFAULT_SETTINGS, autoMarketReserveChakra: 200, dailyBuyBudget: 100, askBeforeBuyAbove: 10, goal: { kind: 'card', characterId: 2, name: 'C2', budget: 6_000 } });
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    const buy = async () => (await executeAutoBuy(null, { manual: true })).boughtCount;
    const { buyGoalCard } = await import('../src/content/automation/goal');
    const goal = state.currentSettings.goal as Parameters<typeof buyGoalCard>[0];
    expect(await buyGoalCard(goal, true)).toBe(0); // 100 would be left
    chakra = 7_000;
    price = 6_001;
    expect(await buyGoalCard(goal, true)).toBe(0);
    price = 6_000;
    expect(await buy()).toBe(1);
    runtimeCache.ownedIds.add(2);
    expect(await buyGoalCard(goal, true)).toBe(0);
  });

  it('keeps resales while saving for it', () => {
    const pilot = pilotSettings({ ...allOn, goal: { kind: 'card', characterId: 2, name: 'C2', budget: 10 } });
    expect(pilot).toMatchObject({ autoMarketEnabled: true, autoBuyMissingEnabled: false });
    expect(normalizeSettings({ goal: { kind: 'card', characterId: 2, name: 'C2', budget: 0 } }).goal).toBeNull();
  });
});
