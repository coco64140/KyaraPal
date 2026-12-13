import type { CollectionEntry, Flip } from '../../types/kyara';

const FLIPS_KEY = 'kmFlips';
const FLIP_TTL_MS = 30 * 24 * 3600 * 1000;

/**
 * Cards bought to be resold while a copy was already owned. Kyara locks the bought copy for a while,
 * so the older copy is the one to sell, and neither may be recycled in the meantime.
 */
export async function loadFlips(now = Date.now()): Promise<Map<number, Flip>> {
  const stored = (await chrome.storage.local.get(FLIPS_KEY)) as Record<string, Record<string, Flip> | undefined>;
  const flips = new Map<number, Flip>();
  for (const [id, flip] of Object.entries(stored?.[FLIPS_KEY] || {})) {
    if (flip && Number(flip.qty) > 0 && now - Number(flip.at) < FLIP_TTL_MS) flips.set(Number(id), flip);
  }
  return flips;
}

async function updateFlips(change: (flips: Map<number, Flip>) => void): Promise<void> {
  await navigator.locks.request('kyara-manager-flips', async () => {
    const flips = await loadFlips();
    change(flips);
    await chrome.storage.local.set({ [FLIPS_KEY]: Object.fromEntries(flips) });
  });
}

export function recordFlip(characterId: number, paid: number, target: number): Promise<void> {
  return updateFlips((flips) => {
    const prev = flips.get(characterId);
    flips.set(characterId, {
      qty: (prev?.qty || 0) + 1,
      paid: Math.max(paid, prev?.paid || 0),
      target: Math.max(target, prev?.target || 0),
      at: Date.now()
    });
  });
}

/** One copy was sold: the resale is done and the copy left follows the normal rules again. */
export function settleFlip(characterId: number): Promise<void> {
  return updateFlips((flips) => {
    const flip = flips.get(Number(characterId));
    if (!flip) return;
    if (flip.qty > 1) flips.set(Number(characterId), { ...flip, qty: flip.qty - 1 });
    else flips.delete(Number(characterId));
  });
}

export function withFlip(entry: CollectionEntry, flips: Map<number, Flip>): CollectionEntry {
  const flip = flips.get(Number(entry.characterId ?? entry.id));
  return flip ? { ...entry, flip } : entry;
}
