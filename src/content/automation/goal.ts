import type { Goal } from '../../types/settings';
import { runtimeCache } from '../cache';
import { executeBatchMissingBuy } from './batch-buy';

/** One market request per card: a few cards every few minutes, each group in turn. */
const CARDS_PER_SCAN = 15;
const SCAN_GAP_MS = 5 * 60_000;
let last = { series: '', at: 0, next: 0 };
let lastCard = { id: 0, at: 0 };

/** Cards of a series that are not owned yet, or null while the catalog or the collection is unknown. */
export function missingInSeries(series: string): number[] | null {
  const { catalogById, ownedIds } = runtimeCache;
  if (!catalogById?.size || !ownedIds?.size) return null;
  return [...catalogById.entries()]
    .filter(([id, card]) => String(card?.series || '').trim() === series && !ownedIds.has(Number(id)))
    .map(([id]) => Number(id));
}

/** Buys the missing cards of the goal's series when they are on sale at a fair price. */
export async function buyGoalSeries(series: string, manual: boolean): Promise<number> {
  if (last.series !== series) last = { series, at: 0, next: 0 };
  const missing = missingInSeries(series);
  if (!missing?.length || (!manual && Date.now() - last.at < SCAN_GAP_MS)) return 0;
  const start = last.next < missing.length ? last.next : 0;
  const characterIds = missing.slice(start, start + CARDS_PER_SCAN);
  last = { series, at: Date.now(), next: start + CARDS_PER_SCAN };
  // shortcut: batch purchases stop at 5000 chakra a card, raise clampParams if dearer ones must be automatic.
  const res = await executeBatchMissingBuy({ rarity: 'RENAISSANCE', characterIds, qty: characterIds.length, maxUnitPrice: 5000, goalSeries: series });
  return res.boughtCount;
}

/** Buys the card of the goal as soon as it is on sale within the player's price. */
export async function buyGoalCard(goal: Extract<Goal, { kind: 'card' }>, manual: boolean): Promise<number> {
  if (runtimeCache.ownedIds?.has(goal.characterId)) return 0;
  if (!manual && lastCard.id === goal.characterId && Date.now() - lastCard.at < SCAN_GAP_MS) return 0;
  lastCard = { id: goal.characterId, at: Date.now() };
  const res = await executeBatchMissingBuy({ rarity: 'RENAISSANCE', characterIds: [goal.characterId], qty: 1, maxUnitPrice: goal.budget, goalCard: goal.name });
  return res.boughtCount;
}
