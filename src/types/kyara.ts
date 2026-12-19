export type Rarity = 'C' | 'U' | 'R' | 'E' | 'L' | 'M';

export interface Card {
  id?: number | string;
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  count?: number;
  recycleValue?: number;
}

/** Carte achetée pour être revendue alors qu'un exemplaire était déjà possédé (`qty` achats en attente de revente). */
export interface Flip {
  qty: number;
  paid: number;
  target: number;
  at: number;
  /** Frais des annonces restées sans acheteur. */
  fees?: number;
  /** Parmi `qty`, exemplaires choisis par le joueur pour être revendus, même s'il n'en reste aucun autre. */
  investQty?: number;
}

/** Achat fait pour revendre, gardé avec sa vente dans `kmDeals` (le plus récent en premier). */
export interface ResaleDeal {
  id: string;
  characterId: number;
  name: string;
  rarity?: Rarity;
  paid: number;
  target: number;
  at: number;
  soldAt?: number;
  soldFor?: number;
  /** Trade risqué. */
  isRisky?: boolean;
  /** Offre choisie par le joueur : elle est revendue même si c'est le seul exemplaire. */
  isInvest?: boolean;
  /** Exemplaire mis en vente dont le doublon n'a pas pu être racheté (`paid` vaut 0). */
  isLone?: boolean;
  /** Frais des annonces restées sans acheteur, avant celle qui a vendu la carte. */
  fees?: number;
}

/** Ligne de `/me/collection` (champs variables selon la route). */
export interface CollectionEntry {
  [key: string]: unknown;
  characterId?: number;
  id?: number;
  qty?: number;
  count?: number;
  quantity?: number;
  listable?: number | null;
  recyclable?: number | null;
  locked?: number;
  lockedQty?: number;
  pinned?: boolean;
  sellBlock?: unknown;
  resaleLocked?: boolean | number;
  resaleUntil?: string;
  /** Ajouté par KyaraPal, absent des réponses de Kyara. */
  flip?: Flip;
  name?: string;
  rarity?: string;
  series?: string;
}

/** Annonce du marché telle que l'API la renvoie (champs variables selon la route). */
export interface ApiListing {
  [key: string]: unknown;
  id?: string | number;
  characterId?: number;
  character?: { id?: number; name?: string; rarity?: string; series?: string; [key: string]: unknown };
  type?: string;
  price?: number;
  buyoutPrice?: number;
  qty?: number;
  status?: string;
  createdAt?: string;
  endsAt?: string;
  rarity?: string;
  name?: string;
  isMine?: boolean;
  isSisterAccount?: boolean;
  prices?: { median24h?: unknown; median1d?: unknown; median7d?: unknown; median30d?: unknown; lastPrice?: unknown; sales7d?: unknown };
}

export interface DuplicateCard {
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  owned: number;
  spare: number;
  recyclableSpare?: number;
  recycleValue: number;
  referenceMedian: number | null;
  lowestFixed: number | null;
  highestFixed: number | null;
  sales7d: number;
  sales12h?: number;
  isSurging?: boolean;
  trendPct?: number;
  verdict: 'VENDRE' | 'RECYCLER' | 'CONSERVER' | 'PROTÉGÉ';
  verdictReason: string;
  pinned?: boolean;
  canAutoSell?: boolean;
  canAutoRecycle?: boolean;
  sellTier?: 'fast' | 'normal' | 'patient';
  sellProfile?: import('../lib/analytics/sell-profile').SellProfile;
  score?: number;
  isSlowMover?: boolean;
  hourlyExpectedChakra?: number;
  flip?: Flip;
  isCrash?: boolean;
  crashDiscountPct?: number;
  liveMedian20?: number | null;
  liveAvg20?: number | null;
  prices?: {
    recommended: number;
    undercut: number;
    median: number;
    minSafe: number;
    quick?: number;
    recent20Median?: number;
    recent20Avg?: number;
    flash?: number;
    balanced?: number;
    max?: number;
  };
  fees?: {
    sellerTax: number;
    depositFee: number;
    netProceeds: number;
    netGainOverRecycle: number;
  };
  saleProb?: {
    p12h?: number;
    p24h?: number;
    p48h?: number;
    label?: string;
  };
  pedagogy?: DecisionPedagogy;
}

export interface DecisionPedagogy {
  decision: 'VENDRE' | 'RECYCLER' | 'CONSERVER' | 'PROTÉGÉ';
  title: string;
  why: string;
  delayEstimate: string;
  gainAnalysis: string;
  competition: string;
  isCrash?: boolean;
  crashDiscountPct?: number;
  hourlyExpectedChakra?: number;
}

