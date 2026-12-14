import type { MarketDeal } from '../../types/kyara';
import type { KyaraSettings } from '../../types/settings';
import { computeNetProceeds } from './fees';

/** Below that usual price, a card is not worth the risk of the day. */
export const HIGH_VALUE = 50;
export const RISKY_MIN_GAIN = 10;

/** What the trade earns if the owned copy finds a buyer at the usual price of the card. */
export const riskyGain = (deal: MarketDeal): number => computeNetProceeds(deal.refMedian ?? 0) - deal.buyPrice;

/**
 * Offers for the risky trade of the day, best gain first: dear cards under their usual price, taken with a thinner
 * discount and fewer sales than a safe resale. The risk is to wait for a buyer, or to have to lower the price.
 */
export function rankRiskyTrades(deals: MarketDeal[], s: KyaraSettings): MarketDeal[] {
  return deals
    .filter((d) =>
      !d.isMissing && Number(d.refMedian) >= HIGH_VALUE && d.sales7d >= 1 && d.buyPrice <= Number(s.tradingMaxStake) &&
      riskyGain(d) >= RISKY_MIN_GAIN && !(s.autoMarketEnabled && d.isGoodFlip))
    .sort((a, b) => riskyGain(b) - riskyGain(a));
}
