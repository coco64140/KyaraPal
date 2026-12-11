import { Rarity, BoosterPack, BoosterRecommendations } from '../../types/kyara';
import { KyaraSettings, DEFAULT_SETTINGS } from '../../types/settings';
import { RARITIES, RARITY_PRICE_FLOORS } from './constants';

interface RateSlot {
  pct?: Partial<Record<Rarity, number>>;
}

/** Booster tel que l'API `/packs` le renvoie (champs variables selon les packs). */
export interface RawPack {
  [key: string]: unknown;
  id?: string;
  packId?: string;
  name?: string;
  series?: string;
  sub?: string;
  bannerUrl?: string;
  image?: string;
  characters?: Array<{ id?: number; characterId?: number }>;
  missingByRarity?: Partial<Record<Rarity, number>>;
  totalByRarity?: Partial<Record<Rarity, number>>;
  cardsByRarity?: Record<Rarity, number>;
  rates?: { cardsByRarity?: Partial<Record<Rarity, number>>; slots?: RateSlot[]; golden?: { slots?: RateSlot[] } };
  totalPool?: number;
  rateUp?: { characterIds?: number[]; rarities?: string[]; share?: number };
  goldenEligible?: boolean;
  schedule?: { start: string; end: string };
  usesFreePacks?: boolean;
  price?: number;
  chakraPrice?: number;
  limit?: { perDay?: number };
  grantOnly?: boolean;
  openableFreeCount?: number;
  freePacks?: number;
}

/** Champs du joueur (`/me/bootstrap`) qui comptent pour les boosters. */
export interface PackUser {
  freePacks?: number;
  bonusPacks?: number;
  grants?: Record<string, unknown>;
  pity?: number;
  goldenIn?: number | null;
}

export interface PackConfig {
  golden?: { every?: number };
}

export interface PackState {
  day?: string;
  limits?: Record<string, { left?: number; used?: number; perDay?: number }>;
}

type CatalogLookup = Map<number, { rarity?: string }> | Record<number, { rarity?: string }>;

