import type { StoredOpening } from '../../../src/content/types';
import type { Approval } from '../../../src/lib/approvals';
import type { AdventCache, AutopilotPullRecord, DashboardInput, ResaleDeal, WishlistItem } from '../../../src/types/kyara';
import type { CumulativeStats, JournalItem } from '../../../src/types/journal';
import type { KyaraSettings } from '../../../src/types/settings';

export type AccountMode = 'silent' | 'hybrid' | 'manual';

export interface KyaraAccount {
  id: string;
  name: string;
  mode: AccountMode;
  createdAt: number;
}

/** Older profile fields the desktop still reads as fallbacks. */
interface LegacyProfileFields {
  freeBoosters?: number;
  goldenCounter?: number | null;
  username?: string;
  discord?: { avatar?: string | null };
  renaissance?: number;
}

export type DesktopDashboard = DashboardInput & {
  me?: LegacyProfileFields;
  cumulativeStats?: Partial<CumulativeStats> | null;
};

export type StoredBestPull = Partial<AutopilotPullRecord> & {
  isManual?: boolean;
  occurrenceIndex?: number;
  pullId?: string;
  pullFingerprint?: string;
  isFloorFallback?: boolean;
};

/** One kmPriceCache entry; short and long key names both exist in stored data. */
export interface PriceCacheEntry {
  m7?: number | null;
  median7d?: number | null;
  lf?: number | null;
  lowestFixed?: number | null;
  s7?: number | null;
  sales7d?: number | null;
  at?: number;
}

/** Keys the desktop reads from an account's extension storage. Values come from disk unchecked. */
export interface StoredData {
  settings?: Partial<KyaraSettings>;
  kmDashboard?: DesktopDashboard | null;
  kmBestPulls?: StoredBestPull[];
  kmJournal?: JournalItem[];
  kmCumulativeStats?: Partial<CumulativeStats> | null;
  kmDeals?: ResaleDeal[];
  kmApprovals?: Approval[];
  kmBuySpent?: { day: string; amount: number };
  kmBuyHistory?: unknown[];
  kmMythicOpenings?: StoredOpening[];
  kmRepriceHints?: Record<number, { evictedUntil?: number } | undefined>;
  kmAdventCache?: AdventCache;
  kmPinnedCards?: number[];
  kmWishlist?: Partial<WishlistItem>[];
  kmOwnedIds?: unknown[];
  kmOwnedCounts?: Record<number, number>;
  kmCatalogCache?: { at?: number; list?: CatalogCard[] };
  kmPriceCache?: { entries?: Record<string, PriceCacheEntry> };
  [key: string]: unknown;
}

/** Config patch as the main process merges it: discord and autoTrade are merged field by field. */
export type DesktopConfigPatch = Omit<Partial<DesktopConfig>, 'discord' | 'autoTrade'> & {
  discord?: Partial<DiscordConfig>;
  autoTrade?: Partial<AutoTradeConfig>;
};

/** The pilot is on but its cycles keep failing. */
export interface PilotIssue {
  since: number;
  message: string;
  /** The whole cycle fails (Kyara down, page dead), not just one task. */
  isDown: boolean;
}

export interface AccountSnapshot {
  account: KyaraAccount;
  settings: Partial<KyaraSettings>;
  dashboard: DesktopDashboard | null;
  bestPulls: StoredBestPull[];
  journal: JournalItem[];
  cumulativeStats: Partial<CumulativeStats> | null;
  deals?: ResaleDeal[];
  approvals?: Approval[];
  /** Chakra the pilot spent on purchases on `day`. */
  buySpent?: { day: string; amount: number } | null;
  /** Chakra spent on cards, by the pilot or by hand from KyaraPal. */
  spent?: { total: number; last24h: number };
  /** Cards found no buyer: the pilot lists them again after this time. */
  restUntil?: Record<number, number>;
  advent?: AdventCache | null;
  pinnedCards: number[];
  wishlist: Partial<WishlistItem>[];
  ownedIds?: number[];
  ownedCounts?: Record<number, number>;
  url: string;
  loading: boolean;
  busy: boolean;
  gamesTabOpen: boolean;
  needsLogin: boolean;
  isGuest?: boolean;
  lastError?: string | null;
  pilotIssue?: PilotIssue | null;
}

export type DiscordDeliveryMode = 'webhook' | 'relay';

