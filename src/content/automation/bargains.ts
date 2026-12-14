import type { CollectionEntry, MarketDeal } from '../../types/kyara';
import { rankBargains } from '../../lib/analytics/trading';
import { kyaraApi } from '../api';
import { getLastScannedListingsCount, scanMarketDealsInternal } from '../scanner';
import { state } from '../state';
import { loadFlips } from './flips';

/** Chakra left above the reserve the player wants to keep. */
export async function readSpendable(): Promise<number> {
  const bootstrap = await kyaraApi<{ me?: { chakra?: number } } | null>('/me/bootstrap');
  return Number(bootstrap?.me?.chakra) - (Number(state.currentSettings.autoMarketReserveChakra) || 0);
}

/**
 * Undervalued offers the player can afford. Protected cards could not be resold, and a card has one purchase to resell at a time.
 * shortcut: Kyara cannot sort by discount, so only its newest and cheapest pages are read. Read more pages if good offers are missed.
 */
export async function findBargains(): Promise<{ bargains: MarketDeal[]; scannedListings: number }> {
  const [collection, spendable, flips, stored] = await Promise.all([
    kyaraApi<CollectionEntry[] | null>('/me/collection?lean=1'),
    readSpendable(),
    loadFlips(),
    chrome.storage.local.get('kmPinnedCards')
  ]);
  if (!Array.isArray(collection) || !Number.isFinite(spendable)) throw new Error('Collection ou solde indisponible. Réessaie dans un instant.');
  const owned = new Set(collection.filter((e) => Number(e.qty) > 0).map((e) => Number(e.characterId)));
  const pinned = [...((stored.kmPinnedCards as number[] | undefined) || []), ...collection.filter((e) => e.pinned).map((e) => e.characterId)];
  const deals = await scanMarketDealsInternal(owned, new Map(), 0, { isDeep: true });
  const scannedListings = getLastScannedListingsCount();
  if (!scannedListings) throw new Error('Le marché est illisible pour le moment. Réessaie dans un instant.');
  return { bargains: rankBargains(deals, spendable, new Set([...pinned.map(Number), ...flips.keys()])), scannedListings };
}
