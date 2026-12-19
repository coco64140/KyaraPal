import { describe, expect, it } from 'vitest';
import { boosterChoice, boosterChoicePatch, applyWishlistOdds, resolveBoosterChoice, type BoosterChoice } from '../src/lib/booster-choice';
import { mergeSettings, normalizeSettings } from '../src/types/settings';
import type { BoosterPack, BoosterRecommendations } from '../src/types/kyara';

const pack = (packId: string, extra: Partial<BoosterPack> = {}) =>
  ({ packId, name: packId, canOpenNow: true, usesFreePacks: true, openableFreeCount: 3, autoOpenableFreeCount: 3, ...extra }) as BoosterPack;
const [daily, a, b, c] = [pack('daily'), pack('a'), pack('b'), pack('c')];
const bonus = pack('bonus', { grantOnly: true, usesFreePacks: false });
const boosters: BoosterRecommendations = {
  all: [daily, a, b, c, bonus], recommendedNew: a, recommendedEv: b, recommendedPity: a, recommendedGolden: a, recommendedRenaissance: c, isPityNear: false
};
const resolve = (choice: BoosterChoice, patch = {}, random = () => 0) =>
  resolveBoosterChoice(boosters, mergeSettings({}, { ...boosterChoicePatch(choice), ...patch }), random);

describe('booster choice', () => {
  it('keeps every choice through the saved settings', () => {
    for (const choice of ['new', 'ev', 'wishlist', 'except', 'random'] as const) {
      expect(boosterChoice(mergeSettings(normalizeSettings({ autoOpenMode: 'custom' }), boosterChoicePatch(choice)))).toBe(choice);
    }
    expect(normalizeSettings({ autoOpenExcludedPackIds: 'x' as never }).autoOpenExcludedPackIds).toEqual([]);
  });

  it('opens the pack with the most hearted cards, then the best chance to draw one', () => {
    const pick = (odds: Parameters<typeof applyWishlistOdds>[1], previous?: BoosterPack[]) => {
      const all = boosters.all.map((p) => ({ ...p }));
      applyWishlistOdds(all, odds, previous);
      return { all, ...resolveBoosterChoice({ ...boosters, all }, mergeSettings({}, boosterChoicePatch('wishlist'))) };
    };
    const most = pick({ daily: { count: 9, chance: 1 }, a: { count: 1, chance: 0.5 }, b: { count: 2, chance: 0.001 }, bonus: { count: 9, chance: 1 } });
    expect(most).toMatchObject({ base: { packId: 'b' }, golden: null, pity: null });
    const tie = pick({ a: { count: 3, chance: 0.0001 }, b: { count: 3, chance: 0.0008 }, c: { count: 3, chance: 0.0024 } });
    expect(tie.base?.packId).toBe('c');
    expect(pick(null, tie.all).base?.packId).toBe('c'); // Kyara did not answer: last known figures
    expect(pick({}).base?.packId).toBe('daily'); // no heart anywhere: same as « Nouvelles cartes »
  });

  it('keeps an imported fixed pack, and falls back once Kyara removes it', () => {
    const imported = (id: string) => resolveBoosterChoice(boosters, normalizeSettings({ autoOpenMode: 'custom', autoOpenCustomPackId: id }));
    expect(imported('c')).toEqual({ base: c, golden: null, pity: null });
    expect(imported('gone').base).toBe(daily);
  });

  it('never leads to an excluded pack, golden and pity included', () => {
    expect(resolve('except', { autoOpenExcludedPackIds: ['a'] })).toEqual({ base: b, golden: null, pity: null });
    expect(resolve('except', { autoOpenExcludedPackIds: ['a', 'c'], renaissanceFocusEnabled: true }).base).toBe(b);
    expect(resolve('except', { autoOpenExcludedPackIds: ['a', 'b', 'c'] }).base).toBeNull();
  });

  it('draws at random among the free packs only, unless bonus packs are allowed', () => {
    expect(resolve('random').base).toBe(a);
    expect(resolve('random', {}, () => 0.99).base).toBe(c);
    expect(resolve('random', { autoOpenUseBonusPacks: true }, () => 0.99).base).toBe(bonus);
  });
});
