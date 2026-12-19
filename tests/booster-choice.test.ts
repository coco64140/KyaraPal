import { describe, expect, it } from 'vitest';
import { boosterChoice, boosterChoicePatch, resolveBoosterChoice, type BoosterChoice } from '../src/lib/booster-choice';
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
    for (const choice of ['new', 'ev', 'custom', 'except', 'random'] as const) {
      expect(boosterChoice(mergeSettings(normalizeSettings({ autoOpenMode: 'custom' }), boosterChoicePatch(choice)))).toBe(choice);
    }
    expect(normalizeSettings({ autoOpenExcludedPackIds: 'x' as never }).autoOpenExcludedPackIds).toEqual([]);
  });

  it('always opens the favourite, even for the golden booster, and falls back once Kyara removes it', () => {
    expect(resolve('custom', { autoOpenCustomPackId: 'c' })).toEqual({ base: c, golden: null, pity: null });
    expect(resolve('custom', { autoOpenCustomPackId: 'gone' }).base).toBe(daily);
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