export interface DiscordConfig {
  enabled: boolean;
  mode: DiscordDeliveryMode;
  webhookUrl: string;
  relayUrl: string;
  relayMemberKey: string;
  displayName: string;
  mentionUserId: string;
  botUsername: string;
  rarities: string[];
  onlyNewCards: boolean;
  largeImage: boolean;
  template: string;
}

export interface AutoTradeConfig {
  enabled: boolean;
  allowGifts: boolean;
  rarities: string[];
  safeGiftLimit48h: number;
  minCounterChakra: number;
  maxTradesPerCycle: number;
  priorityAccountId?: string | null;
  protectSisterDuplicates?: boolean;
}

export interface TradeHistoryRecord {
  id: string;
  ts: number;
  kind: 'swap' | 'gift';
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  cardId: number;
  cardName: string;
  cardRarity: string;
  cardImage?: string | null;
  receivedCardId?: number;
  receivedCardName?: string;
  receivedCardRarity?: string;
  estimatedValue: number;
  counterChakra: number;
  netGiftValue: number;
}

export interface AutoTradeStatus {
  running: boolean;
  lastRunAt: number | null;
  lastMessage: string;
  quotaUsed48h: number;
  quotaLimit48h: number;
  pendingSwaps: number;
  pendingGifts: number;
  deferredByQuota: number;
  completedTotal: number;
  cardsTransferredTotal?: number;
  cardsTransferred24h?: number;
  valueExchangedTotal?: number;
  rarityCounts?: Record<string, number>;
  nextQuotaFreeAt?: number | null;
  protectedDuplicateCount?: number;
  recentHistory?: TradeHistoryRecord[];
}

export interface DesktopConfig {
  preventSleep: boolean;
  minimizeToTray: boolean;
  autoInstallUpdates: boolean;
  launchAtLogin?: boolean;
  /** Hidden accounts run on a light host instead of the full site (default on). */
  lightBackgroundViews?: boolean;
  /** Price thresholds that trigger a notification (desktop/src/main/price-history.ts). */
  priceAlerts?: Array<{ characterId: number; name: string; below?: number | null; above?: number | null }>;
  selectedAccountId: string | null;
  /** Interface theme, dark unless the user picked light. */
  theme?: 'dark' | 'light';
  discord?: DiscordConfig;
  autoTrade?: AutoTradeConfig;
  /** Only in the Android app. */
  phone?: PhoneConfig;
}

/** What the Android app sets on top of the shared preferences (MobilePrefs in mobile/.../core/Models.kt). */
export interface PhoneConfig {
  backgroundServiceEnabled: boolean;
  batteryEcoMode: boolean;
  keepWakeLock: boolean;
  localDropAlerts: boolean;
  localMarketAlerts: boolean;
  quickJsEngine: boolean;
  /** Read only: Android lets the app run in the background. */
  readonly isBatteryFree: boolean;
  readonly canNotify: boolean;
}

export interface UpdaterStatus {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'downloading'
    | 'verifying'
    | 'waiting'
    | 'downloaded'
    | 'installing'
    | 'error';
  currentVersion: string;
  availableVersion?: string;
  progressPct?: number;
  bytesPerSec?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  releaseUrl?: string;
  message?: string;
  lastCheckedAt?: number;
}

export interface ViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CockpitDrawerBounds {
  accountId: string;
  bounds: ViewportBounds;
}

export interface SharedHubStats {
  hits: number;
  misses: number;
  entries: number;
  sisterListingsTracked: number;
  selfUndercutPrevented: number;
}

export interface CatalogCard {
  id: number;
  name: string;
  series: string;
  rarity: string;
  rank?: number;
  image?: string;
}

export interface CatalogPayload {
  updatedAt: number;
  items: CatalogCard[];
}

export interface MobileTransferQrPayload {
  ok: boolean;
  error?: string;
  chunks: string[];
  qrSvgs: string[];
  code: string;
  summary: {
    accounts: number;
    pinned: number;
    wishlist: number;
    includesDiscord: boolean;
    bytes: number;
  };
}

export interface TelegramStatus {
  /** `pairing`: the bot is known, the player has not opened it yet. */
  state: 'off' | 'pairing' | 'linked';
  botName: string | null;
  link: string | null;
  qrSvg: string | null;
  error: string | null;
}

export interface DesktopStatePayload {
  appVersion: string;
  accounts: AccountSnapshot[];
  config: DesktopConfig;
  updater: UpdaterStatus;
  sharedHub: SharedHubStats;
  autoTradeStatus?: AutoTradeStatus;
  telegram: TelegramStatus;
  miniMode?: boolean;
}
