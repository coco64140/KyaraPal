import { describe, expect, it } from 'vitest';
import type { AccountSnapshot } from '../src/shared/types';
import { listCardAccounts, listCardEvents, parseCardCriteria } from '../src/renderer/card-report';

const snap = (id: string, over: object = {}) =>
  ({ account: { id, name: id }, settings: {}, dashboard: null, journal: [], bestPulls: [], pinnedCards: [], wishlist: [], needsLogin: false, ...over }) as unknown as AccountSnapshot;

describe('listCardAccounts', () => {
  it('tells what each account has of the card', () => {
    const [a, b] = listCardAccounts(7, [
      snap('a', {
        ownedIds: [7, 8], ownedCounts: { 7: 3 }, pinnedCards: [7],
        dashboard: {
          duplicates: [{ characterId: 7, spare: 1, prices: { recommended: 120 } }],
          activeListings: [{ characterId: 7, price: 130 }, { character: { id: 7 }, price: 140 }, { characterId: 8, price: 5 }, {}]
        }
      }),
      snap('b', { ownedIds: [8], wishlist: [{ characterId: 7, budgetChakra: 60, autoBuy: true }], settings: { dryRun: true, wishlistAutoBuyEnabled: true } })
    ]);
    expect(a).toMatchObject({ owned: 3, spare: 1, isPinned: true, listed: [130, 140], suggestedPrice: 120, wish: null, isSimulating: false, buysWishes: false });
    expect(b).toMatchObject({ owned: 0, spare: 0, isPinned: false, listed: [], suggestedPrice: null, wish: { budget: 60, autoBuy: true }, isSimulating: true, buysWishes: true });
  });
});

describe('listCardEvents', () => {
  const HOUR = 3_600_000;

  it('keeps only this card, newest first, and leaves simulations out', () => {
    const events = listCardEvents(7, [
      snap('a', {
        journal: [
          { ts: 5 * HOUR, type: 'sold', message: '', details: { characterId: 7, price: 100 } },
          { ts: 4 * HOUR, type: 'recycle', message: '', details: { characterId: 7, price: 8, qty: 2 } },
          { ts: 3 * HOUR, type: 'buy', message: '', details: { price: 90, qty: 2, cards: [{ characterId: 8, price: 50 }, { characterId: 7, price: 40 }] } },
          { ts: 3 * HOUR, type: 'buy', message: '', details: { characterId: 7, price: 40, dryRun: true } },
          { ts: 3 * HOUR, type: 'buy', message: '', details: { characterId: 8, price: 40 } },
          { ts: 3 * HOUR, type: 'info', message: '', details: { characterId: 7 } },
          { ts: 3 * HOUR, type: 'sold', message: 'Carte vendue : ancienne ligne' }
        ]
      }),
      snap('b', { bestPulls: [{ characterId: 7, pulledAt: 6 * HOUR, packName: 'Pack' }, { characterId: 8, pulledAt: 6 * HOUR }] })
    ]);
    expect(events.map((e) => [e.accountName, e.kind, e.price, e.qty])).toEqual([['b', 'pull', 0, 1], ['a', 'sold', 100, 1], ['a', 'recycle', 8, 2], ['a', 'buy', 40, 1]]);
  });

  it('adds the deals the journal has forgotten, without counting the others twice', () => {
    const events = listCardEvents(7, [
      snap('a', {
        journal: [{ ts: 50 * HOUR, type: 'buy', message: '', details: { characterId: 7, price: 30 } }],
        deals: [
          { id: 'new', characterId: 7, paid: 30, target: 50, at: 50 * HOUR - 900 },
          { id: 'old', characterId: 7, paid: 20, target: 40, at: HOUR, soldAt: 2 * HOUR, soldFor: 45 }
        ]
      })
    ]);
    expect(events.map((e) => [e.kind, e.price])).toEqual([['buy', 30], ['sold', 45], ['buy', 20]]);
  });
});

it('reads rarities and a price range in a search', () => {
  expect(parseCardCriteria('mythique au dessus de 1000')).toEqual({ rarities: ['M'], min: 1000, max: null, words: [] });
  expect(parseCardCriteria('Légendaires sous 1 500 ◆')).toEqual({ rarities: ['L'], min: null, max: 1500, words: [] });
  expect(parseCardCriteria('cartes épiques entre 2k et 500')).toEqual({ rarities: ['E'], min: 500, max: 2000, words: [] });
  expect(parseCardCriteria('gojo peu commune > 1,5k')).toEqual({ rarities: ['U'], min: 1500, max: null, words: ['gojo'] });
  expect(parseCardCriteria('plus de 300 et moins de 800')).toEqual({ rarities: [], min: 300, max: 800, words: [] });
  expect(parseCardCriteria('gojo')).toEqual({ rarities: [], min: null, max: null, words: ['gojo'] });
});
