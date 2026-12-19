import type { BoosterPack, BoosterRecommendations } from '../types/kyara';
import type { KyaraSettings } from '../types/settings';

export type BoosterChoice = 'new' | 'ev' | 'wishlist' | 'except' | 'random';

export const BOOSTER_CHOICES: Array<[BoosterChoice, string]> = [
  ['new', 'Nouvelles cartes'],
  ['ev', 'Plus de chakra'],
  ['wishlist', 'Mes envies'],
  ['random', 'Au hasard'],
  ['except', 'Tout sauf…']
];

export const BOOSTER_CHOICE_HINTS: Record<BoosterChoice, string> = {
  new: 'Celui qui a le plus de chances de te donner une carte que tu n\'as pas. Avec la renaissance activée, le pilote suit ses cartes en priorité.',
  ev: 'Celui dont les cartes valent le plus. Avec la renaissance activée, le pilote suit ses cartes en priorité.',
  wishlist: 'Celui qui contient le plus de cartes de tes envies Kyara (celles avec un cœur). À égalité, celui qui a le plus de chances d\'en donner une. Si aucun n\'en contient, le pilote suit « Nouvelles cartes ».',
  random: 'Un booster tiré au sort à chaque ouverture ou lot.',
  except: 'Comme « Nouvelles cartes », sans jamais ouvrir ceux que tu coches.'
};

type ChoiceSettings = Pick<
  KyaraSettings,
  'autoBoosterStrategy' | 'autoOpenMode' | 'autoOpenCustomPackId' | 'autoOpenExcludedPackIds' | 'autoOpenUseBonusPacks' | 'renaissanceFocusEnabled'
>;

export function boosterChoice(s: Pick<KyaraSettings, 'autoBoosterStrategy' | 'autoOpenMode'>): BoosterChoice {
  if (s.autoOpenMode === 'wishlist' || s.autoOpenMode === 'except' || s.autoOpenMode === 'random') return s.autoOpenMode;
  return s.autoBoosterStrategy === 'ev' || s.autoOpenMode === 'recommended_ev' ? 'ev' : 'new';
}

export function boosterChoicePatch(choice: BoosterChoice): Partial<KyaraSettings> {
  return {
    autoBoosterStrategy: choice === 'ev' ? 'ev' : 'new',
    autoOpenMode: choice === 'new' || choice === 'ev' ? `recommended_${choice}` : choice
  };
}

/** The packs a player can pick from. The daily pack has its own setting. */
export const choosablePacks = (boosters: Pick<BoosterRecommendations, 'all'> | null | undefined): BoosterPack[] =>
  (boosters?.all || []).filter((p) => p.packId !== 'daily');

/** `/me/wishlist/odds`: for each pack id, how many hearted cards it holds and the chance to draw one. */
export type WishlistOdds = Record<string, { count?: number; chance?: number } | undefined>;

/** Notes Kyara's own figures on each pack. Without an answer, keeps those of the previous sync. */
export function applyWishlistOdds(packs: BoosterPack[], odds: WishlistOdds | null, previous: BoosterPack[] = []): void {
  for (const p of packs) {
    const old = previous.find((q) => q.packId === p.packId);
    p.wishlistCards = odds ? Number(odds[p.packId]?.count) || 0 : old?.wishlistCards;
    p.wishlistChance = odds ? Number(odds[p.packId]?.chance) || 0 : old?.wishlistChance;
  }
}

/** The pack the player's choice leads to, and the golden and pity packs allowed to replace it. */
export function resolveBoosterChoice(
  boosters: BoosterRecommendations,
  s: ChoiceSettings,
  random: () => number = Math.random
): { base: BoosterPack | null; golden: BoosterPack | null; pity: BoosterPack | null } {
  const choice = boosterChoice(s);
  const packs = choosablePacks(boosters);
  const openable = packs.filter(
    (p) => p.canOpenNow && (s.autoOpenUseBonusPacks === true || (!p.grantOnly && p.usesFreePacks && (p.autoOpenableFreeCount ?? 1) > 0))
  );
  // One fixed pack: only set by an imported configuration.
  if (s.autoOpenMode === 'custom') {
    const wanted = packs.find((p) => p.packId === s.autoOpenCustomPackId);
    if (wanted) return { base: wanted, golden: null, pity: null };
  }
  if (choice === 'wishlist') {
    // General packs hold every card, so counts are often equal: the chance to draw one then decides.
    const [best] = openable.filter((p) => (p.wishlistCards ?? 0) > 0).sort((a, b) => b.wishlistCards! - a.wishlistCards! || (b.wishlistChance ?? 0) - (a.wishlistChance ?? 0));
    if (best) return { base: best, golden: null, pity: null };
  }
  if (choice === 'random') {
    return { base: openable[Math.floor(random() * openable.length)] || null, golden: null, pity: null };
  }
  const golden = boosters.recommendedGolden || null;
  const pity = boosters.recommendedPity || null;
  if (choice === 'except') {
    const excluded = new Set(s.autoOpenExcludedPackIds || []);
    const allowed = (p: BoosterPack | null | undefined) => (p && !excluded.has(p.packId) ? p : null);
    const base = (s.renaissanceFocusEnabled && allowed(boosters.recommendedRenaissance)) || openable.find(allowed) || null;
    return { base, golden: base && allowed(golden), pity: base && allowed(pity) };
  }
  const base = s.renaissanceFocusEnabled
    ? boosters.recommendedRenaissance || boosters.all?.[0] || boosters.recommendedNew
    : choice === 'ev'
      ? boosters.recommendedEv
      : boosters.all?.[0] || boosters.recommendedNew;
  return { base, golden, pity };
}
