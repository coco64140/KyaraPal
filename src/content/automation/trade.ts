import type { MarketDeal } from '../../types/kyara';
import { evaluateDuplicate } from '../../lib/analytics/duplicates';
import { computeNetProceeds, computeSpareCopies } from '../../lib/analytics/fees';
import { listingHours } from '../../lib/analytics/sell-profile';
import { approvalState, isApprovalLive } from '../../lib/approvals';
import { gainToday, minRiskyGain, rankRiskyTrades, riskyGain } from '../../lib/analytics/trading';
import { kyaraApi } from '../api';
import { mayProceed, readApprovals } from '../approvals';
import { errorText } from '../errors';
import { appendJournal } from '../journal';
import { loadCardLedger } from '../safety';
import { state } from '../state';
import { loadLoneSales, readDeals, recordFlip, recordLoneSale } from './flips';
import { fetchLiveStats } from './sell-live';

const RETRY_MS = 5 * 60_000;
const REFUSED_RETRY_MS = 30 * 60_000;
/** Cards on sale without their replacement: past that, risky trades wait rather than give away more of them. */
const MAX_LONE_SALES = 3;
/** Risky trades waiting for the player's answer at the same time. */
const MAX_ASKED = 3;
/** Cards whose trade could not start, so that the market watch does not try them again at every scan. */
const restingUntil = new Map<number, number>();

/** A simulated trade leaves no trace: the same card must not come back at every scan. */
export const restTrade = (characterId: number): void => void restingUntil.set(characterId, Date.now() + REFUSED_RETRY_MS);

export const isTradeResting = (characterId: number): boolean => (restingUntil.get(characterId) || 0) > Date.now();

export interface TradeOffer extends Pick<MarketDeal, 'listingId' | 'characterId' | 'name' | 'rarity' | 'buyPrice'> {
  /** Lowest price worth asking for the owned copy. */
  target: number;
  isRisky?: boolean;
}

/**
 * Lists the copy already owned at the best price, then buys the cheaper one, which Kyara locks for a while.
 * When that purchase fails, the listing stays up on its own: `paid` is null.
 * Returns null when nothing was done. The caller has checked that the offer still stands at `buyPrice`.
 */
export async function sellThenBuy(offer: TradeOffer): Promise<{ price: number; paid: number | null } | null> {
  const { characterId, name, rarity, buyPrice } = offer;
  const settings = state.currentSettings;
  const minGain = offer.isRisky ? minRiskyGain(buyPrice, settings) : Number(settings.autoMarketMinProfit) || 1;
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
      restTrade(characterId);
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

/** Offers to take now. Empty when trading is off, or when the trades opened today already plan for the day's maximum. */
export async function pickRiskyTrades(deals: MarketDeal[]): Promise<MarketDeal[]> {
  const s = state.currentSettings;
  if (!s.tradingEnabled) return [];
  const [history, loneSales, approvals] = await Promise.all([readDeals(), loadLoneSales(), readApprovals()]);
  let room = Number(s.tradingDailyMax) - gainToday(history);
  let slots = MAX_LONE_SALES - loneSales.size;
  const asked = new Set(approvals.filter((a) => a.isRisky && a.status === 'pending' && isApprovalLive(a)).map((a) => a.characterId));
  const picked = new Map<number, MarketDeal>();
  for (const d of rankRiskyTrades(deals, s)) {
    const id = d.characterId;
    const gain = riskyGain(d);
    const verdict = approvalState(approvals, { kind: 'buy', characterId: id, rarity: d.rarity, amount: d.buyPrice, qty: 1 }, s);
    if (picked.has(id) || verdict === 'no' || gain > room) continue;
    if (verdict === 'ask' && !s.dryRun) {
      // Takes no room until the player accepts, so that cheaper trades go on meanwhile.
      if (!asked.has(id) && asked.size >= MAX_ASKED) continue;
      asked.add(id);
    } else {
      if (!loneSales.has(id) && slots-- <= 0) continue;
      room -= gain;
    }
    picked.set(id, d);
  }
  return [...picked.values()];
}
