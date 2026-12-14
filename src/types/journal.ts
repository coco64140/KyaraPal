export type JournalType =
  | 'info'
  | 'success'
  | 'warn'
  | 'error'
  | 'sell'
  | 'sold'
  | 'recycle'
  | 'booster'
  | 'open'
  | 'market'
  | 'buy'
  | 'mission'
  | 'claim'
  | 'afk';

export interface JournalItem {
  id?: string;
  ts: number;
  type: JournalType;
  message: string;
  details?: Record<string, unknown> | BuyHistoryItem | null;
}

export interface BuyHistoryItem {
  id: string;
  ts: number;
  message: string;
  characterId?: number;
  name?: string;
  rarity?: string;
  price?: number;
  mode?: string;
  targetResalePrice?: number | null;
  flipProfit?: number | null;
  refMedian?: number | null;
}

export interface HourlyChakraBucket {
  hourTs: number; // UTC hour start timestamp (Math.floor(ts / 3600000) * 3600000)
  salesChakra: number;
  recycleChakra: number;
  totalChakra: number;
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
  /** Absent until the first purchase counted: earlier ones are only in `kmBuyHistory`. */
  chakraSpent?: number;
  startedAt: number;
  hourlyHistory?: HourlyChakraBucket[];
}