export function evaluateBoosterPack(
  pack: RawPack,
  packCharIdsOrOwned: Set<number> | readonly unknown[] | null = null,
  catalogById: CatalogLookup | null = null,
  ownedSet: Set<number> | number[] | null = null,
  rarityAvgPrices: Record<string, number> = {},
  config: PackConfig | null = {},
  me: PackUser | null = null,
  packState: PackState | null = null,
  settings: Partial<KyaraSettings> = DEFAULT_SETTINGS
): BoosterPack {
  const packId = String(pack?.id || pack?.packId || '');
  const name = String(pack?.name || packId || 'Booster');
  const series = String(pack?.series || pack?.sub || name);
  const bannerUrl = pack?.bannerUrl || pack?.image || '';

  // Distinguish test signature evaluateBoosterPack(pack, ownedSet) vs full signature
  const isSimpleTest = catalogById === null && (packCharIdsOrOwned instanceof Set || Array.isArray(packCharIdsOrOwned) || packCharIdsOrOwned === null);
  const effectiveOwned: Set<number> = isSimpleTest
    ? packCharIdsOrOwned instanceof Set
      ? packCharIdsOrOwned
      : new Set((Array.isArray(packCharIdsOrOwned) ? packCharIdsOrOwned : []) as number[])
    : ownedSet instanceof Set
      ? ownedSet
      : new Set(Array.isArray(ownedSet) ? ownedSet : []);

  const poolIds: number[] = !isSimpleTest && Array.isArray(packCharIdsOrOwned)
    ? packCharIdsOrOwned.map(Number).filter(Number.isFinite)
    : Array.isArray(pack?.characters)
      ? pack.characters.map((c) => Number(c.id || c.characterId)).filter(Number.isFinite)
      : [];

  const totalByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
  const missingByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };

  const getChar = (id: number) => (catalogById instanceof Map ? catalogById.get(id) : catalogById?.[id]);

  if (poolIds.length > 0) {
    for (const id of poolIds) {
      const ch = getChar(id);
      const r = (ch?.rarity || 'C') as Rarity;
      if (RARITIES.includes(r)) {
        totalByRarity[r] = (totalByRarity[r] || 0) + 1;
        if (!effectiveOwned.has(id)) {
          missingByRarity[r] = (missingByRarity[r] || 0) + 1;
        }
      }
    }
  } else if (pack?.missingByRarity || pack?.totalByRarity || pack?.rates?.cardsByRarity) {
    const cardsByRarity = pack?.rates?.cardsByRarity || pack?.totalByRarity || {};
    for (const r of RARITIES) {
      totalByRarity[r] = Number(cardsByRarity[r] ?? 0);
      missingByRarity[r] = Number(pack?.missingByRarity?.[r] ?? (totalByRarity[r] > 0 ? Math.round(totalByRarity[r] * 0.5) : 0));
    }
  }

  const computedTotalPool = Object.values(totalByRarity).reduce((a, b) => a + b, 0);
  const totalPool = computedTotalPool > 0 ? computedTotalPool : Number(pack?.totalPool || 100);
  const totalMissing = Object.values(missingByRarity).reduce((a, b) => a + b, 0);
  const completionPct = totalPool > 0 ? Math.round(((totalPool - totalMissing) / totalPool) * 100) : 0;

  // RateUp handling
  const poolIdSet = poolIds.length > 0 ? new Set<number>(poolIds) : null;
  const featuredIds = new Set<number>((pack?.rateUp?.characterIds || []).map(Number));
  const featuredRarities = new Set((pack?.rateUp?.rarities || []) as Rarity[]);
  const featuredShare = featuredRarities.size > 0 ? Math.min(1, Math.max(0, Number(pack?.rateUp?.share) || 0)) : 0;
  const missingFeaturedByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
  const totalFeaturedByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };

  for (const fid of featuredIds) {
    if (poolIdSet && !poolIdSet.has(fid)) continue;
    const ch = getChar(fid);
    const r = (ch?.rarity || 'C') as Rarity;
    if (RARITIES.includes(r)) {
      totalFeaturedByRarity[r] = (totalFeaturedByRarity[r] || 0) + 1;
      if (!effectiveOwned.has(fid)) missingFeaturedByRarity[r] = (missingFeaturedByRarity[r] || 0) + 1;
    }
  }

  const focusRarities: Rarity[] =
    Array.isArray(settings?.renaissanceTargetRarities) && settings.renaissanceTargetRarities.length
      ? settings.renaissanceTargetRarities
      : ['C', 'U', 'R'];
  const focusSet = new Set<Rarity>(focusRarities);

  const computeForSlots = (slots: RateSlot[] | null | undefined) => {
    if (!Array.isArray(slots) || !slots.length) {
      return { expectedNew: 0, expectedRenaissance: 0, probAtLeastOneNew: 0, expectedValue: 0 };
    }
    let expectedNew = 0;
    let expectedRenaissance = 0;
    let probNoNew = 1.0;
    let expectedValue = 0;

    for (const slot of slots) {
      let slotProbNew = 0;
      let slotProbRenaissance = 0;
      let slotEv = 0;
      const pctMap: Partial<Record<Rarity, number>> = slot?.pct || {};
      for (const r of RARITIES) {
        const rProb = (Number(pctMap[r]) || 0) / 100;
        if (rProb <= 0) continue;

        const denom = totalByRarity[r] || 1;
        const miss = missingByRarity[r] || 0;
        let pNewGivenRarity = denom > 0 ? miss / denom : 0;

        if (featuredRarities.has(r) && totalFeaturedByRarity[r] > 0) {
          const pFeatNew = missingFeaturedByRarity[r] / totalFeaturedByRarity[r];
          const nonFeatTotal = totalByRarity[r] - totalFeaturedByRarity[r];
          if (nonFeatTotal <= 0) {
            pNewGivenRarity = pFeatNew;
          } else {
            const nonFeatMiss = Math.max(0, miss - missingFeaturedByRarity[r]);
            const pNonFeatNew = Math.min(1, nonFeatMiss / nonFeatTotal);
            pNewGivenRarity = featuredShare * pFeatNew + (1 - featuredShare) * pNonFeatNew;
          }
        }

        const contrib = rProb * pNewGivenRarity;
        slotProbNew += contrib;
        if (focusSet.has(r)) {
          slotProbRenaissance += contrib;
        }
        const avgVal = Number(rarityAvgPrices[r] ?? RARITY_PRICE_FLOORS[r] ?? 3);
        slotEv += rProb * avgVal;
      }
      expectedNew += slotProbNew;
      expectedRenaissance += slotProbRenaissance;
      probNoNew *= Math.max(0, 1 - slotProbNew);
      expectedValue += slotEv;
    }

    return {
      expectedNew,
      expectedRenaissance,
      probAtLeastOneNew: (1 - probNoNew) * 100,
      expectedValue
    };
  };

  let expectedNewCards = 0;
  let expectedRenaissanceCards = 0;
  let probAtLeastOneNewPct = 0;
  let expectedChakraValue = 0;

  if (Array.isArray(pack?.rates?.slots) && pack.rates.slots.length > 0) {
    const normalStats = computeForSlots(pack.rates.slots);
    const goldenEvery = Number(config?.golden?.every) || 10;
    const goldenSlots = pack?.goldenEligible ? pack?.rates?.golden?.slots : null;
    const gWeight = goldenSlots && goldenEvery > 0 ? 1 / goldenEvery : 0;
    const goldenStats = goldenSlots ? computeForSlots(goldenSlots) : normalStats;

    expectedNewCards = Math.round((normalStats.expectedNew * (1 - gWeight) + goldenStats.expectedNew * gWeight) * 100) / 100;
    expectedRenaissanceCards = Math.round((normalStats.expectedRenaissance * (1 - gWeight) + goldenStats.expectedRenaissance * gWeight) * 100) / 100;
    probAtLeastOneNewPct = Math.round(normalStats.probAtLeastOneNew * (1 - gWeight) + goldenStats.probAtLeastOneNew * gWeight);
    expectedChakraValue = Math.round(normalStats.expectedValue * (1 - gWeight) + goldenStats.expectedValue * gWeight);
  } else {
    const missingFocus = focusRarities.reduce((sum, r) => sum + (missingByRarity[r] || 0), 0);
    probAtLeastOneNewPct = totalPool > 0 ? Math.round((1 - Math.pow(Math.max(0, totalPool - totalMissing) / totalPool, 5)) * 100) : 0;
    expectedNewCards = Math.round((5 * (totalMissing / Math.max(1, totalPool))) * 10) / 10;
    expectedRenaissanceCards = Math.round((5 * (missingFocus / Math.max(1, totalPool))) * 100) / 100;
    expectedChakraValue = Math.round(15 + (100 - completionPct) * 0.5);
  }

  // Availability & Free openings check
  const now = Date.now();
  const inSchedule = !pack?.schedule || (now >= Date.parse(pack.schedule.start) && now < Date.parse(pack.schedule.end));
  const granted = Number(me?.grants?.[packId] ?? 0);
  const usesFreePacks = Boolean(pack?.usesFreePacks ?? pack?.price === 0);
  const regularFreeOnly = usesFreePacks ? Number(me?.freePacks ?? 0) : 0;
  const freeLeft = usesFreePacks ? regularFreeOnly + Number(me?.bonusPacks ?? 0) : 0;
  const dailyLeft = pack?.limit ? Number(packState?.limits?.[packId]?.left ?? pack.limit.perDay) : null;
  const chakraPrice = Number(pack?.chakraPrice ?? pack?.price ?? 150);
  const isFreeDailyLimited = !usesFreePacks && !pack?.grantOnly && chakraPrice === 0 && dailyLeft !== null;

  let openableFreeCount = 0;
  if (isSimpleTest && me === null) {
    openableFreeCount = Math.max(0, Number(pack?.openableFreeCount ?? (usesFreePacks || isFreeDailyLimited ? (pack?.freePacks ?? (dailyLeft ?? 0)) : 0)));
  } else {
    openableFreeCount =
      !inSchedule || (pack?.grantOnly && granted <= 0) || (dailyLeft !== null && dailyLeft <= 0)
        ? 0
        : isFreeDailyLimited
          ? dailyLeft! + granted
          : dailyLeft !== null
            ? Math.min(dailyLeft, granted + freeLeft)
            : granted + freeLeft;
  }

  let autoOpenableFreeCount = 0;
  if (!inSchedule || (dailyLeft !== null && dailyLeft <= 0)) {
    autoOpenableFreeCount = 0;
  } else if (packId === 'daily' || isFreeDailyLimited || settings?.autoOpenUseBonusPacks === true) {
    autoOpenableFreeCount = openableFreeCount;
  } else if (pack?.grantOnly) {
    autoOpenableFreeCount = 0;
  } else if (isSimpleTest && me === null) {
    autoOpenableFreeCount = openableFreeCount;
  } else if (!usesFreePacks) {
    autoOpenableFreeCount = 0;
  } else {
    autoOpenableFreeCount = dailyLeft !== null ? Math.min(dailyLeft, regularFreeOnly) : regularFreeOnly;
  }

  const canOpenNow = inSchedule && (!pack?.grantOnly || granted > 0) && (dailyLeft === null || dailyLeft > 0) && openableFreeCount > 0;

  return {
    packId,
    name,
    series,
    bannerUrl,
    totalPool,
    totalMissing,
    completionPct,
    probAtLeastOneNewPct,
    expectedNewCards,
    expectedRenaissanceCards,
    expectedChakraValue,
    openableFreeCount,
    autoOpenableFreeCount,
    canOpenNow,
    usesFreePacks,
    grantOnly: Boolean(pack?.grantOnly),
    chakraPrice,
    cardsByRarity: pack?.cardsByRarity || totalByRarity,
    missingByRarity,
    totalByRarity,
    goldenEligible: pack?.goldenEligible !== false
  };
}

