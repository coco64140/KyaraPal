import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome } from './chrome';
import { computeLiveMarketDepth } from '../src/lib/analytics/market-depth';
import { evaluateDeal } from '../src/lib/analytics/deals';
import { DEFAULT_SETTINGS } from '../src/types/settings';

describe('Multi-Account Synergy hooks (Extension core)', () => {
  beforeEach(() => {
    vi.resetModules();
    mockChrome();
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).__kmDesktopHub;
    vi.unstubAllGlobals();
  });

  it('ignores isSisterAccount listings in computeLiveMarketDepth and evaluateDeal', () => {
    const depth = computeLiveMarketDepth(
      [
        { price: 10, isMine: false, isSisterAccount: true, status: 'active' },
        { price: 25, isMine: false, isSisterAccount: false, status: 'active' },
        { price: 30, isMine: false, isSisterAccount: false, status: 'active' }
      ],
      40
    );
    expect(depth.count).toBe(2);
    expect(depth.lowestFixed).toBe(25);

    const deal = evaluateDeal(
      {
        id: 'sister-1',
        status: 'active',
        isMine: false,
        isSisterAccount: true,
        type: 'fixed',
        price: 10,
        character: { id: 500, name: 'Itachi', rarity: 'E' }
      },
      { median7d: 50, sales7d: 8 },
      new Set(),
      DEFAULT_SETTINGS
    );
    expect(deal).toBeNull();
  });

  it('returns shared cache hit from __kmDesktopHub in kyaraApi without calling fetch', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const getSharedCache = vi.fn().mockResolvedValue({ hit: true, data: { items: [{ id: 'cached-1' }] } });
    const putSharedCache = vi.fn();
    (globalThis as unknown as Record<string, unknown>).__kmDesktopHub = { getSharedCache, putSharedCache };

    const { kyaraApi } = await import('../src/content/api');
    const res = await kyaraApi('/market/listings?sort=newest&pageSize=50&page=1', { auth: true });

    expect(res).toEqual({ items: [{ id: 'cached-1' }] });
    expect(getSharedCache).toHaveBeenCalledTimes(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
