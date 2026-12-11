import { Rarity } from '../types/kyara';

export interface SiteAuth {
  token: string | null;
  deviceId: string;
  pass: string | null;
}

export interface KyaraApiOptions {
  method?: string;
  body?: any;
  withPass?: boolean;
  extraHeaders?: Record<string, string>;
  auth?: boolean;
  /** High-priority writes (listings, boosters) jump ahead of bulk writes such as mass recycling. */
  priority?: 'high' | 'normal';
}

export interface CatalogItem {
  id: number;
  name: string;
  series: string;
  rarity: Rarity;
  rank?: number;
  image?: string;
}

export interface PriceInfo {
  median24h?: number | null;
  median7d: number | null;
  median30d: number | null;
  sales7d: number | null;
  sales30d: number | null;
  lastPrice?: number | null;
  lowestFixed?: number | null;
  source?: string;
  at: number;
  _marketPriceAt?: number;
  _fpAt?: number;
}

export interface RuntimeCache {
  catalogById: Map<number, CatalogItem> | null;
  catalogAt: number;
  packPools: Record<string, number[]>;
  packPoolsAt: number;
  collectionPrices: Map<number, PriceInfo>;
  ownedIds?: Set<number>;
  rarityAvgPrices: Record<string, number>;
  recycleMap: Record<string, number>;
}

export interface CumulativeStats {
  chakraFromSales: number;
  chakraFromRecycle: number;
  cardsSold: number;
  cardsRecycled: number;
  boostersOpenedCount: number;
  newCardsPulledCount: number;
  mythicsPulledCount: number;
  legendariesPulledCount: number;
  startedAt: number;
}

export interface ActiveListingInfo {
  characterId: number;
  name: string;
  price: number;
  endsAt: string | null;
  createdAt: string | null;
}

/** Carte tirée d'un booster, telle que l'API ou la page la renvoie. */
export interface PulledCard {
  id?: number;
  characterId?: number;
  name?: string;
  series?: string;
  rarity?: string;
  isNew?: boolean;
  image?: string;
  imageUrl?: string;
  medianPrice?: number;
  price?: number;
}

/** Résultat d'une ouverture de booster. */
export interface PackOpenResult {
  cards?: PulledCard[];
}

/** Tirage gardé dans `kmBestPulls`. */
export interface StoredPull {
  characterId: number;
  name: string;
  rarity: string;
  series: string;
  packName: string;
  pulledAt: number;
  isNew: boolean;
  occurrenceIndex?: number;
  pullId?: string;
  pullFingerprint?: string;
  isManual?: boolean;
  image?: string;
  medianPrice: number;
  isFloorFallback?: boolean;
}

export interface PullEventDetail {
  at: number;
  detail: any;
  pullId?: string;
  packId?: string;
  consumed?: boolean;
}
