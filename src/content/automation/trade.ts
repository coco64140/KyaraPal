import type { MarketDeal } from '../../types/kyara';
import { evaluateDuplicate } from '../../lib/analytics/duplicates';
import { computeNetProceeds, computeSpareCopies } from '../../lib/analytics/fees';
import { listingHours } from '../../lib/analytics/sell-profile';
import { approvalState, isApprovalLive } from '../../lib/approvals';
import { rankRiskyTrades, RISKY_MIN_GAIN } from '../../lib/analytics/trading';
import { kyaraApi } from '../api';
import { mayProceed, readApprovals } from '../approvals';
import { errorText } from '../errors';
import { appendJournal } from '../journal';
import { loadCardLedger } from '../safety';
import { state } from '../state';
import { loadLoneSales, recordFlip, recordLoneSale } from './flips';
import { fetchLiveStats } from './sell-live';

const RISKY_DAY_KEY = 'kmRiskyTradeDay';
const RETRY_MS = 5 * 60_000;
const REFUSED_RETRY_MS = 30 * 60_000;
/** Cards whose trade could not start, so that the market watch does not try them again at every scan. */
const restingUntil = new Map<number, number>();

export const isTradeResting = (characterId: number): boolean => (restingUntil.get(characterId) || 0) > Date.now();

export interface TradeOffer extends Pick<MarketDeal, 'listingId' | 'characterId' | 'name' | 'rarity' | 'buyPrice'> {
  /** Lowest price worth asking for the owned copy. */
  target: number;
  isRisky?: boolean;
}

export const minTradeGain = (isRisky?: boolean): number => (isRisky ? RISKY_MIN_GAIN : Number(state.currentSettings.autoMarketMinProfit) || 1);

/**
 * Lists the copy already owned at the best price, then buys the cheaper one, which Kyara locks for a while.
 * When that purchase fails, the listing stays up on its own: `paid` is null.
 * Returns null when nothing was done. The caller has checked that the offer still stands at `buyPrice`.
 */
export async function sellThenBuy(offer: TradeOffer): Promise<{ price: number; paid: number | null } | null> {
  const { characterId, name, rarity, buyPrice } = offer;
  const settings = state.currentSettings;
  const minGain = minTradeGain(offer.isRisky);
  const pass = () => {
    restingUntil.set(characterId, Date.now() + RETRY_MS);
    return null;
  };
  const [book, live, loneSales] = await Promise.all([
    loadCardLedger(), fetchLiveStats({ characterId }, offer.listingId), loadLoneSales()
  ]);
  const { entry, listed, pinned } = book.get(characterId);
  // A copy listed earlier without its replacement: only the purchase is missing.
  let price = listed > 0 ? loneSales.get(characterId) ?? 0 : 0;

  if (price > 0) {
    if (computeNetProceeds(price) - buyPrice < minGain) return pass();
  } else {
    const maxSlots = Math.max(1, Math.min(10, Number(settings.autoSellMaxListings ?? 10)));
    if (!entry || pinned.has(characterId) || book.listings.length >= maxSlots) return pass();
    if (computeSpareCopies({ ...entry, qty: Number(entry.qty) + 1 }, listed, settings.autoRecycleKeepCopies) < 1) return pass();

    const ev = evaluateDuplicate(
      { id: characterId, name, rarity },
      { ...entry, flip: { qty: 1, paid: buyPrice, target: offer.target, at: Date.now() } },
      live, undefined, settings, listed
    );
    price = ev.prices?.recommended ?? 0;
    if (computeNetProceeds(price) - buyPrice < minGain) return pass();
    if (!(await mayProceed({ kind: 'sell', characterId, name, rarity, qty: 1, amount: price, target: price }))) return pass();

    let created: { id?: string | number; endsAt?: string; createdAt?: string } | null;
    try {
      created = await kyaraApi('/market/listings', {
        method: 'POST', withPass: true, priority: 'high',
        body: { characterId, type: 'fixed', price, buyoutPrice: null, durationHours: ev.sellProfile ? listingHours(ev.sellProfile, ev.sales7d) : 24 }
      });
    } catch (err) {
      restingUntil.set(characterId, Date.now() + REFUSED_RETRY_MS);
      throw err;
    }
    if (created?.id) {
      state.previousActiveListings.set(String(created.id), {
        characterId, name, price, endsAt: created.endsAt || null, createdAt: created.createdAt || new Date().toISOString()
      });
    }
    await appendJournal('sell', `Trading : ${name} [${rarity}] en vente à ${price} ◆, avant de racheter un exemplaire à ${buyPrice} ◆`, { characterId });
  }

  const deal = { characterId, name, rarity, target: price, ...(offer.isRisky ? { isRisky: true } : {}) };
  try {
    await kyaraApi(`/market/listings/${encodeURIComponent(offer.listingId)}/buy`, { method: 'POST', withPass: true, priority: 'high' });
  } catch (err) {
    restingUntil.set(characterId, Date.now() + RETRY_MS);
    await recordLoneSale(deal);
    await appendJournal('info', `Trading : doublon de ${name} non racheté (${errorText(err)}). Ta carte reste en vente à ${price} ◆.`, { characterId });
    return { price, paid: null };
  }
  await recordFlip({ ...deal, paid: buyPrice });
  return { price, paid: buyPrice };
}

/** One risky trade a day, counted once the card is on the market. */
export const markRiskyTrade = (): Promise<void> => chrome.storage.local.set({ [RISKY_DAY_KEY]: new Date().toDateString() });

/** The offer to take today, or null: trading is off, already done, or the player has yet to answer about another one. */
export async function pickRiskyTrade(deals: MarketDeal[]): Promise<MarketDeal | null> {
  const s = state.currentSettings;
  if (!s.tradingEnabled) return null;
  const stored = (await chrome.storage.local.get(RISKY_DAY_KEY)) as { kmRiskyTradeDay?: string };
  if (stored.kmRiskyTradeDay === new Date().toDateString()) return null;
  const approvals = await readApprovals();
  const asked = approvals.find((a) => a.isRisky && a.status === 'pending' && isApprovalLive(a));
  return rankRiskyTrades(deals, s).find((d) =>
    (!asked || asked.characterId === d.characterId) &&
    approvalState(approvals, { kind: 'buy', characterId: d.characterId, rarity: d.rarity, amount: d.buyPrice, qty: 1 }, s) !== 'no'
  ) ?? null;
}
