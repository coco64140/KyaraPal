import type { BatchMissingPreview, BuyOrderOpportunity, DashboardState, MarketDeal, Rarity, WishlistItem } from './kyara';
import type { ApprovalKind } from '../lib/approvals';
import type { KyaraSettings, SellMode } from './settings';
import type { UpdateState } from './updates';

export type ExtensionCommand =
  | { type: 'km:cmd:refresh'; forcePrices?: boolean; scanMarketDeals?: boolean }
  | { type: 'km:cmd:run-cycle' }
  | { type: 'km:cmd:sell-now'; mode?: SellMode }
  | { type: 'km:cmd:recycle-now' }
  | { type: 'km:cmd:bulk-recycle' }
  | { type: 'km:cmd:open-recommended' }
  | { type: 'km:cmd:scan-deals' }
  | { type: 'km:cmd:card-prices'; characterIds: number[] }
  | { type: 'km:cmd:reset-roi' }
  | { type: 'km:cmd:open-pack'; packId: string; packName: string; count?: number }
  | { type: 'km:cmd:run-games-farm'; gameId?: string; manual?: boolean; dedicatedTab?: boolean }
  | { type: 'km:cmd:close-games-tab' }
  | { type: 'km:cmd:focus-games-tab' }
  | { type: 'km:cmd:solve-current-game' }
  | { type: 'km:cmd:single-sell'; characterId: number; price: number; durationHours?: number; allowLast?: boolean }
  | { type: 'km:cmd:quote-sale'; characterId: number }
  | { type: 'km:cmd:single-recycle'; characterId: number; qty?: number; name?: string }
  | { type: 'km:cmd:cancel-listing'; listingId: string; name?: string }
  | { type: 'km:cmd:buy-listing'; listingId: string; price: number; name?: string }
  | { type: 'km:cmd:find-bargains' }
  | { type: 'km:cmd:invest'; listingId: string; characterId: number; name: string; rarity: Rarity; price: number; target: number }
  | { type: 'km:cmd:decide-approval'; kind: ApprovalKind; characterId: number; amount: number; decision: 'accept' | 'refuse' | 'forget' }
  | { type: 'km:cmd:toggle-pin'; characterId: number }
  | { type: 'km:cmd:wishlist-add'; characterId: number; name: string; series?: string; rarity?: string; budgetChakra?: number; autoBuy?: boolean }
  | { type: 'km:cmd:wishlist-remove'; characterId: number }
  | { type: 'km:cmd:card-goal'; characterId: number; budget: number }
  | { type: 'km:cmd:card-goal-run'; characterId: number; budget: number; route: 'market' | 'packs'; packId?: string }
  | { type: 'km:save-settings'; settings: Partial<KyaraSettings> }
  | { type: 'km:open-kyara-tab' }
  | { type: 'km:open-extensions-page' }
  | { type: 'km:update-check'; includeRemote?: boolean; bypassThrottle?: boolean }
  | { type: 'km:update-apply' }
  | { type: 'km:update-dismiss' }
  | { type: 'km:log'; level?: string; message: string }
  | { type: 'km:cmd:run-market-watch' }
  | { type: 'km:cmd:cancel-rebirth-blocking-listings' }
  | { type: 'km:cmd:scan-buy-orders'; discountPct?: number }
  | { type: 'km:cmd:place-buy-order'; characterId: number; price: number; name?: string }
  | { type: 'km:cmd:place-batch-buy-orders'; orders: Array<{ characterId: number; price: number; name?: string }> }
  | {
      type: 'km:cmd:preview-batch-buy' | 'km:cmd:execute-batch-buy';
      rarity: Rarity | 'RENAISSANCE';
      maxUnitPrice: number;
      qty: number;
      maxTotalBudget?: number;
      listingIds?: string[];
      ignoreReserve?: boolean;
      characterIds?: number[];
    };

/** What one copy of a card is worth right now. */
export interface CardPrices {
  median: number | null;
  lowest: number | null;
  /** Sales on the whole market over 7 days, null when unknown. */
  sales7d: number | null;
  recycle: number;
}

/** Counters returned by batch commands, at the top level or under `result`. */
export interface BatchOutcome {
  boughtCount?: number;
  totalSpent?: number;
  stoppedReason?: string | null;
  placedCount?: number;
  totalLocked?: number;
  failedCount?: number;
  placedIds?: number[];
  stoppedByReserve?: boolean;
  interrupted?: boolean;
}

/** Two prices to sell one card at, from the live market. */
export interface SaleQuote {
  /** Below the cheapest offer: sells first. */
  quick: number;
  /** As close to the usual price as the market allows. */
  best: number;
  median: number | null;
  lowest: number | null;
}

export interface CommandResponse extends BatchOutcome {
  ok?: boolean;
  error?: string;
  dashboard?: DashboardState;
  summary?: {
    opened: number;
    recycledCopies: number;
    listed: number;
    bought: number;
    repriced?: number;
  };
  sellRes?: { listedCount: number; repriced?: number; recycledCopies?: number };
  recRes?: { recycledCopies: number; chakraGained: number };
  recycledCount?: number;
  chakraGained?: number;
  openRes?: { openedCount: number; newCardsCount: number };
  isPinned?: boolean;
  wishlist?: WishlistItem[];
  kmUpdate?: UpdateState;
  closed?: boolean;
  playedGames?: number;
  ticketsEarned?: number;
  dealsFound?: number;
  cancelledCount?: number;
  canceledCount?: number;
  preview?: BatchMissingPreview;
  prices?: Record<number, CardPrices>;
  opportunities?: BuyOrderOpportunity[];
  bargains?: MarketDeal[];
  scannedListings?: number;
  quote?: SaleQuote;
  result?: BatchOutcome;
}