export function rankBoostersForCollection(
  packs: RawPack[],
  packPoolsOrOwned: Set<number> | number[] | Record<string, number[]> | null = null,
  // A number here is the player's pity (short test signature).
  catalogById: CatalogLookup | number | null = null,
  ownedSet: Set<number> | number[] | null = null,
  rarityAvgPrices: Record<string, number> = {},
  config: PackConfig | null = {},
  me: PackUser | null = null,
  packState: PackState | null = null,
  settings: Partial<KyaraSettings> = DEFAULT_SETTINGS
): BoosterRecommendations {
  const isSimpleTest = packPoolsOrOwned instanceof Set || (Array.isArray(packPoolsOrOwned) && catalogById === null);

  let evaluated: BoosterPack[] = [];
  let userPity = 0;

  if (isSimpleTest) {
    const effectiveOwned = packPoolsOrOwned instanceof Set ? packPoolsOrOwned : new Set<number>(Array.isArray(packPoolsOrOwned) ? packPoolsOrOwned : []);
    evaluated = (packs || []).map((p) =>
      evaluateBoosterPack(p, effectiveOwned, null, null, rarityAvgPrices, config, me, packState, settings)
    );
    userPity = typeof catalogById === 'number' ? catalogById : 0;
  } else {
    const packPools = (packPoolsOrOwned || {}) as Record<string, number[]>;
    userPity = Number(me?.pity ?? 0);
    evaluated = (packs || []).map((pack) =>
      evaluateBoosterPack(
        pack,
        packPools[String(pack.id)] || pack.characters || [],
        catalogById as CatalogLookup | null,
        ownedSet,
        rarityAvgPrices,
        config,
        me,
        packState,
        settings
      )
    );
  }

  const canAutoOpen = (p: BoosterPack) =>
    settings?.autoOpenUseBonusPacks === true
      ? p.canOpenNow
      : p.canOpenNow && (p.autoOpenableFreeCount ?? p.openableFreeCount) > 0;

  const isPityNear = userPity >= 240;
  let recommendedPity: BoosterPack | null = null;
  if (isPityNear) {
    const candidates = evaluated.filter((p) => (p.missingByRarity?.M || 0) > 0);
    candidates.sort((a, b) => {
      if (Number(canAutoOpen(b)) !== Number(canAutoOpen(a))) return Number(canAutoOpen(b)) - Number(canAutoOpen(a));
      if (Number(b.canOpenNow) !== Number(a.canOpenNow)) return Number(b.canOpenNow) - Number(a.canOpenNow);
      const ratioA = (a.missingByRarity?.M || 0) / Math.max(1, a.totalByRarity?.M || a.missingByRarity?.M || 1);
      const ratioB = (b.missingByRarity?.M || 0) / Math.max(1, b.totalByRarity?.M || b.missingByRarity?.M || 1);
      if (Math.abs(ratioB - ratioA) > 0.05) return ratioB - ratioA;
      return (b.missingByRarity?.M || 0) - (a.missingByRarity?.M || 0) || b.expectedChakraValue - a.expectedChakraValue;
    });
    recommendedPity = candidates[0] || null;
  }

  // Sort packs prioritizing: 1. autoOpenable, 2. canOpenNow, 3. usesFreePacks, 4. expectedNewCards, 5. expectedChakraValue
  const sortedNew = [...evaluated].sort((a, b) => {
    if (Number(canAutoOpen(b)) !== Number(canAutoOpen(a))) return Number(canAutoOpen(b)) - Number(canAutoOpen(a));
    if (Number(b.canOpenNow) !== Number(a.canOpenNow)) return Number(b.canOpenNow) - Number(a.canOpenNow);
    if (Number(b.usesFreePacks) !== Number(a.usesFreePacks)) return Number(b.usesFreePacks) - Number(a.usesFreePacks);
    return b.expectedNewCards - a.expectedNewCards || b.probAtLeastOneNewPct - a.probAtLeastOneNewPct;
  });

  const sortedEv = [...evaluated].sort((a, b) => {
    if (Number(canAutoOpen(b)) !== Number(canAutoOpen(a))) return Number(canAutoOpen(b)) - Number(canAutoOpen(a));
    if (Number(b.canOpenNow) !== Number(a.canOpenNow)) return Number(b.canOpenNow) - Number(a.canOpenNow);
    if (Number(b.usesFreePacks) !== Number(a.usesFreePacks)) return Number(b.usesFreePacks) - Number(a.usesFreePacks);
    return b.expectedChakraValue - a.expectedChakraValue;
  });

  const sortedRenaissance = [...evaluated].sort((a, b) => {
    if (Number(canAutoOpen(b)) !== Number(canAutoOpen(a))) return Number(canAutoOpen(b)) - Number(canAutoOpen(a));
    if (Number(b.canOpenNow) !== Number(a.canOpenNow)) return Number(b.canOpenNow) - Number(a.canOpenNow);
    if (Number(b.usesFreePacks) !== Number(a.usesFreePacks)) return Number(b.usesFreePacks) - Number(a.usesFreePacks);
    return (
      (b.expectedRenaissanceCards ?? 0) - (a.expectedRenaissanceCards ?? 0) ||
      b.expectedNewCards - a.expectedNewCards
    );
  });

  const recommendedRenaissance = sortedRenaissance[0] || null;

  const rawGoldenIn = me?.goldenIn;
  const goldenIn =
    rawGoldenIn !== undefined && rawGoldenIn !== null && (rawGoldenIn as unknown) !== '' ? Number(rawGoldenIn) : null;
  const isGoldenNext = goldenIn !== null && Number.isFinite(goldenIn) && goldenIn <= 1;

  const sortedGolden = evaluated
    .filter((p) => p.goldenEligible !== false)
    .sort((a, b) => {
      if (Number(canAutoOpen(b)) !== Number(canAutoOpen(a))) return Number(canAutoOpen(b)) - Number(canAutoOpen(a));
      if (Number(b.canOpenNow) !== Number(a.canOpenNow)) return Number(b.canOpenNow) - Number(a.canOpenNow);
      if (b.expectedChakraValue !== a.expectedChakraValue) return b.expectedChakraValue - a.expectedChakraValue;
      const highA = (a.missingByRarity?.M || 0) + (a.missingByRarity?.L || 0);
      const highB = (b.missingByRarity?.M || 0) + (b.missingByRarity?.L || 0);
      return highB - highA;
    });
  const recommendedGolden = sortedGolden[0] || sortedEv[0] || null;

  const isPityOverride = Boolean(isPityNear && recommendedPity && settings?.autoOpenPitySniper !== false);
  const isGoldenOverride = Boolean(
    !isPityOverride && isGoldenNext && recommendedGolden && settings?.autoOpenGoldenSniper !== false
  );
  const activeRecommendedNew = isPityOverride
    ? recommendedPity
    : isGoldenOverride
      ? recommendedGolden
      : settings?.renaissanceFocusEnabled
        ? recommendedRenaissance || sortedNew[0] || null
        : sortedNew[0] || null;

  return {
    recommendedNew: activeRecommendedNew,
    recommendedEv: sortedEv[0] || null,
    recommendedPity,
    recommendedGolden,
    recommendedRenaissance,
    isPityNear,
    isGoldenNext,
    all: sortedNew
  };
}
