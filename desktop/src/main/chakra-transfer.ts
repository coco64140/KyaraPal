import type { AccountSnapshot, CatalogCard } from '../shared/types';

/** The cheapest rarities are given first in return for chakra. */
const TRANSFER_RARITY = 'CURELM';
export const TRANSFER_BUSY = 'Des échanges entre comptes sont en cours, réessaie dans une minute.';

export type TransferResult = { ok: boolean; error?: string; cardName?: string };

export interface TransferDeps {
  getSnapshots: () => AccountSnapshot[];
  getCatalog: () => CatalogCard[];
  /** Chakra that can still be sent before Kyara's 48 h gift cap. */
  quotaLeft: () => number;
  sendCommand: (accountId: string, command: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string; tradeId?: unknown } | null>;
  /** The trade went through: count it in the cap. */
  onSent: () => void;
}

/** The receiver's commonest free duplicate: what it hands over in return for the chakra. */
export function transferCard(snapshots: AccountSnapshot[], catalog: CatalogCard[], toAccountId: string): CatalogCard | null {
  const snap = snapshots.find((a) => a.account.id === toAccountId);
  if (!snap) return null;
  const pinned = new Set(snap.pinnedCards.map(Number));
  const counts = snap.ownedCounts || {};
  return catalog
    .filter((c) => (counts[Number(c.id)] ?? 0) > 1 && !pinned.has(Number(c.id)))
    .sort((a, b) => TRANSFER_RARITY.indexOf(a.rarity) - TRANSFER_RARITY.indexOf(b.rarity))[0] ?? null;
}

/**
 * Sends `amount` ◆ from one account to another. Kyara has no plain chakra gift: the receiver offers one of its
 * spare duplicates for `amount` ◆ and the payer accepts. It counts in the 48 h gift cap like a gift.
 */
export async function transferChakra(deps: TransferDeps, fromAccountId: string, toAccountId: string, amount: number): Promise<TransferResult> {
  const snaps = deps.getSnapshots();
  const from = snaps.find((a) => a.account.id === fromAccountId);
  const to = snaps.find((a) => a.account.id === toAccountId);
  if (!from || !to || from === to) return { ok: false, error: 'Compte introuvable.' };
  if (!Number.isInteger(amount) || amount < 1) return { ok: false, error: 'Montant invalide.' };
  const toUserId = to.dashboard?.me?.id;
  if (from.needsLogin || to.needsLogin || typeof toUserId !== 'string' || !toUserId) return { ok: false, error: 'Les deux comptes doivent être connectés.' };
  if (amount > deps.quotaLeft()) return { ok: false, error: `Plafond Kyara de 48 h atteint : ${deps.quotaLeft()} ◆ envoyables pour le moment.` };
  if (amount > Number(from.dashboard?.me?.chakra ?? 0)) return { ok: false, error: `${from.account.name} n'a pas assez de chakra.` };
  const card = transferCard(snaps, deps.getCatalog(), toAccountId);
  if (!card) return { ok: false, error: `${to.account.name} n'a aucun doublon libre à donner en échange.` };

  const label = `${amount} ◆ ${from.account.name} → ${to.account.name} (contre ${card.name})`;
  const created = await deps.sendCommand(toAccountId, {
    type: 'km:cmd:trade-create',
    toUserId: from.dashboard?.me?.id,
    give: { cards: [{ characterId: Number(card.id), qty: 1 }], chakra: 0 },
    want: { cards: [], chakra: amount },
    label
  });
  if (!created?.ok || !created?.tradeId) return { ok: false, error: created?.error || 'Échange non créé.' };
  const accepted = await deps.sendCommand(fromAccountId, { type: 'km:cmd:trade-accept', tradeId: created.tradeId, label });
  if (!accepted?.ok) {
    await deps.sendCommand(toAccountId, { type: 'km:cmd:trade-cancel', tradeId: created.tradeId }).catch(() => {});
    return { ok: false, error: accepted?.error || 'Échange non accepté.' };
  }
  // shortcut: the whole amount is counted in the cap, the card given back is not deducted.
  deps.onSent();
  return { ok: true, cardName: card.name };
}
