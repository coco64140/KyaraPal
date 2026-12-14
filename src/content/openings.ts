import type { PackOpenResult, StoredOpening } from './types';

const KEPT = 3;

/** Call before the pull itself is recorded: whoever is told of the mythic then finds its booster. */
export async function recordMythicOpenings(packId: string | undefined, results: PackOpenResult[]): Promise<void> {
  const found = results.filter((r) => r.cards?.some((c) => c.rarity === 'M'));
  if (!packId || !found.length) return;
  try {
    const { kmMythicOpenings } = (await chrome.storage.local.get('kmMythicOpenings')) as { kmMythicOpenings?: StoredOpening[] };
    // The account's profile comes with the answer: it has no use here.
    const added = found.map((r) => ({ at: Date.now(), packId, result: { ...r, user: undefined } }));
    await chrome.storage.local.set({ kmMythicOpenings: [...added, ...(Array.isArray(kmMythicOpenings) ? kmMythicOpenings : [])].slice(0, KEPT) });
  } catch {}
}
