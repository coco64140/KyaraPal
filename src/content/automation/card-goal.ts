import { kyaraApi } from '../api';
import { ensureCatalog, ensurePackPools, runtimeCache } from '../cache';
import { appendJournal } from '../journal';
import { isInterrupted } from '../safety';
import { state } from '../state';
import { fallbackApiOpenBooster } from './live-opening';
import { planCardGoal, type CardGoal, type CardGoalPlan, type CardGoalResult } from '../../lib/analytics/card-goal';
import type { RawPack } from '../../lib/analytics/boosters';
import type { ApiListing, Rarity } from '../../types/kyara';

/** Everything that decides how to get one card for the least chakra. Reads only. */
export async function readCardGoal(characterId: number, budget: number): Promise<CardGoal> {
  const [boot, packs, catalog, config, listings, collection] = await Promise.all([
    kyaraApi<{ me?: Record<string, unknown> } | null>('/me/bootstrap'),
    kyaraApi<RawPack[]>('/packs', { auth: false }).catch((): RawPack[] => []),
    ensureCatalog(false),
    kyaraApi<{ golden?: { every?: number } } | null>('/config', { auth: false }).catch(() => null),
    kyaraApi<{ items?: ApiListing[] } | null>(`/market/listings?characterId=${characterId}&type=fixed&sort=price_asc&pageSize=20`),
    kyaraApi<Array<{ characterId?: number; qty?: number }> | null>('/me/collection?lean=1')
  ]);
  const card = catalog?.get(characterId);
  if (!card) throw new Error('Carte inconnue.');
  const me = (boot?.me || boot || {}) as Record<string, unknown>;
  const pools = await ensurePackPools(Array.isArray(packs) ? packs : [], false);
  const offer = (listings?.items || [])
    .filter((l) => !l.isMine && Number(l.price) > 0)
    .sort((a, b) => Number(a.price) - Number(b.price))[0];
  const listing = offer ? { id: String(offer.id), price: Number(offer.price) } : null;
  const plan = planCardGoal({
    characterId,
    rarity: card.rarity as Rarity,
    packs: Array.isArray(packs) ? packs : [],
    pools,
    rarityOf: (id) => catalog.get(id)?.rarity as Rarity | undefined,
    marketPrice: listing?.price ?? null,
    budget,
    freePacks: Number(me.freePacks) || 0,
    pity: Number(me.pity) || 0,
    goldenEvery: config?.golden?.every
  });
  const isOwned = (collection || []).some((e) => Number(e.characterId) === characterId && Number(e.qty) > 0);
  return { plan, name: String(card.name || `Carte #${characterId}`), chakra: Number(me.chakra) || 0, listing, isOwned };
}

/**
 * Opens the pack until the card comes or the budget is spent, ten at a time.
 * shortcut: a paid opening sends maxChakra as its cap, never seen on a real paid pack; check the first run.
 */
export async function openForCard(characterId: number, name: string, route: CardGoalPlan['packs'][number], budget: number): Promise<CardGoalResult> {
  let opened = 0;
  let spent = 0;
  let free = route.usesFreePacks ? route.packsInBudget : Infinity;
  while (!isInterrupted()) {
    const left = route.price > 0 ? Math.floor((budget - spent) / route.price) : free;
    const count = Math.min(10, left);
    if (count < 1) return { opened, spent, isFound: false, stop: route.price > 0 ? 'Budget dépensé.' : 'Plus de packs gratuits.' };
    const res = await fallbackApiOpenBooster(route.packId, route.name, count, count * route.price);
    if (!res.openedCount) return { opened, spent, isFound: false, stop: "Kyara n'a ouvert aucun booster." };
    opened += res.openedCount;
    spent += res.openedCount * route.price;
    free -= res.openedCount;
    if (res.pulledIds?.includes(characterId)) {
      await appendJournal('open', `Objectif atteint : ${name} obtenue après ${opened} booster(s) (${spent} ◆)`, { characterId, name });
      return { opened, spent, isFound: true };
    }
  }
  return { opened, spent, isFound: false, stop: 'Interrompu.' };
}

/** The free pack most likely to give the card of the goal, or null when there is none to prefer. */
export async function freePackForGoal(): Promise<string | null> {
  const { goal } = state.currentSettings;
  if (goal?.kind !== 'card' || runtimeCache.ownedIds?.has(goal.characterId)) return null;
  const read = await readCardGoal(goal.characterId, goal.budget).catch(() => null);
  return (!read?.isOwned && read?.plan.packs.find((r) => r.usesFreePacks)?.packId) || null;
}
