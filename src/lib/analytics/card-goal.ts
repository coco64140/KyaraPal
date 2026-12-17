import type { Rarity } from '../../types/kyara';
import type { RawPack } from './boosters';

/** Kyara gives a mythic at the latest on this opening since the last one. */
export const PITY_CAP = 250;
/** Past this many openings the card is out of reach by boosters. */
const MAX_PACKS = 20_000;

export interface PackRoute {
  packId: string;
  name: string;
  /** Chakra for one opening, 0 when it takes a free pack. */
  price: number;
  usesFreePacks: boolean;
  /** Chance that one opening gives the card. */
  perPack: number;
  /** Openings needed on average, pity included. */
  expectedPacks: number;
  /** Chakra spent on average: 0 for free packs. */
  expectedCost: number;
  /** Chance of getting it within the budget, or within the free packs held. */
  chanceInBudget: number;
  /** Openings that budget pays for. */
  packsInBudget: number;
}

export interface CardGoalPlan {
  characterId: number;
  rarity: Rarity;
  /** Cheapest fixed-price listing, null when none. */
  marketPrice: number | null;
  /** Paid packs first, cheapest on average, then free ones, likeliest first. */
  packs: PackRoute[];
  /** What costs the least chakra on average now: free packs are a last resort, since they come slowly. */
  best: 'market' | 'packs' | null;
}

export interface CardGoal {
  plan: CardGoalPlan;
  name: string;
  chakra: number;
  /** Cheapest listing of the card by someone else. */
  listing: { id: string; price: number } | null;
  isOwned: boolean;
}

export interface CardGoalResult {
  isFound: boolean;
  spent: number;
  opened: number;
  /** Why it stopped short. */
  stop?: string;
}

type Slot = { pct?: Partial<Record<Rarity, number>> };

/** Share of the card among the cards of its rarity that a slot can give, with a rate-up. */
function shareInRarity(pack: RawPack, pool: number[], rarityOf: (id: number) => Rarity | undefined, id: number, rarity: Rarity): number {
  const same = pool.filter((c) => rarityOf(c) === rarity);
  if (!same.includes(id)) return 0;
  const featured = new Set((pack.rateUp?.characterIds || []).map(Number).filter((c) => same.includes(c)));
  const share = (pack.rateUp?.rarities || []).includes(rarity) ? Math.min(1, Math.max(0, Number(pack.rateUp?.share) || 0)) : 0;
  if (!share || !featured.size) return 1 / same.length;
  const others = same.length - featured.size;
  if (featured.has(id)) return others > 0 ? share / featured.size : 1 / featured.size;
  return (1 - share) / others;
}

/** Chance that one opening gives at least one card matching `chance`, over the pack's slots. */
function packChance(slots: Slot[] | undefined, chance: (pct: Partial<Record<Rarity, number>>) => number): number {
  if (!Array.isArray(slots) || !slots.length) return 0;
  return 1 - slots.reduce((miss, s) => miss * (1 - Math.min(1, chance(s.pct || {}))), 1);
}

/**
 * Openings until the card comes, as a walk over the pity counter: a mythic resets it, and the 250th opening
 * without one gives a mythic. `forced` is the chance that this mythic is the card.
 * Returns the chance of not having it after each opening.
 */
function missCurve(perPack: number, mythicPerPack: number, forced: number, pity: number | null, limit: number): number[] {
  const curve: number[] = [];
  if (pity === null) {
    for (let n = 1, miss = 1; n <= limit && miss > 1e-4; n++) curve.push((miss *= 1 - perPack));
    return curve;
  }
  // Chance of still waiting, by openings since the last mythic.
  let wait = new Array<number>(PITY_CAP).fill(0);
  wait[Math.min(PITY_CAP - 1, Math.max(0, pity))] = 1;
  for (let n = 1; n <= limit; n++) {
    const next = new Array<number>(PITY_CAP).fill(0);
    for (let k = 0; k < PITY_CAP; k++) {
      const w = wait[k];
      if (!w) continue;
      if (k === PITY_CAP - 1) {
        next[0] += w * (1 - forced);
        continue;
      }
      next[0] += w * Math.max(0, mythicPerPack - perPack);
      next[k + 1] += w * (1 - mythicPerPack);
    }
    wait = next;
    const miss = wait.reduce((a, b) => a + b, 0);
    curve.push(miss);
    if (miss < 1e-4) break;
  }
  return curve;
}

export function planCardGoal(input: {
  characterId: number;
  rarity: Rarity;
  packs: RawPack[];
  pools: Record<string, number[]>;
  rarityOf: (id: number) => Rarity | undefined;
  marketPrice: number | null;
  budget: number;
  freePacks: number;
  pity: number;
  goldenEvery?: number;
}): CardGoalPlan {
  const { characterId: id, rarity } = input;
  const goldenWeight = 1 / (Number(input.goldenEvery) || 10);
  const routes: PackRoute[] = [];
  for (const pack of input.packs) {
    const packId = String(pack.id || pack.packId || '');
    const pool = (input.pools[packId] || (pack.characters || []).map((c) => Number(c.id ?? c.characterId))).map(Number);
    const share = shareInRarity(pack, pool, input.rarityOf, id, rarity);
    if (!share || pack.grantOnly) continue;
    const card = (pct: Partial<Record<Rarity, number>>) => ((Number(pct[rarity]) || 0) / 100) * share;
    const mythic = (pct: Partial<Record<Rarity, number>>) => (Number(pct.M) || 0) / 100;
    const golden = pack.goldenEligible ? pack.rates?.golden?.slots : null;
    const mix = (f: (pct: Partial<Record<Rarity, number>>) => number) =>
      golden ? packChance(pack.rates?.slots, f) * (1 - goldenWeight) + packChance(golden, f) * goldenWeight : packChance(pack.rates?.slots, f);
    const perPack = mix(card);
    if (perPack <= 0) continue;
    const usesFreePacks = Boolean(pack.usesFreePacks ?? pack.price === 0);
    const price = usesFreePacks ? 0 : Math.max(0, Number(pack.chakraPrice ?? pack.price) || 0);
    const curve = missCurve(perPack, mix(mythic), share, rarity === 'M' ? input.pity : null, MAX_PACKS);
    // Sum of the chances of still waiting before each opening.
    const expectedPacks = curve.length >= MAX_PACKS ? Infinity : 1 + curve.reduce((a, b) => a + b, 0);
    const packsInBudget = usesFreePacks ? input.freePacks : price > 0 ? Math.floor(input.budget / price) : 0;
    const chanceInBudget = packsInBudget > 0 ? 1 - (curve[Math.min(packsInBudget, curve.length) - 1] ?? 0) : 0;
    routes.push({
      packId, name: String(pack.name || packId), price, usesFreePacks, perPack, expectedPacks,
      expectedCost: Math.round(expectedPacks * price), chanceInBudget, packsInBudget
    });
  }
  // Paid packs by average cost, then free ones by chance.
  routes.sort((a, b) => Number(a.usesFreePacks) - Number(b.usesFreePacks) || (a.usesFreePacks ? b.perPack - a.perPack : a.expectedCost - b.expectedCost));
  const paid = routes.find((r) => !r.usesFreePacks);
  const best = input.marketPrice !== null && (!paid || input.marketPrice <= paid.expectedCost) ? 'market' : routes.length ? 'packs' : null;
  return { characterId: id, rarity, marketPrice: input.marketPrice, packs: routes, best };
}
