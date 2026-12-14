import { describe, expect, it, vi } from 'vitest';
import type { AccountSnapshot, StoredBestPull } from '../src/shared/types';
import { detectNewRareDrops } from '../src/renderer/DropToastHost';
import { buildCommandItems, filterCommandItems } from '../src/renderer/CommandPalette';

function makeAcc(id: string, name: string, bestPulls: StoredBestPull[]): AccountSnapshot {
  return {
    account: { id, name, mode: 'silent' as const, createdAt: 1 },
    settings: { masterEnabled: true },
    dashboard: { me: { pseudo: `${name}User` } },
    bestPulls,
    journal: [],
    cumulativeStats: null,
    pinnedCards: [],
    wishlist: [],
    ownedIds: [],
    ownedCounts: {},
    url: 'https://kyara.games/',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: false,
    lastError: null
  };
}

describe('Desktop v1.3 UX helpers', () => {
  it('detectNewRareDrops seeds initial drops without re-emitting, ignores C/U/R/E, and emits only genuinely new M/L drops', () => {
    const seen = new Set<string>();
    const initialAccounts = [
      makeAcc('acc-1', 'Main', [
        { characterId: 10, name: 'Old Mythic', rarity: 'M', pulledAt: 1000 },
        { characterId: 11, name: 'Epic Card', rarity: 'E', pulledAt: 1100 }
      ])
    ];

    const initialSeed = detectNewRareDrops(initialAccounts, seen);
    expect(initialSeed).toHaveLength(1);

    // Repeated poll with same items emits nothing
    expect(detectNewRareDrops(initialAccounts, seen)).toHaveLength(0);

    // New Mythic + Common + Epic arrive -> only the new Mythic is returned
    const updatedAccounts = [
      makeAcc('acc-1', 'Main', [
        { characterId: 20, name: 'Gojo Satoru', rarity: 'M', pulledAt: 2000, pullId: 'p-new', medianPrice: 3100 },
        { characterId: 21, name: 'Common', rarity: 'C', pulledAt: 2000 },
        { characterId: 22, name: 'Epic', rarity: 'E', pulledAt: 2000 },
        { characterId: 10, name: 'Old Mythic', rarity: 'M', pulledAt: 1000 }
      ])
    ];
    const fresh = detectNewRareDrops(updatedAccounts, seen);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].card.name).toBe('Gojo Satoru');
    expect(fresh[0].rarity).toBe('M');
    expect(fresh[0].card.medianPrice).toBe(3100);

    // Manual booster pulls must never pop a spoiler toast while still marking seen
    const withManual = [
      makeAcc('acc-1', 'Main', [
        { characterId: 21, name: 'Prestige Mythic', rarity: 'M', pulledAt: 3000, pullId: 'p-man', isManual: true },
        { characterId: 20, name: 'Gojo Satoru', rarity: 'M', pulledAt: 2000, pullId: 'p-new', medianPrice: 3100 }
      ])
    ];
    expect(detectNewRareDrops(withManual, seen)).toHaveLength(0);
  });

  it('filterCommandItems searches across accents, categories, accounts, and rare cards', () => {
    const items = buildCommandItems({
      accounts: [
        makeAcc('acc-1', 'Principal', []),
        makeAcc('acc-2', 'Smurf', [])
      ],
      rareGallery: [
        { characterId: 1, name: 'Yuuta Okkotsu', rarity: 'M', medianPrice: 3650, packName: 'Shōnen Mix', series: 'Jujutsu Kaisen', accountName: 'Principal' },
        { characterId: 2, name: 'Tengen Uzui', rarity: 'L', medianPrice: 1390, packName: 'Shōnen', series: 'Demon Slayer', accountName: 'Smurf' }
      ],
      activeCount: 2,
      soundEnabled: true,
      onNavigateTab: vi.fn(),
      onToggleMiniMode: vi.fn(),
      onToggleAllActive: vi.fn(),
      onRunAutoTrades: vi.fn(),
      onOpenPreferences: vi.fn(),
      onOpenDiscord: vi.fn(),
      onOpenLot: vi.fn(),
      onAddAccount: vi.fn(),
      onCheckUpdates: vi.fn(),
      onToggleSound: vi.fn(),
      onConnectAccount: vi.fn(),
      onOpenAccountSettings: vi.fn(),
      onRefreshAccount: vi.fn(),
      onInspectCard: vi.fn()
    });

    // Accent-insensitive search for "Économie"
    const eco = filterCommandItems(items, 'economie');
    expect(eco.some((i) => i.id === 'nav-economy')).toBe(true);

    // Search for rare card by series/name
    const cardRes = filterCommandItems(items, 'jujutsu yuuta');
    expect(cardRes[0].title).toBe('Yuuta Okkotsu');

    // Search for specific account action
    const smurf = filterCommandItems(items, 'smurf reglages');
    expect(smurf.some((i) => i.id === 'acc-cfg-acc-2')).toBe(true);
  });
});
