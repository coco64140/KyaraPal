import type { CollectionEntry, Flip, ResaleDeal } from '../../types/kyara';
import { computeListingFee } from '../../lib/analytics/fees';
import { isDealTracked } from '../../lib/analytics/resale';
import { recordCumulativeMetric } from '../journal';

const DEALS_KEY = 'kmDeals';
/** Earlier format: one merged entry per card, without its name. */
const LEGACY_KEY = 'kmFlips';
/** shortcut: totals only cover the last 500 purchases, add running totals if that becomes too short. */
const MAX_DEALS = 500;

export async function readDeals(): Promise<ResaleDeal[]> {
  const stored = (await chrome.storage.local.get([DEALS_KEY, LEGACY_KEY])) as { kmDeals?: ResaleDeal[]; kmFlips?: Record<string, Flip> };
  const legacy = Object.entries(stored.kmFlips || {}).flatMap(([id, flip]) =>
    Array.from({ length: flip.qty }, (_, i): ResaleDeal => ({
      id: `old-${id}-${i}`, characterId: Number(id), name: `Carte #${id}`, paid: flip.paid, target: flip.target, at: flip.at
    }))
  );
  return [...(Array.isArray(stored.kmDeals) ? stored.kmDeals : []), ...legacy];
}

async function updateDeals(change: (deals: ResaleDeal[]) => ResaleDeal[]): Promise<void> {
  await navigator.locks.request('kyara-manager-flips', async () => {
    const deals = change(await readDeals()).filter((d, i) => i < MAX_DEALS || isDealTracked(d));
    await chrome.storage.local.set({ [DEALS_KEY]: deals, [LEGACY_KEY]: {} });
  });
}

/**
 * Cards bought to be resold while a copy was already owned. Kyara locks the bought copy for a while,
 * so the older copy is the one to sell, and neither may be recycled in the meantime.
 */
export async function loadFlips(now = Date.now()): Promise<Map<number, Flip>> {
  const flips = new Map<number, Flip>();
  for (const deal of await readDeals()) {
    if (deal.isLone || !isDealTracked(deal, now)) continue;
    const prev = flips.get(deal.characterId);
    flips.set(deal.characterId, {
      qty: (prev?.qty || 0) + 1,
      paid: Math.max(deal.paid, prev?.paid || 0),
      target: Math.max(deal.target, prev?.target || 0),
      fees: Math.max(deal.fees || 0, prev?.fees || 0),
      ...(deal.isInvest || prev?.investQty ? { investQty: (prev?.investQty || 0) + (deal.isInvest ? 1 : 0) } : {}),
      at: Math.max(deal.at, prev?.at || 0)
    });
  }
  return flips;
}

const isOpenLone = (d: ResaleDeal, characterId: number): boolean => Boolean(d.isLone) && !d.soldAt && d.characterId === characterId;

/** The purchase replaces the lone sale of the same card, if there is one: the copy on sale has its replacement. */
export function recordFlip(deal: Pick<ResaleDeal, 'characterId' | 'name' | 'rarity' | 'paid' | 'target' | 'isRisky' | 'isInvest'>): Promise<void> {
  return updateDeals((deals) => [{ ...deal, id: crypto.randomUUID(), at: Date.now() }, ...deals.filter((d) => !isOpenLone(d, deal.characterId))]);
}

/** The owned copy is on sale but its replacement could not be bought. */
export function recordLoneSale(deal: Pick<ResaleDeal, 'characterId' | 'name' | 'rarity' | 'target' | 'isRisky'>): Promise<void> {
  return updateDeals((deals) => [
    { ...deal, paid: 0, isLone: true, id: crypto.randomUUID(), at: Date.now() },
    ...deals.filter((d) => !isOpenLone(d, deal.characterId))
  ]);
}

/** Price asked for each card listed without its replacement. */
export async function loadLoneSales(): Promise<Map<number, number>> {
  return new Map((await readDeals()).filter((d) => isOpenLone(d, d.characterId)).map((d) => [d.characterId, d.target]));
}

/** The purchase that a listing of this card stands for: the oldest one still open. */
function openDeal(deals: ResaleDeal[], characterId: number): ResaleDeal | undefined {
  const open = deals.filter((d) => d.characterId === Number(characterId) && !d.soldAt);
  return open.filter((d) => isDealTracked(d)).at(-1) ?? open.at(-1);
}

/**
 * A listing that ended without a buyer still cost its fee: it comes off the earnings, and off the gain of the
 * purchase it stood for. `kmRecordedSales` holds every listing already counted, sold or not.
 * Returns false for a listing counted before.
 */
export async function recordUnsoldListing(listingId: string, info: { characterId: number; price: number }): Promise<boolean> {
  const fee = computeListingFee(info.price);
  const isNew = await navigator.locks.request('kyara-manager-sales', async () => {
    const { kmRecordedSales } = (await chrome.storage.local.get('kmRecordedSales')) as { kmRecordedSales?: string[] };
    const seen = Array.isArray(kmRecordedSales) ? kmRecordedSales : [];
    if (seen.includes(listingId)) return false;
    await chrome.storage.local.set({ kmRecordedSales: [listingId, ...seen].slice(0, 1000) });
    return true;
  });
  if (!isNew || fee <= 0) return isNew;
  await recordCumulativeMetric({ chakraFromSales: -fee });
  if (!openDeal(await readDeals(), info.characterId)) return true;
  await updateDeals((deals) => {
    const deal = openDeal(deals, info.characterId);
    // The card is back in the collection: nothing is left to follow.
    if (deal?.isLone) return deals.filter((d) => d !== deal);
    return deals.map((d) => (d === deal ? { ...d, fees: (d.fees || 0) + fee } : d));
  });
  return true;
}

/** One copy was sold: it closes the oldest purchase, and the copy left follows the normal rules again. */
export function settleFlip(characterId: number, soldFor: number): Promise<void> {
  return updateDeals((deals) => {
    const sold = openDeal(deals, characterId);
    return deals.map((d) => (d === sold ? { ...d, soldAt: Date.now(), soldFor } : d));
  });
}

export function withFlip(entry: CollectionEntry, flips: Map<number, Flip>): CollectionEntry {
  const flip = flips.get(Number(entry.characterId ?? entry.id));
  return flip ? { ...entry, flip } : entry;
}