export interface MarketListing {
  id: string;
  characterId: number;
  name?: string;
  rarity?: Rarity;
  series?: string;
  price: number;
  type?: 'fixed' | 'auction';
  seller?: { id: number; pseudo?: string };
  endsAt?: string;
  createdAt?: string;
}

export interface MarketDeal {
  listingId: string;
  characterId: number;
  name: string;
  rarity: Rarity;
  series: string;
  buyPrice: number;
  refMedian: number | null;
  targetResalePrice: number | null;
  flipProfit: number | null;
  roiPct: number | null;
  isGoodFlip: boolean;
  isMissing: boolean;
  discountPct: number;
  sales7d: number;
  isGoodMissingBuy?: boolean;
  isRenaissanceNeed?: boolean;
  isWishlistMatch?: boolean;
  wishlistMatch?: WishlistMatch | null;
  autoBuyWish?: boolean;
  type?: string;
  netResale?: number | null;
}

/** A market listing that satisfies a wishlist entry (see evaluateWishlistMatch). */
export interface WishlistMatch {
  matches: boolean;
  listingId: string | number | undefined;
  characterId: number;
  name: string;
  series: string;
  rarity: string;
  buyPrice: number;
  maxBudget: number;
  isUnderBudget: boolean;
  canAfford: boolean;
  savings: number;
  shouldAutoBuy: boolean;
}

/** Catalog card fields the analytics read; every field may be missing on raw payloads. */
export interface CatalogLike {
  id?: number;
  characterId?: number;
  name?: string;
  series?: string;
  rarity?: string;
  rank?: number;
}

/** Cached market numbers for one card; values come raw from the API. */
export interface PriceLike {
  median7d?: unknown;
  median30d?: unknown;
  lastPrice?: unknown;
  sales7d?: unknown;
}

export interface ProfitableTrade {
  listingId: string;
  tradeId?: string;
  wanted: {
    characterId: number;
    name: string;
    rarity: Rarity;
    median7d: number;
  };
  offered: {
    characterId: number;
    name: string;
    rarity: Rarity;
    median7d: number;
    isMissing: boolean;
    isWish?: boolean;
  };
  profit: number;
  roiPct: number;
  seller?: string;
  isWish?: boolean;
  createdAt?: string | null;
}

export interface BoosterPack {
  packId: string;
  name: string;
  series: string;
  bannerUrl?: string;
  totalPool: number;
  totalMissing: number;
  completionPct: number;
  probAtLeastOneNewPct: number;
  expectedNewCards: number;
  expectedRenaissanceCards?: number;
  /** Cards hearted on Kyara that this pack holds, and the chance to draw one (Kyara's own figures). */
  wishlistCards?: number;
  wishlistChance?: number;
  expectedChakraValue: number;
  openableFreeCount: number;
  autoOpenableFreeCount?: number;
  canOpenNow: boolean;
  usesFreePacks?: boolean;
  grantOnly?: boolean;
  chakraPrice?: number;
  cardsByRarity?: Record<Rarity, number>;
  missingByRarity?: Record<Rarity, number>;
  totalByRarity?: Record<Rarity, number>;
  goldenEligible?: boolean;
}

export interface BoosterRecommendations {
  recommendedNew: BoosterPack | null;
  recommendedEv: BoosterPack | null;
  recommendedPity: BoosterPack | null;
  recommendedGolden?: BoosterPack | null;
  recommendedRenaissance?: BoosterPack | null;
  isPityNear: boolean;
  isGoldenNext?: boolean;
  all: BoosterPack[];
}

export interface CollectionStats {
  totalCards?: number;
  uniqueOwned: number;
  catalogSize: number;
  completionPct: number;
  sellableDuplicatesCount: number;
  sellableNetTotal: number;
  recyclableDuplicatesCount: number;
  recyclableChakraTotal: number;
  rarityBreakdown?: Record<Rarity, { owned: number; total: number; missing: number }>;
}

export interface RarityProgress {
  rarity: Rarity;
  owned: number;
  total: number;
  missing: number;
  target: number;
  remainingForTarget: number;
  pct: number;
  targetPct: number;
  estimatedCostChakra: number;
}

export interface RenaissanceSummary {
  enabled: boolean;
  focusRarities: Rarity[];
  totalOwned: number;
  totalTarget: number;
  overallPct: number;
  ready: boolean;
  byRarity: Record<Rarity, RarityProgress>;
  priorityRarities: Rarity[];
  estimatedRemainingCost: number;
  boostersOpened?: number;
  boostersTarget?: number;
  blockingListingsCount?: number;
  rebirthPayoutChakra?: number;
  estimatedRenown?: number;
  conditionsMet?: number;
  conditionsTotal?: number;
}

export interface BatchMissingPreviewItem {
  listingId: string;
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  price: number;
  median7d: number | null;
}

