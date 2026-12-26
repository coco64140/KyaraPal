import type { Rarity } from './kyara';

export type Language = 'fr' | 'en' | 'es' | 'auto';

export type PricingStrategy =
  | 'recent20_median'
  | 'recent20_avg'
  | 'flash'
  | 'quick'
  | 'balanced'
  | 'max';

/** `adaptive` picks fast/normal/patient per card from its market price. */
export type SellMode = 'adaptive' | 'fast' | 'normal' | 'patient';
export type SellTier = 'fast' | 'normal' | 'patient';

export type KyaraGameId =
  | 'all'
  | 'plus-aime'
  | 'qui-est-ce'
  | 'serie-express'
  | 'blind-test'
  | 'memoire'
  | 'kyara-21'
  | 'main-du-jour'
  | 'main-kyara'
  | 'raid-du-jour'
  | 'raid'
  | 'expedition'
  | 'trois-arcs';

export interface KyaraSettings {
  masterEnabled: boolean;
  autoSellEnabled: boolean;
  autoSellStrategy: PricingStrategy;
  autoSellMode: SellMode;
  autoSellCheapBelow: number;
  autoSellPremiumAbove: number;
  autoSellMinNetOverRecycle: number;
  autoSellDurationHours: number;
  autoSellMedianFloorPct: number;
  autoSellMaxListings: number;
  autoSellVelocityFirst: boolean;
  autoSellCrashProtection: boolean;
  autoSellTurboLiquidity: boolean;
  autoSellTurboMaxNetProfit: number;
  autoSellExpireHours: number;
  autoSellRecycleExpired?: boolean;
  autoSellRepriceDiscountPct?: number;
  wishlistAutoBuyEnabled: boolean;
  speculateHoldSurging: boolean;
  autoRecycleEnabled: boolean;
  autoRecycleRarities: string[];
  autoRecycleKeepCopies: number;
  autoRecycleMaxNetByRarity?: Partial<Record<Rarity, number>>;
  autoBoosterEnabled: boolean;
  autoBoosterStrategy: 'new' | 'ev';
  autoBoosterReserveFree: number;
  autoOpenEnabled?: boolean;
  autoOpenDailyPack?: boolean;
  autoOpenMode?: string;
  autoOpenCustomPackId?: string;
  /** Packs never opened when autoOpenMode is 'except'. */
  autoOpenExcludedPackIds?: string[];
  autoOpenMinBatch?: number;
  autoOpenPitySniper?: boolean;
  autoOpenGoldenSniper?: boolean;
  autoOpenUseBonusPacks?: boolean;
  buyOrderDiscountPct?: number;
  autoMarketEnabled: boolean;
  autoMarketMinMarginPct: number;
  autoMarketMinProfit: number;
  autoMarketReserveChakra: number;
  autoBuyFlipEnabled?: boolean;
  /** Riskier trades on dear cards: at most `tradingMaxStake` chakra each, `tradingMinRate` % of gain, until `tradingDailyMax` is planned for the day. */
  tradingEnabled?: boolean;
  tradingMaxStake?: number;
  tradingMinRate?: number;
  tradingDailyMax?: number;
  autoBuyMissingEnabled?: boolean;
  autoBuyMinChakraReserve?: number;
  autoBuyMissingMaxPrice?: number;
  autoBuyMinDiscountPct?: number;
  autoBuyMinFlipProfit?: number;
  autoBuyMinSales7d?: number;
  autoBuyMaxUnitPrice?: number;
  autoSellRarities?: Rarity[];
  autoSellIncludeL?: boolean;
  autoSellIncludeM?: boolean;
  multiAccountSafeMode?: boolean;
  autoClaimMissionsEnabled: boolean;
  autoClaimMissions?: boolean;
  /** Reminds the player that an Advent door is ready. Its name only keeps saved choices: opening is `autoOpenAdventEnabled`. */
  autoClaimAdventEnabled?: boolean;
  /** Opens the Advent doors. Off until the player ticks it on the home screen. */
  autoOpenAdventEnabled?: boolean;
  autoGamesEnabled?: boolean;
  autoGamesDailyEnabled?: boolean;
  autoGamesSolverOverlay?: boolean;
  autoGamesDedicatedTab?: boolean;
  autoGamesTargetGame?: KyaraGameId;
  antiAfkEnabled: boolean;
  refreshIntervalMinutes: number;
  loopIntervalSec?: number;
  notificationsEnabled: boolean;
  /** Lowest pulled rarity that triggers a notification. */
  notifyMinRarity: Rarity;
  soundEnabled: boolean;
  dryRun: boolean;
  language: Language;
  /** The pilot asks before selling or recycling these rarities. */
  askBeforeSellRarities?: Rarity[];
  askBeforeRecycleRarities?: Rarity[];
  /** The pilot asks before paying more than this for a card. 0 never asks. */
  askBeforeBuyAbove?: number;
  /** Most chakra the pilot spends on purchases in one day. 0 for no limit. */
  dailyBuyBudget?: number;
  /** What the pilot saves and spends chakra for. While set, it buys nothing else. */
  goal?: Goal | null;
  renaissanceFocusEnabled?: boolean;
  renaissanceTargetRarities?: Rarity[];
  renaissanceTargets?: Partial<Record<Rarity, number>>;
  batchBuyDefaultMaxPrice?: Partial<Record<Rarity, number>>;
}

