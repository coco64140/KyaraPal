import { describe, expect, it } from 'vitest';
import { computeCrossAccountTrades } from '../src/renderer/cross-account-trades';
import type { AccountSnapshot, DesktopDashboard } from '../src/shared/types';

function makeAcc(
  id: string,
  name: string,
  ownedIds: number[],
  duplicates: NonNullable<DesktopDashboard['duplicates']>,
  pinnedCards: number[] = []
): AccountSnapshot {
  return {
    account: { id, name, mode: 'silent', createdAt: 1 },
    settings: { masterEnabled: true },
    dashboard: { authenticated: true, me: { chakra: 1000 }, duplicates, activeListings: [] },
    bestPulls: [],
    journal: [],
    cumulativeStats: null,
    pinnedCards,
    wishlist: [],
    ownedIds,
    url: 'https://kyara.games',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: false
  };
}

describe('computeCrossAccountTrades', () => {
  it('detects direct needs and pairs mutual same-rarity 1-for-1 swaps while ignoring pinned/already-owned cards', () => {
    const accA = makeAcc(
      'a',
      'Compte A',
      [1, 2, 10],
      [
        { characterId: 1, name: 'Itachi', rarity: 'E', spare: 2, referenceMedian: 40 },
        { characterId: 10, name: 'Pinned Gojo', rarity: 'M', spare: 1, referenceMedian: 900 }
      ],
      [10]
    );
    const accB = makeAcc(
      'b',
      'Compte B',
      [3, 4],
      [
        { characterId: 3, name: 'Kakashi', rarity: 'E', spare: 1, referenceMedian: 38 },
        { characterId: 4, name: 'Sakura', rarity: 'R', spare: 1, referenceMedian: 10 }
      ]
    );

    const report = computeCrossAccountTrades([accA, accB]);
    expect(report.syncedAccountsCount).toBe(2);

    // Pinned Gojo must NOT appear; Sakura [R] is a one-way need for A
    expect(report.needs.some((n) => n.card.characterId === 10)).toBe(false);
    expect(report.needs.some((n) => n.fromAccountId === 'b' && n.toAccountId === 'a' && n.card.characterId === 4)).toBe(
      true
    );

    // Mutual swap between Itachi [E] (A -> B) and Kakashi [E] (B -> A)
    expect(report.swaps).toHaveLength(1);
    expect(report.swaps[0]).toMatchObject({
      accountAId: 'a',
      accountBId: 'b',
      rarity: 'E',
      cardFromA: { characterId: 1, name: 'Itachi' },
      cardFromB: { characterId: 3, name: 'Kakashi' }
    });
  });
});
