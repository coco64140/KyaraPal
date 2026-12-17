import { describe, expect, it } from 'vitest';
import { planCardGoal } from '../src/lib/analytics/card-goal';
import type { Rarity } from '../src/types/kyara';

const rarities: Record<number, Rarity> = { 1: 'C', 2: 'C', 3: 'C', 4: 'C', 10: 'M', 11: 'M' };
const base = { rarityOf: (id: number) => rarities[id], budget: 1_000, freePacks: 0, pity: 0 };

describe('planCardGoal', () => {
  const common = { id: 'std', name: 'Standard', price: 100, usesFreePacks: false, rates: { slots: [{ pct: { C: 100 } }] } };

  it('weighs a pack against the market', () => {
    const input = { ...base, characterId: 1, rarity: 'C' as Rarity, packs: [common], pools: { std: [1, 2, 3, 4] } };
    const cheap = planCardGoal({ ...input, marketPrice: 300 });
    expect(cheap.packs[0]).toMatchObject({ perPack: 0.25, expectedCost: 400, packsInBudget: 10 });
    expect(cheap.packs[0].expectedPacks).toBeCloseTo(4, 2);
    expect(cheap.packs[0].chanceInBudget).toBeCloseTo(1 - 0.75 ** 10, 3);
    expect(cheap.best).toBe('market');
    expect(planCardGoal({ ...input, marketPrice: 500 }).best).toBe('packs');
    expect(planCardGoal({ ...input, marketPrice: null }).best).toBe('packs');
  });

  it('counts the pity for a mythic', () => {
    const pack = { ...common, rates: { slots: [{ pct: { M: 0.1, C: 99.9 } }] } };
    const input = { ...base, characterId: 10, rarity: 'M' as Rarity, packs: [pack], pools: { std: [1, 10, 11] }, marketPrice: null };
    const fresh = planCardGoal(input).packs[0];
    // Without the pity it would take 2000 openings on average.
    expect(fresh.expectedPacks).toBeGreaterThan(250);
    expect(fresh.expectedPacks).toBeLessThan(600);
    const due = planCardGoal({ ...input, pity: 249 }).packs[0];
    expect(due.expectedPacks).toBeLessThan(fresh.expectedPacks);
    expect(planCardGoal({ ...input, pity: 249, budget: 100 }).packs[0].chanceInBudget).toBeCloseTo(0.5, 2);
  });

  it('leaves out packs without the card', () => {
    expect(planCardGoal({ ...base, characterId: 3, rarity: 'C', packs: [common], pools: { std: [1, 2] }, marketPrice: 50 }))
      .toMatchObject({ packs: [], best: 'market' });
  });
});
