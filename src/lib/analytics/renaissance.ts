import type { CollectionEntry, Rarity, RarityProgress, RenaissanceSummary } from '../../types/kyara';
import { DEFAULT_SETTINGS, type KyaraSettings } from '../../types/settings';
import { DEFAULT_RECYCLE_VALUES, RARITIES, RARITY_PRICE_FLOORS } from './constants';

export const OFFICIAL_REBIRTH_1_TARGETS: Record<Rarity, number> = {
  C: 1432,
  U: 1432,
  R: 1432,
  E: 505,
  L: 70,
  M: 10
};

export const OFFICIAL_REBIRTH_BOOSTERS_TARGET = 1500;

export const RENOWN_BY_RARITY: Record<Rarity, number> = {
  C: 1,
  U: 2,
  R: 5,
  E: 15,
  L: 50,
  M: 200
};

const REBIRTH_RECYCLE_RARITIES: Rarity[] = ['C', 'U', 'R', 'E'];

type RenaissanceCatalogEntry = { id?: number; characterId?: number; rarity?: string } | null;

export interface RenaissanceExtraContext {
  boostersOpened?: number;
  activeListings?: ReadonlyArray<{ rarity?: string; character?: { rarity?: string } } | null>;
  collection?: ReadonlyArray<CollectionEntry & { character?: { id?: number; rarity?: string } }>;
  recycleMap?: Record<string, number>;
}

const RARITY_REQ_KEYS: Record<Rarity, string[]> = {
  C: ['C', 'commons', 'common'],
  U: ['U', 'uncommons', 'uncommon'],
  R: ['R', 'rares', 'rare'],
  E: ['E', 'epics', 'epic'],
  L: ['L', 'legendaries', 'legendary'],
  M: ['M', 'mythics', 'mythic']
};

/** `/me/renaissance` payload: requirements come as a list, or as a map keyed by rarity on older servers. */
export interface ServerRebirth {
  [key: string]: unknown;
  requirements?: Array<{ key?: unknown; have?: unknown; need?: unknown; ok?: unknown } | null> | Record<string, unknown>;
  targets?: Record<string, unknown>;
  boostersTarget?: unknown;
  renown?: unknown;
}

function findServerRequirement(serverRebirth: ServerRebirth | null | undefined, keys: string[]): { have?: number; need?: number; ok?: boolean } | null {
  const reqs = serverRebirth?.requirements;
  if (Array.isArray(reqs)) {
    const match = reqs.find((item) => item && keys.includes(String(item.key)));
    if (match) {
      return {
        have: Number.isFinite(Number(match.have)) ? Math.max(0, Math.floor(Number(match.have))) : undefined,
        need: Number.isFinite(Number(match.need)) ? Math.max(0, Math.floor(Number(match.need))) : undefined,
        ok: typeof match.ok === 'boolean' ? match.ok : undefined
      };
    }
  }
  return null;
}

function resolveTarget(
  rarity: Rarity,
  total: number,
  settings: Partial<KyaraSettings>,
  serverRebirth: ServerRebirth | null | undefined
): number {
  const customTarget = Number(settings?.renaissanceTargets?.[rarity]);
  if (Number.isFinite(customTarget) && customTarget > 0) {
    const floored = Math.floor(customTarget);
    return total > 0 ? Math.min(total, floored) : floored;
  }

  const arrayReq = findServerRequirement(serverRebirth, RARITY_REQ_KEYS[rarity]);
  if (arrayReq?.need && arrayReq.need > 0) {
    const isHighTier = rarity === 'E' || rarity === 'L' || rarity === 'M';
    if (!isHighTier || total <= 0 || arrayReq.need < total) {
      return total > 0 ? Math.min(total, arrayReq.need) : arrayReq.need;
    }
  }

  const rawServerReq =
    (!Array.isArray(serverRebirth?.requirements) ? serverRebirth?.requirements?.[rarity] : undefined) ??
    serverRebirth?.targets?.[rarity] ??
    serverRebirth?.[rarity];
  if (rawServerReq !== undefined && rawServerReq !== null && rawServerReq !== '') {
    const parsed = Number(rawServerReq);
    if (Number.isFinite(parsed) && parsed > 0) {
      const floored = Math.floor(parsed);
      const isHighTier = rarity === 'E' || rarity === 'L' || rarity === 'M';
      const maxOfficial = OFFICIAL_REBIRTH_1_TARGETS[rarity];
      if (!isHighTier || (floored <= maxOfficial && (total <= 0 || floored < total))) {
        return total > 0 ? Math.min(total, floored) : floored;
      }
    }
  }

  const official = OFFICIAL_REBIRTH_1_TARGETS[rarity];
  return total > 0 ? Math.min(total, official) : official;
}