export type Goal =
  | { kind: 'series'; series: string }
  | { kind: 'renaissance' }
  | { kind: 'chakra'; amount: number }
  /** `budget`: the most the player pays for the card. */
  | { kind: 'card'; characterId: number; name: string; budget: number };

/** Goals the pilot saves for: buying to resell goes on meanwhile, since it earns chakra. */
export const isSavingGoal = (goal: Goal | null | undefined): boolean => goal?.kind === 'chakra' || goal?.kind === 'card';

const VALID_RARITIES: Rarity[] = ['C', 'U', 'R', 'E', 'L', 'M'];
const AUTO_RECYCLE_THRESHOLD_RARITIES: Rarity[] = ['C', 'U', 'R', 'E'];

export const DEFAULT_SETTINGS: KyaraSettings = {
  masterEnabled: true,
  autoSellEnabled: true,
  autoSellStrategy: 'recent20_median',
  autoSellMode: 'adaptive',
  autoSellCheapBelow: 12,
  autoSellPremiumAbove: 60,
  autoSellMinNetOverRecycle: 2,
  autoSellDurationHours: 12,
  autoSellMedianFloorPct: 70,
  autoSellMaxListings: 10,
  autoSellVelocityFirst: true,
  autoSellCrashProtection: true,
  autoSellTurboLiquidity: true,
  autoSellTurboMaxNetProfit: 4,
  autoSellExpireHours: 12,
  autoSellRecycleExpired: true,
  autoSellRepriceDiscountPct: 6,
  wishlistAutoBuyEnabled: false,
  speculateHoldSurging: true,
  autoRecycleEnabled: true,
  autoRecycleRarities: ['C', 'U', 'R'],
  autoRecycleKeepCopies: 1,
  autoRecycleMaxNetByRarity: {},
  autoBoosterEnabled: true,
  autoBoosterStrategy: 'new',
  autoBoosterReserveFree: 0,
  autoOpenEnabled: true,
  autoOpenDailyPack: true,
  autoOpenMode: 'recommended_new',
  autoOpenCustomPackId: '',
  autoOpenExcludedPackIds: [],
  autoOpenMinBatch: 1,
  autoOpenPitySniper: true,
  autoOpenGoldenSniper: true,
  autoOpenUseBonusPacks: false,
  buyOrderDiscountPct: 25,
  autoMarketEnabled: false,
  autoMarketMinMarginPct: 20,
  autoMarketMinProfit: 5,
  autoMarketReserveChakra: 200,
  autoBuyFlipEnabled: false,
  tradingEnabled: false,
  tradingMaxStake: 300,
  tradingMinRate: 25,
  tradingDailyMax: 1000,
  autoBuyMissingEnabled: false,
  autoBuyMinChakraReserve: 200,
  autoSellRarities: ['C', 'U', 'R', 'E'],
  autoSellIncludeL: false,
  autoSellIncludeM: false,
  multiAccountSafeMode: false,
  autoClaimMissionsEnabled: true,
  autoClaimMissions: true,
  autoClaimAdventEnabled: true,
  autoOpenAdventEnabled: false,
  autoGamesEnabled: true,
  autoGamesDailyEnabled: true,
  autoGamesSolverOverlay: true,
  autoGamesDedicatedTab: true,
  autoGamesTargetGame: 'all',
  antiAfkEnabled: true,
  refreshIntervalMinutes: 5,
  loopIntervalSec: 45,
  notificationsEnabled: true,
  notifyMinRarity: 'L',
  soundEnabled: false,
  dryRun: false,
  language: 'fr',
  askBeforeSellRarities: [],
  askBeforeRecycleRarities: [],
  askBeforeBuyAbove: 0,
  dailyBuyBudget: 0,
  goal: null,
  renaissanceFocusEnabled: false,
  renaissanceTargetRarities: ['C', 'U', 'R', 'E'],
  renaissanceTargets: {},
  batchBuyDefaultMaxPrice: { C: 5, U: 6, R: 10, E: 35, L: 140, M: 600 }
};

