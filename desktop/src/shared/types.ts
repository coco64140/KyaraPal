export type AccountMode = 'silent' | 'hybrid' | 'manual';

export interface KyaraAccount {
  id: string;
  name: string;
  mode: AccountMode;
  createdAt: number;
}

export interface AccountSnapshot {
  account: KyaraAccount;
  settings: Record<string, any>;
  dashboard: Record<string, any> | null;
  bestPulls: any[];
  journal: any[];
  cumulativeStats: Record<string, any> | null;
  pinnedCards: number[];
  wishlist: any[];
  ownedIds?: number[];
  ownedCounts?: Record<number, number>;
  url: string;
  loading: boolean;
  busy: boolean;
  gamesTabOpen: boolean;
  needsLogin: boolean;
  isGuest?: boolean;
  lastError?: string | null;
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
  discord?: DiscordConfig;
  autoTrade?: AutoTradeConfig;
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
  tab?: string;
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

export interface DesktopStatePayload {
  appVersion: string;
  accounts: AccountSnapshot[];
  config: DesktopConfig;
  updater: UpdaterStatus;
  sharedHub: SharedHubStats;
  autoTradeStatus?: AutoTradeStatus;
  miniMode?: boolean;
}
