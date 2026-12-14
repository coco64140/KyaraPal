import type { MarketDeal, ResaleDeal } from '../../types/kyara';
import type { KyaraSettings } from '../../types/settings';
import { computeNetProceeds } from './fees';
import { dealGain } from './resale';

/** Below that usual price, a card is not worth the risk. */
const HIGH_VALUE = 50;
/** With a single sale in the week, one odd price is enough to fake the usual one. */
const MIN_SALES_7D = 2;
const RISKY_MIN_GAIN = 10;
/** What a day of trading aims at: at least the first, ideally the second. `tradingDailyMax` stops it. */
export const DAILY_FLOOR = 50;
export const DAILY_GOAL = 500;

const BARGAIN_PCT = 50;
const MAX_BARGAINS = 10;

/** What the trade earns if the owned copy finds a buyer at the usual price of the card. */
export const riskyGain = (deal: MarketDeal): number => computeNetProceeds(deal.refMedian ?? 0) - deal.buyPrice;

export const minRiskyGain = (buyPrice: number, s: KyaraSettings): number =>
  Math.max(RISKY_MIN_GAIN, Math.ceil((buyPrice * Number(s.tradingMinRate)) / 100));

/** Gain of the trades opened today, safe and risky: real for the cards sold, expected for the others. */
export function gainToday(deals: ResaleDeal[], now = Date.now()): number {
  const today = new Date(now).toDateString();
  return deals
    .filter((d) => !d.isLone && new Date(d.at).toDateString() === today)
    .reduce((sum, d) => sum + dealGain(d, d.soldFor ?? d.target), 0);
}

/**
 * Offers for the risky trades, best gain first: dear cards well under their usual price, with fewer sales than a
 * safe resale asks for. The risk is to wait for a buyer, or to have to lower the price.
 */
export function rankRiskyTrades(deals: MarketDeal[], s: KyaraSettings): MarketDeal[] {
  return deals
    .filter((d) =>
      !d.isMissing && Number(d.refMedian) >= HIGH_VALUE && d.sales7d >= MIN_SALES_7D && d.buyPrice <= Number(s.tradingMaxStake) &&
      riskyGain(d) >= minRiskyGain(d.buyPrice, s) && !(s.autoMarketEnabled && d.isGoodFlip))
    .sort((a, b) => riskyGain(b) - riskyGain(a));
}

export const isHalfPrice = (deal: MarketDeal): boolean => deal.discountPct >= BARGAIN_PCT;

/**
 * Offers for the player to choose from, one per card: the best gains among those at half their usual price or less,
 * or the most discounted ones when there are too few. An offer that fees would turn into a loss is left out.
 */
export function rankBargains(deals: MarketDeal[], maxPrice: number, excludedIds: ReadonlySet<number> = new Set()): MarketDeal[] {
  const byCard = new Map<number, MarketDeal>();
  const sorted = deals
    .filter((d) => Number(d.flipProfit) > 0 && d.sales7d >= MIN_SALES_7D && d.buyPrice <= maxPrice && !excludedIds.has(d.characterId))
    .sort((a, b) => b.discountPct - a.discountPct || a.buyPrice - b.buyPrice);
  for (const d of sorted) if (!byCard.has(d.characterId)) byCard.set(d.characterId, d);
  const offers = [...byCard.values()];
  const half = offers.filter(isHalfPrice);
  return (half.length >= MAX_BARGAINS ? half.sort((a, b) => b.flipProfit! - a.flipProfit!) : offers).slice(0, MAX_BARGAINS);
}
