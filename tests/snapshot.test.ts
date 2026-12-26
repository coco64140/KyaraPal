import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mockChrome } from './chrome';
const mocks = vi.hoisted(() => ({ api: vi.fn(), sale: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/hud', () => ({ updateFloatingHud: vi.fn() }));
vi.mock('../src/content/scanner', () => ({ scanMarketDealsInternal: vi.fn(async () => []), scanProfitableTrades: vi.fn(async () => []) }));
vi.mock('../src/content/journal', () => ({ recordConfirmedSale: mocks.sale, rehydrateStoredBestPulls: vi.fn(async () => []) }));
vi.mock('../src/content/cache', () => ({
  ensureCatalog: async () => new Map(), ensurePackPools: async () => ({}), ensureCollectionPrices: async () => new Map(),
  runtimeCache: { collectionPrices: new Map(), rarityAvgPrices: {} }
}));
vi.mock('../src/content/utils', () => ({ notifyDesktop: vi.fn() }));

describe('snapshot integrity', () => {
  let market: unknown;
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    market = { listings: [] };
    mocks.api.mockImplementation(async (path) => {
      if (path === '/me/bootstrap') return { me: { id: 1, chakra: 100 } };
      if (path === '/me/market') return market;
      if (path === '/config') return {};
      return [];
    });
  });
  it('coalesces simultaneous refreshes instead of racing snapshots', async () => {
    mockChrome();
    const { refreshDashboardSnapshot } = await import('../src/content/snapshot');
    const first = refreshDashboardSnapshot(); const second = refreshDashboardSnapshot();
    expect(first).toBe(second);
    await Promise.all([first, second]);
    expect(mocks.api.mock.calls.filter(([path]) => path === '/me/bootstrap')).toHaveLength(1);
  });
  it.each(['/me/collection?lean=1', '/me/market'])('does not replace missing %s data with an empty collection', async (failedPath) => {
    const { data } = mockChrome({ kmDashboard: { marker: 'last-good-snapshot' } });
    const implementation = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path) => {
      if (path === failedPath) throw new Error('network failure');
      return implementation(path);
    });
    const { refreshDashboardSnapshot } = await import('../src/content/snapshot');
    await expect(refreshDashboardSnapshot()).rejects.toThrow('network failure');
    expect(data.kmDashboard).toEqual({ marker: 'last-good-snapshot' });
    expect(mocks.sale).not.toHaveBeenCalled();
  });
  it('only records a disappeared listing when the server confirms sold', async () => {
    mockChrome();
    market = { listings: [{ id: 'a', characterId: 1, status: 'active', price: 100, endsAt: new Date(Date.now() + 3600000).toISOString() }] };
    const { refreshDashboardSnapshot } = await import('../src/content/snapshot');
    await refreshDashboardSnapshot();
    market = { listings: [] };
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path) => path === '/market/listings/a' ? { status: 'cancelled' } : original(path));
    await refreshDashboardSnapshot();
    expect(mocks.sale).not.toHaveBeenCalled();
    market = { listings: [{ id: 'b', characterId: 1, status: 'active', price: 100 }] };
    await refreshDashboardSnapshot();
    market = { listings: [] };
    mocks.api.mockImplementation(async (path) => path === '/market/listings/b' ? { status: 'sold' } : original(path));
    await refreshDashboardSnapshot();
    expect(mocks.sale).toHaveBeenCalledWith('b', expect.objectContaining({ price: 100 }));
  });

  it('finds at startup what sold while the app was closed, even once the listing has ended', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    const { data } = mockChrome();
    market = { listings: [{ id: 'a', characterId: 1, status: 'active', price: 100, endsAt: new Date(Date.now() + 60_000).toISOString() }] };
    await (await import('../src/content/snapshot')).refreshDashboardSnapshot();
    expect(data.kmLiveListings).toMatchObject({ accountId: '1' });
    vi.resetModules();
    vi.setSystemTime(Date.now() + 70_000);
    const original = mocks.api.getMockImplementation()!;
    mocks.api.mockImplementation(async (path) => path === '/market/listings/a' ? { status: 'sold' } : original(path));
    await (await import('../src/content/snapshot')).refreshDashboardSnapshot();
    expect(mocks.sale).toHaveBeenCalledWith('a', expect.objectContaining({ price: 100 }));
    expect(data.kmLiveListings).toMatchObject({ items: [] });
  });

  it('keeps the last known data during an outage, and only a refused session disconnects the account', async () => {
    const { data } = mockChrome({ kmDashboard: { authenticated: true, me: { chakra: 42 } } });
    const { KyaraApiError } = await import('../src/content/errors');
    const { refreshDashboardSnapshot } = await import('../src/content/snapshot');
    mocks.api.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(refreshDashboardSnapshot()).rejects.toThrow('injoignable');
    mocks.api.mockRejectedValue(new KyaraApiError('HTTP 502', 502, 'http_502'));
    await expect(refreshDashboardSnapshot()).rejects.toThrow('HTTP 502');
    expect(data.kmDashboard).toMatchObject({ authenticated: true, me: { chakra: 42 } });
    mocks.api.mockRejectedValue(new KyaraApiError('unauthorized', 401, 'unauthorized'));
    expect((await refreshDashboardSnapshot()).authenticated).toBe(false);
    expect(data.kmDashboard).toMatchObject({ authenticated: false });
  });

  it('treats an unlinked guest Kyara session as unauthenticated instead of activating autopilot', async () => {
    const { data } = mockChrome();
    mocks.api.mockImplementation(async (path) => {
      if (path === '/me/bootstrap') {
        return { me: { id: 'guest-42', pseudo: 'Invité-1234', discord: null, trust: { market: false, ranking: false } } };
      }
      return [];
    });
    const { isGuestKyaraAccount } = await import('../src/content/account-auth');
    expect(isGuestKyaraAccount({ id: 'g1', discord: null })).toBe(true);
    expect(isGuestKyaraAccount({ id: 'u1', discord: { id: '501', username: 'hibo' } })).toBe(false);

    const { refreshDashboardSnapshot } = await import('../src/content/snapshot');
    const res = await refreshDashboardSnapshot();
    expect(res.authenticated).toBe(false);
    expect(res.isGuest).toBe(true);
    expect(data.kmDashboard).toMatchObject({ authenticated: false, isGuest: true });
    expect(mocks.api.mock.calls.some(([path]) => path === '/me/collection?lean=1')).toBe(false);
  });
});