// Public UI keys are canonical; legacy keys remain synchronized for compatibility.
function normalizeGoal(raw: unknown): Goal | null {
  const goal = (raw || {}) as { kind?: unknown; series?: unknown; amount?: unknown; characterId?: unknown; name?: unknown; budget?: unknown };
  if (goal.kind === 'renaissance') return { kind: 'renaissance' };
  if (goal.kind === 'series' && typeof goal.series === 'string' && goal.series.trim()) return { kind: 'series', series: goal.series.trim() };
  const amount = Math.floor(Number(goal.amount));
  if (goal.kind === 'chakra' && amount > 0) return { kind: 'chakra', amount };
  const [characterId, budget] = [Number(goal.characterId), Math.floor(Number(goal.budget))];
  if (goal.kind === 'card' && Number.isInteger(characterId) && characterId > 0 && budget > 0) {
    return { kind: 'card', characterId, name: String(goal.name || `Carte #${characterId}`), budget };
  }
  return null;
}

/**
 * Settings as the pilot follows them: a goal holds back every other purchase. Saving chakra still allows
 * resale purchases, since they earn some. The stored switches stay untouched and apply again once the goal ends.
 */
export function pilotSettings(raw: Partial<KyaraSettings> = {}): KyaraSettings {
  const s = normalizeSettings(raw);
  if (!s.goal) return s;
  const isSaving = isSavingGoal(s.goal);
  const flips = isSaving && s.autoMarketEnabled;
  return {
    ...s,
    autoMarketEnabled: flips,
    autoBuyFlipEnabled: flips,
    tradingEnabled: isSaving && s.tradingEnabled,
    autoBuyMissingEnabled: false,
    wishlistAutoBuyEnabled: false,
    renaissanceFocusEnabled: s.goal.kind === 'renaissance'
  };
}

export function isMarketBuyEnabled(s: KyaraSettings): boolean {
  return Boolean(
    s.autoBuyFlipEnabled ||
    s.autoMarketEnabled ||
    s.tradingEnabled ||
    s.autoBuyMissingEnabled ||
    s.wishlistAutoBuyEnabled ||
    s.renaissanceFocusEnabled ||
    s.goal?.kind === 'series' ||
    s.goal?.kind === 'card'
  );
}

