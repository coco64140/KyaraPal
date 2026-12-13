import type { CollectionEntry, Flip, ResaleDeal } from '../../types/kyara';
import { isDealTracked } from '../../lib/analytics/resale';

const DEALS_KEY = 'kmDeals';
/** Earlier format: one merged entry per card, without its name. */
const LEGACY_KEY = 'kmFlips';
/** shortcut: totals only cover the last 500 purchases, add running totals if that becomes too short. */
const MAX_DEALS = 500;

async function readDeals(): Promise<ResaleDeal[]> {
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
    if (!isDealTracked(deal, now)) continue;
    const prev = flips.get(deal.characterId);
    flips.set(deal.characterId, {
      qty: (prev?.qty || 0) + 1,
      paid: Math.max(deal.paid, prev?.paid || 0),
      target: Math.max(deal.target, prev?.target || 0),
      at: Math.max(deal.at, prev?.at || 0)
    });
  }
  return flips;
}

export function recordFlip(deal: Pick<ResaleDeal, 'characterId' | 'name' | 'rarity' | 'paid' | 'target'>): Promise<void> {
  return updateDeals((deals) => [{ ...deal, id: crypto.randomUUID(), at: Date.now() }, ...deals]);
}

/** One copy was sold: it closes the oldest purchase, and the copy left follows the normal rules again. */
export function settleFlip(characterId: number, soldFor: number): Promise<void> {
  return updateDeals((deals) => {
    const open = deals.filter((d) => d.characterId === Number(characterId) && !d.soldAt);
    const sold = open.filter((d) => isDealTracked(d)).at(-1) ?? open.at(-1);
    return deals.map((d) => (d === sold ? { ...d, soldAt: Date.now(), soldFor } : d));
  });
}

export function withFlip(entry: CollectionEntry, flips: Map<number, Flip>): CollectionEntry {
  const flip = flips.get(Number(entry.characterId ?? entry.id));
  return flip ? { ...entry, flip } : entry;
}
