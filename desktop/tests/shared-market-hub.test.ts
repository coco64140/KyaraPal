import { describe, expect, it } from 'vitest';
import {
  annotateListingsForAccount,
  getCacheTtlForPath,
  SharedMarketHub
} from '../src/main/shared-market-hub';

describe('SharedMarketHub', () => {
  it('assigns expected TTLs only to shared market and catalog endpoints', () => {
    expect(getCacheTtlForPath('/characters')).toBeGreaterThan(0);
    expect(getCacheTtlForPath('/packs/std/characters')).toBeGreaterThan(0);
    expect(getCacheTtlForPath('/market/prices/42')).toBeGreaterThan(0);
    expect(getCacheTtlForPath('/market/listings?sort=newest')).toBeGreaterThan(0);
    expect(getCacheTtlForPath('/me/collection?lean=1')).toBe(0);
    expect(getCacheTtlForPath('/me/bootstrap')).toBe(0);
  });

  it('shares cached listings across accounts and tags isMine vs isSisterAccount accurately', () => {
    const store = {
      getAccounts: () => [
        { id: 'acc-1', name: 'Main', mode: 'silent' as const, createdAt: 1 },
        { id: 'acc-2', name: 'Alt', mode: 'silent' as const, createdAt: 2 }
      ],
      storageGet: (accId: string) => ({
        kmDashboard: {
          me: { id: accId === 'acc-1' ? 101 : 202, pseudo: accId === 'acc-1' ? 'Etienne' : 'KyaraAlt' },
          activeListings: accId === 'acc-1' ? [{ id: 'L1' }] : [{ id: 'L2' }]
        }
      })
    };

    const hub = new SharedMarketHub(store);
    const path = '/market/listings?type=fixed&sort=price_asc';
    const now = 1_000_000;

    expect(hub.get('acc-1', path, now)).toEqual({ hit: false });

    const putRes = hub.put(
      'acc-1',
      path,
      {
        items: [
          { id: 'L1', price: 15, isMine: true },
          { id: 'L2', price: 12, sellerId: 202, isMine: false },
          { id: 'L3', price: 18, sellerId: 999, isMine: false }
        ]
      },
      now
    );

    const putItems = (putRes.data as { items: Array<{ isSisterAccount?: boolean }> }).items;
    expect(putItems).toMatchObject([
      { id: 'L1', price: 15, isMine: true },
      { id: 'L2', price: 12, sellerId: 202, isMine: false, isSisterAccount: true },
      { id: 'L3', price: 18, sellerId: 999, isMine: false }
    ]);
    expect(Boolean(putItems[0].isSisterAccount)).toBe(false);
    expect(Boolean(putItems[2].isSisterAccount)).toBe(false);

    // When acc-2 reads the cached response 1s later, L2 isMine and L1 isSisterAccount!
    const hit2 = hub.get('acc-2', path, now + 1000);
    expect(hit2.hit).toBe(true);
    const hitItems = (hit2.data as { items: Array<{ isSisterAccount?: boolean }> }).items;
    expect(hitItems).toMatchObject([
      { id: 'L1', price: 15, isMine: false, isSisterAccount: true },
      { id: 'L2', price: 12, sellerId: 202, isMine: true, isSisterAccount: false },
      { id: 'L3', price: 18, sellerId: 999, isMine: false }
    ]);
    expect(Boolean(hitItems[2].isSisterAccount)).toBe(false);

    const stats = hub.getStats(now + 1000);
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.sisterListingsTracked).toBe(2);
    expect(stats.selfUndercutPrevented).toBe(2);

    // Direct helper sanity check
    const rawAnn = annotateListingsForAccount([{ id: 'L1' }], 'acc-2', [
      { accountId: 'acc-1', listingIds: new Set(['L1']) },
      { accountId: 'acc-2', listingIds: new Set(['L2']) }
    ]);
    expect(rawAnn.sisterTaggedCount).toBe(1);
  });
});