export function normalizeSettings(raw: Partial<KyaraSettings> = {}): KyaraSettings {
  const settings = { ...DEFAULT_SETTINGS, ...raw };
  if (!VALID_RARITIES.includes(settings.notifyMinRarity)) settings.notifyMinRarity = DEFAULT_SETTINGS.notifyMinRarity;
  settings.autoBoosterEnabled = raw.autoBoosterEnabled ?? raw.autoOpenEnabled ?? DEFAULT_SETTINGS.autoBoosterEnabled;
  settings.autoOpenEnabled = settings.autoBoosterEnabled;
  settings.autoClaimMissionsEnabled = raw.autoClaimMissionsEnabled ?? raw.autoClaimMissions ?? DEFAULT_SETTINGS.autoClaimMissionsEnabled;
  settings.autoClaimMissions = settings.autoClaimMissionsEnabled;
  settings.autoClaimAdventEnabled = raw.autoClaimAdventEnabled !== false;
  settings.autoOpenAdventEnabled = raw.autoOpenAdventEnabled === true;
  settings.autoMarketEnabled = raw.autoMarketEnabled ?? raw.autoBuyFlipEnabled ?? DEFAULT_SETTINGS.autoMarketEnabled;
  settings.autoBuyFlipEnabled = settings.autoMarketEnabled;
  settings.autoBuyMinChakraReserve = raw.autoMarketReserveChakra ?? raw.autoBuyMinChakraReserve ?? DEFAULT_SETTINGS.autoMarketReserveChakra;
  settings.autoMarketReserveChakra = settings.autoBuyMinChakraReserve;
  if (!['adaptive', 'fast', 'normal', 'patient'].includes(settings.autoSellMode)) {
    settings.autoSellMode = DEFAULT_SETTINGS.autoSellMode;
  }
  const cheap = Number(settings.autoSellCheapBelow);
  settings.autoSellCheapBelow = Number.isFinite(cheap) ? Math.max(2, Math.min(500, Math.round(cheap))) : DEFAULT_SETTINGS.autoSellCheapBelow;
  const premium = Number(settings.autoSellPremiumAbove);
  settings.autoSellPremiumAbove = Number.isFinite(premium)
    ? Math.max(settings.autoSellCheapBelow + 1, Math.min(5000, Math.round(premium)))
    : Math.max(settings.autoSellCheapBelow + 1, DEFAULT_SETTINGS.autoSellPremiumAbove);
  if (Array.isArray(settings.autoRecycleRarities)) {
    const list = settings.autoRecycleRarities;
    if (list.length === 2 && list.includes('C') && list.includes('U') && !list.includes('R')) {
      settings.autoRecycleRarities = ['C', 'U', 'R'];
    }
  } else {
    settings.autoRecycleRarities = ['C', 'U', 'R'];
  }
  const rawMaxRecycleNet =
    settings.autoRecycleMaxNetByRarity &&
    typeof settings.autoRecycleMaxNetByRarity === 'object' &&
    !Array.isArray(settings.autoRecycleMaxNetByRarity)
      ? settings.autoRecycleMaxNetByRarity
      : {};
  const cleanMaxRecycleNet: Partial<Record<Rarity, number>> = {};
  for (const r of AUTO_RECYCLE_THRESHOLD_RARITIES) {
    const rawVal = (rawMaxRecycleNet as Record<string, unknown>)[r];
    if (rawVal === undefined || rawVal === null || rawVal === '' || typeof rawVal === 'boolean') continue;
    const val = Number(rawVal);
    if (!Number.isFinite(val) || val <= 0) continue;
    cleanMaxRecycleNet[r] = Math.max(1, Math.min(5000, Math.round(val)));
  }
  settings.autoRecycleMaxNetByRarity = cleanMaxRecycleNet;
  for (const key of ['askBeforeSellRarities', 'askBeforeRecycleRarities'] as const) {
    const list = settings[key];
    settings[key] = Array.isArray(list) ? VALID_RARITIES.filter((r) => list.includes(r)) : [];
  }
  for (const key of ['askBeforeBuyAbove', 'dailyBuyBudget'] as const) {
    settings[key] = Math.max(0, Math.floor(Number(settings[key]) || 0));
  }
  for (const key of ['tradingMaxStake', 'tradingMinRate', 'tradingDailyMax'] as const) {
    settings[key] = Math.max(1, Math.floor(Number(settings[key]) || DEFAULT_SETTINGS[key]!));
  }
  settings.goal = normalizeGoal(settings.goal);
  settings.renaissanceFocusEnabled = Boolean(settings.renaissanceFocusEnabled ?? false);
  const rawFocus = Array.isArray(settings.renaissanceTargetRarities)
    ? settings.renaissanceTargetRarities.filter((r): r is Rarity => VALID_RARITIES.includes(r))
    : [];
  settings.renaissanceTargetRarities = rawFocus.length > 0 ? Array.from(new Set(rawFocus)) : [...(DEFAULT_SETTINGS.renaissanceTargetRarities as Rarity[])];

  const rawTargets =
    settings.renaissanceTargets && typeof settings.renaissanceTargets === 'object' && !Array.isArray(settings.renaissanceTargets)
      ? settings.renaissanceTargets
      : {};
  const cleanTargets: Partial<Record<Rarity, number>> = {};
  for (const r of VALID_RARITIES) {
    const rawVal = (rawTargets as Record<string, unknown>)[r];
    if (rawVal === undefined || rawVal === null || rawVal === '') continue;
    const val = Number(rawVal);
    if (!Number.isFinite(val) || val < 0) continue;
    const floored = Math.floor(val);
    // Drop legacy v2.1 catalog-sized overrides accidentally saved for E/L/M.
    if ((r === 'E' && floored >= 900) || (r === 'L' && floored >= 200) || (r === 'M' && floored >= 150)) {
      continue;
    }
    cleanTargets[r] = floored;
  }
  settings.renaissanceTargets = cleanTargets;

  const rawMaxPrices =
    settings.batchBuyDefaultMaxPrice && typeof settings.batchBuyDefaultMaxPrice === 'object' && !Array.isArray(settings.batchBuyDefaultMaxPrice)
      ? settings.batchBuyDefaultMaxPrice
      : {};
  const isLegacyTightDefaults =
    Number((rawMaxPrices as Partial<Record<Rarity, unknown>>).C) === 3 &&
    Number((rawMaxPrices as Partial<Record<Rarity, unknown>>).U) === 4 &&
    Number((rawMaxPrices as Partial<Record<Rarity, unknown>>).R) === 6 &&
    Number((rawMaxPrices as Partial<Record<Rarity, unknown>>).E) === 18;
  const mergedMaxPrices: Partial<Record<Rarity, number>> = { ...DEFAULT_SETTINGS.batchBuyDefaultMaxPrice };
  if (!isLegacyTightDefaults) {
    for (const r of VALID_RARITIES) {
      const rawVal = (rawMaxPrices as Record<string, unknown>)[r];
      if (rawVal === undefined || rawVal === null || rawVal === '') continue;
      const val = Number(rawVal);
      if (Number.isFinite(val) && val >= 0) {
        mergedMaxPrices[r] = Math.round(val);
      }
    }
  }
  settings.batchBuyDefaultMaxPrice = mergedMaxPrices;
  settings.autoOpenExcludedPackIds = Array.isArray(raw.autoOpenExcludedPackIds)
    ? [...new Set(raw.autoOpenExcludedPackIds.map(String).filter(Boolean))]
    : [];
  settings.autoOpenGoldenSniper = raw.autoOpenGoldenSniper !== false;
  settings.autoOpenUseBonusPacks = Boolean(raw.autoOpenUseBonusPacks ?? false);
  const rawSellRarities: Rarity[] = Array.isArray(raw.autoSellRarities)
    ? Array.from(new Set(raw.autoSellRarities.filter((r): r is Rarity => VALID_RARITIES.includes(r))))
    : ['C', 'U', 'R', 'E'];
  const sellSet = new Set<Rarity>(rawSellRarities);
  if (raw.autoSellIncludeL === true) sellSet.add('L');
  else if (raw.autoSellIncludeL === false && !Array.isArray(raw.autoSellRarities)) sellSet.delete('L');
  else if (raw.autoSellIncludeL === false) sellSet.delete('L');
  if (raw.autoSellIncludeM === true) sellSet.add('M');
  else if (raw.autoSellIncludeM === false) sellSet.delete('M');
  settings.autoSellRarities = VALID_RARITIES.filter((r) => sellSet.has(r));
  settings.autoSellIncludeL = settings.autoSellRarities.includes('L');
  settings.autoSellIncludeM = settings.autoSellRarities.includes('M');
  settings.multiAccountSafeMode = Boolean(raw.multiAccountSafeMode ?? false);
  settings.autoGamesEnabled = raw.autoGamesEnabled !== false;
  settings.autoGamesDailyEnabled = raw.autoGamesDailyEnabled !== false;
  settings.autoGamesSolverOverlay = raw.autoGamesSolverOverlay !== false;
  settings.autoGamesDedicatedTab = raw.autoGamesDedicatedTab !== false;
  const validGames: KyaraGameId[] = [
    'all',
    'plus-aime',
    'qui-est-ce',
    'serie-express',
    'blind-test',
    'memoire',
    'kyara-21',
    'main-du-jour',
    'main-kyara',
    'raid-du-jour',
    'raid',
    'expedition',
    'trois-arcs'
  ];
  settings.autoGamesTargetGame = validGames.includes(raw.autoGamesTargetGame as KyaraGameId)
    ? (raw.autoGamesTargetGame as KyaraGameId)
    : DEFAULT_SETTINGS.autoGamesTargetGame;
  const rawDiscount = settings.buyOrderDiscountPct;
  const parsedDiscount =
    rawDiscount === undefined || rawDiscount === null || (rawDiscount as unknown) === ''
      ? NaN
      : Number(rawDiscount);
  settings.buyOrderDiscountPct = Number.isFinite(parsedDiscount)
    ? Math.max(10, Math.min(60, Math.round(parsedDiscount)))
    : DEFAULT_SETTINGS.buyOrderDiscountPct;
  return settings;
}