export interface BatchMissingPreview {
  rarity: Rarity | 'RENAISSANCE';
  maxUnitPrice: number;
  requestedQty: number;
  items: BatchMissingPreviewItem[];
  totalCost: number;
  avgPrice: number;
  totalFound: number;
}

export interface UserProfile {
  id?: number | string;
  pseudo?: string;
  chakra: number;
  chakraHeld?: number;
  freePacks: number;
  freePacksMax: number;
  bonusPacks?: number;
  pity: number;
  /** False when Kyara's answer had no pity: 0 is then a default, not the real count. */
  pityKnown?: boolean;
  goldenIn?: number | null;
  avatar?: string | null;
  renaissanceCount?: number;
  nextFreeAt?: string | null;
  grants?: Record<string, unknown>;
  boostersOpened?: number;
}

export interface MarketWatchTelemetry {
  active: boolean;
  lastScanAt: number;
  scannedListings: number;
  dealsFound: number;
  boughtLastTick: number;
  totalBoughtSession: number;
  lastNote?: string;
}

/** Minimal `/me/bootstrap` read for the wallet: the player sits under `me`, or at the top level on older payloads. */
export interface ChakraBootstrap {
  me?: { chakra?: number | string | null };
  chakra?: number | string | null;
}

/** Purchase and buy-order responses send back the updated wallet. */
export interface WalletResponse {
  user?: { chakra?: number };
}

/** `/me/collection/:id/recycle` response. */
export interface RecycleResponse {
  gained?: number;
}

/** What the pilot last read of the Advent calendar. `nextAt` is absent while a door waits for the player's choice. */
export interface AdventCache {
  adventId?: string;
  nextAt?: number;
  endsAt?: number;
  notifiedChoiceKey?: string;
  lastErrorAt?: number;
}

export interface ArcadeSummary {
  enabled: boolean;
  blocked?: string | null;
  balance: number;
  today: number;
  dayCap: number;
  week: number;
  weekCap: number;
  bestLotLabel?: string | null;
  bestLotPrice?: number | null;
  canBuyLot?: boolean;
  bossName?: string | null;
  bossDefeated?: boolean;
  secretGoldenReady?: boolean;
}

export interface DashboardState {
  authenticated: boolean;
  error?: string | null;
  me?: UserProfile;
  collectionStats?: CollectionStats;
  duplicates?: DuplicateCard[];
  activeListings?: MarketListing[];
  deals?: MarketDeal[];
  trades?: ProfitableTrade[];
  boosters?: BoosterRecommendations;
  wishlist?: WishlistItem[];
  wishlistSuggestions?: WishlistSuggestion[];
  pinnedCards?: number[];
  bestPulls?: AutopilotPullRecord[];
  renaissance?: RenaissanceSummary;
  seriesProgress?: SeriesProgress[];
  /** Progress of the series chosen as goal, finished or not. */
  goalSeries?: SeriesProgress;
  marketWatch?: MarketWatchTelemetry;
  arcade?: ArcadeSummary | null;
  updatedAt?: number;
  claimableMissions?: number;
  isGuest?: boolean;
  guestPseudo?: string | null;
}

export interface AutopilotPullRecord {
  characterId: number;
  name: string;
  rarity: Rarity;
  series: string;
  packName: string;
  pulledAt: number;
  isNew: boolean;
  image?: string;
  medianPrice?: number;
}

export interface WishlistItem {
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  budgetChakra: number;
  /** Older wishlist entries stored the budget under this name. */
  maxBudget?: number;
  autoBuy?: boolean;
  lowestMarketPrice: number | null;
  bestListingId: string | null;
  addedAt: number;
}

export interface WishlistSuggestion {
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  completionPct: number;
  seriesCompletionPct?: number;
  refMedian: number;
  priorityScore: number;
}

export interface SeriesMissingCard {
  characterId: number;
  name: string;
  rarity: Rarity;
  estimatedPrice: number;
}

export interface SeriesProgress {
  series: string;
  owned: number;
  total: number;
  missingCount: number;
  completionPct: number;
  estimatedCostToComplete: number;
  missingCards: SeriesMissingCard[];
}

export interface BuyOrderOpportunity {
  characterId: number;
  name: string;
  series: string;
  rarity: Rarity;
  median7d: number | null;
  lowestFixed: number | null;
  bestExistingBid: number | null;
  suggestedBid: number;
  savingsPct: number;
  source: 'wishlist' | 'renaissance' | 'series';
}

type DeepPartial<T> = T extends (infer U)[] ? DeepPartial<U>[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** Tableau de bord tel que le reçoivent les étapes du pilote : lu depuis le stockage, il peut être incomplet. */
export type DashboardInput = DeepPartial<DashboardState>;