/** Compute per-rarity and aggregate Renaissance readiness metrics across focus rarities. */
export function computeRenaissanceSummary(
  catalogById: Map<number, RenaissanceCatalogEntry> | Record<number, RenaissanceCatalogEntry>,
  ownedSet: Set<number> | number[],
  settings: Partial<KyaraSettings> = DEFAULT_SETTINGS,
  rarityAvgPrices: Record<string, number> = {},
  serverRebirth: ServerRebirth | null = null,
  extra?: RenaissanceExtraContext
): RenaissanceSummary {
  const ownedIds =
    ownedSet instanceof Set
      ? ownedSet
      : new Set(Array.isArray(ownedSet) ? ownedSet.map(Number).filter(Number.isFinite) : []);

  const ownedByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
  const totalByRarity: Record<Rarity, number> = { C: 0, U: 0, R: 0, E: 0, L: 0, M: 0 };
  const cardRarityById = new Map<number, Rarity>();

  const entries: Iterable<[unknown, RenaissanceCatalogEntry]> =
    catalogById instanceof Map
      ? catalogById.entries()
      : catalogById && typeof catalogById === 'object'
        ? Object.entries(catalogById)
        : [];

  for (const [key, ch] of entries) {
    const r = (ch?.rarity || 'C') as Rarity;
    if (!RARITIES.includes(r)) continue;
    totalByRarity[r] += 1;
    const id = Number(ch?.id ?? ch?.characterId ?? key);
    if (Number.isFinite(id)) {
      cardRarityById.set(id, r);
      if (ownedIds.has(id)) {
        ownedByRarity[r] += 1;
      }
    }
  }

  const byRarity = {} as Record<Rarity, RarityProgress>;
  for (const r of RARITIES) {
    const owned = ownedByRarity[r];
    const total = totalByRarity[r];
    const target = resolveTarget(r, total, settings, serverRebirth);
    const missing = Math.max(0, total - owned);
    const remainingForTarget = Math.max(0, target - owned);
    const pct = total > 0 ? Math.round((owned / total) * 1000) / 10 : 0;
    const targetPct = target > 0 ? Math.min(100, Math.round((owned / target) * 1000) / 10) : 100;
    const floor = RARITY_PRICE_FLOORS[r] || 3;
    const avgPrice = Number(rarityAvgPrices?.[r]) || floor;
    const unitCost = Math.max(floor, Math.round(avgPrice * 0.85));

    byRarity[r] = {
      rarity: r,
      owned,
      total,
      missing,
      target,
      remainingForTarget,
      pct,
      targetPct,
      estimatedCostChakra: remainingForTarget * unitCost
    };
  }

  const rawFocus = Array.isArray(settings?.renaissanceTargetRarities)
    ? settings.renaissanceTargetRarities.filter((r): r is Rarity => RARITIES.includes(r))
    : [];
  const focusRarities: Rarity[] = rawFocus.length > 0 ? Array.from(new Set(rawFocus)) : ['C', 'U', 'R'];

  const priorityRarities = focusRarities
    .filter((r) => byRarity[r].remainingForTarget > 0)
    .sort(
      (a, b) =>
        byRarity[b].remainingForTarget - byRarity[a].remainingForTarget ||
        byRarity[a].targetPct - byRarity[b].targetPct
    );

  const totalOwned = focusRarities.reduce((sum, r) => sum + byRarity[r].owned, 0);
  const totalTarget = focusRarities.reduce((sum, r) => sum + byRarity[r].target, 0);
  const totalRemaining = focusRarities.reduce((sum, r) => sum + byRarity[r].remainingForTarget, 0);
  const overallPct =
    totalTarget > 0
      ? Math.min(100, Math.round(((totalTarget - totalRemaining) / totalTarget) * 1000) / 10)
      : 100;

  const boostersReq = findServerRequirement(serverRebirth, ['boosters']);
  const rawBoostersOpened = Number(boostersReq?.have ?? extra?.boostersOpened ?? 0);
  const boostersOpened = Number.isFinite(rawBoostersOpened) ? Math.max(0, rawBoostersOpened) : 0;
  const rawBoostersTarget = Number(boostersReq?.need ?? serverRebirth?.boostersTarget ?? OFFICIAL_REBIRTH_BOOSTERS_TARGET);
  const boostersTarget = Number.isFinite(rawBoostersTarget) && rawBoostersTarget > 0
    ? Math.max(0, rawBoostersTarget)
    : OFFICIAL_REBIRTH_BOOSTERS_TARGET;

  const activeListings = Array.isArray(extra?.activeListings) ? extra.activeListings : [];
  const blockingListingsCount = activeListings.filter((l) => {
    const r = String(l?.rarity || l?.character?.rarity || 'C') as Rarity;
    return REBIRTH_RECYCLE_RARITIES.includes(r);
  }).length;

  const recycleMap = extra?.recycleMap || {};
  let rebirthPayoutChakra = 0;
  if (Array.isArray(extra?.collection) && extra.collection.length > 0) {
    for (const entry of extra.collection) {
      const cid = Number(entry?.characterId ?? entry?.id ?? entry?.character?.id);
      const r = (entry?.rarity ?? entry?.character?.rarity ?? cardRarityById.get(cid)) as Rarity;
      if (!REBIRTH_RECYCLE_RARITIES.includes(r)) continue;
      const qty =
        entry?.qty !== undefined
          ? Math.max(0, Number(entry.qty) || 0)
          : Math.max(0, Number(entry?.count ?? 1) || 0);
      const unitValue = Number(recycleMap[r] ?? DEFAULT_RECYCLE_VALUES[r] ?? 0);
      rebirthPayoutChakra += qty * unitValue;
    }
  } else {
    for (const r of REBIRTH_RECYCLE_RARITIES) {
      const unitValue = Number(recycleMap[r] ?? DEFAULT_RECYCLE_VALUES[r] ?? 0);
      rebirthPayoutChakra += byRarity[r].owned * unitValue;
    }
  }

  const serverRenown = Number(serverRebirth?.renown);
  const estimatedRenown =
    Number.isFinite(serverRenown) && serverRenown > 0
      ? Math.floor(serverRenown)
      : RARITIES.reduce((sum, r) => sum + byRarity[r].owned * RENOWN_BY_RARITY[r], 0);

  const rarityConditionsMet = RARITIES.filter((r) => byRarity[r].remainingForTarget === 0).length;
  const conditionsTotal = 8;
  const conditionsMet =
    rarityConditionsMet +
    (boostersOpened >= boostersTarget ? 1 : 0) +
    (blockingListingsCount === 0 ? 1 : 0);

  return {
    enabled: Boolean(settings?.renaissanceFocusEnabled),
    focusRarities,
    totalOwned,
    totalTarget,
    overallPct,
    ready: priorityRarities.length === 0,
    byRarity,
    priorityRarities,
    estimatedRemainingCost: focusRarities.reduce((sum, r) => sum + byRarity[r].estimatedCostChakra, 0),
    boostersOpened,
    boostersTarget,
    blockingListingsCount,
    rebirthPayoutChakra,
    estimatedRenown,
    conditionsMet,
    conditionsTotal
  };
}