export function mergeSettings(current: Partial<KyaraSettings>, patch: Partial<KyaraSettings>): KyaraSettings {
  const synced = { ...patch };
  for (const [canonical, legacy] of [
    ['autoBoosterEnabled', 'autoOpenEnabled'],
    ['autoClaimMissionsEnabled', 'autoClaimMissions'],
    ['autoMarketEnabled', 'autoBuyFlipEnabled'],
    ['autoMarketReserveChakra', 'autoBuyMinChakraReserve']
  ] as const) {
    // Each pair holds the same setting under its old and new name, so the value types match.
    if (patch[canonical] !== undefined) (synced as Record<string, unknown>)[legacy] = patch[canonical];
    else if (patch[legacy] !== undefined) (synced as Record<string, unknown>)[canonical] = patch[legacy];
  }
  if (Array.isArray(patch.autoSellRarities)) {
    const clean = Array.from(new Set(patch.autoSellRarities.filter((r): r is Rarity => VALID_RARITIES.includes(r))));
    synced.autoSellRarities = clean;
    synced.autoSellIncludeL = clean.includes('L');
    synced.autoSellIncludeM = clean.includes('M');
  } else if (patch.autoSellIncludeL !== undefined || patch.autoSellIncludeM !== undefined) {
    const base: Rarity[] = Array.isArray(current.autoSellRarities)
      ? [...current.autoSellRarities]
      : ['C', 'U', 'R', 'E'];
    const next = new Set<Rarity>(base);
    if (patch.autoSellIncludeL === true) next.add('L');
    else if (patch.autoSellIncludeL === false) next.delete('L');
    if (patch.autoSellIncludeM === true) next.add('M');
    else if (patch.autoSellIncludeM === false) next.delete('M');
    synced.autoSellRarities = VALID_RARITIES.filter((r) => next.has(r));
  }
  return normalizeSettings({ ...current, ...synced });
}

/** Returns true if a duplicate of `rarity` is permitted to be auto-sold under `settings`. */
export function isRarityAllowedForAutoSell(
  rarity: Rarity,
  settings?: Partial<KyaraSettings>
): boolean {
  if (rarity === 'L') {
    return (
      settings?.autoSellIncludeL === true ||
      (settings?.autoSellIncludeL !== false &&
        Array.isArray(settings?.autoSellRarities) &&
        settings.autoSellRarities.includes('L'))
    );
  }
  if (rarity === 'M') {
    return (
      settings?.autoSellIncludeM === true ||
      (settings?.autoSellIncludeM !== false &&
        Array.isArray(settings?.autoSellRarities) &&
        settings.autoSellRarities.includes('M'))
    );
  }
  if (Array.isArray(settings?.autoSellRarities)) {
    return settings.autoSellRarities.includes(rarity);
  }
  return true;
}
