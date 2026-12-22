import type { AccountSnapshot } from '../shared/types';

export const TRANSFER_BUSY = 'Des échanges entre comptes sont en cours, réessaie dans une minute.';
/** Kyara refuses a trade with nothing in return: the receiver gives this much back. */
export const TRANSFER_RETURN = 1;

export type TransferResult = { ok: boolean; error?: string };

export interface TransferDeps {
  getSnapshots: () => AccountSnapshot[];
  /** Chakra that can still be sent before Kyara's 48 h gift cap. */
  quotaLeft: () => number;
  sendCommand: (accountId: string, command: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string; tradeId?: unknown } | null>;
  /** The trade went through: count it in the cap. */
  onSent: () => void;
}

/**
 * Sends `amount` ◆ from one account to another. Kyara has no plain chakra gift: the payer offers `amount` ◆ for 1 ◆
 * and the receiver accepts. No card moves. It counts in the 48 h gift cap like a gift.
 */
export async function transferChakra(deps: TransferDeps, fromAccountId: string, toAccountId: string, amount: number): Promise<TransferResult> {
  const snaps = deps.getSnapshots();
  const from = snaps.find((a) => a.account.id === fromAccountId);
  const to = snaps.find((a) => a.account.id === toAccountId);
  if (!from || !to || from === to) return { ok: false, error: 'Compte introuvable.' };
  if (!Number.isInteger(amount) || amount <= TRANSFER_RETURN) return { ok: false, error: 'Montant invalide : 2 ◆ au minimum.' };
  const toUserId = to.dashboard?.me?.id;
  if (from.needsLogin || to.needsLogin || typeof toUserId !== 'string' || !toUserId) return { ok: false, error: 'Les deux comptes doivent être connectés.' };
  if (amount > deps.quotaLeft()) return { ok: false, error: `Plafond Kyara de 48 h atteint : ${deps.quotaLeft()} ◆ envoyables pour le moment.` };
  if (amount > Number(from.dashboard?.me?.chakra ?? 0)) return { ok: false, error: `${from.account.name} n'a pas assez de chakra.` };
  if (Number(to.dashboard?.me?.chakra ?? 0) < TRANSFER_RETURN) return { ok: false, error: `${to.account.name} doit avoir au moins 1 ◆ à donner en échange.` };

  const label = `${amount} ◆ ${from.account.name} → ${to.account.name} (contre ${TRANSFER_RETURN} ◆)`;
  const created = await deps.sendCommand(fromAccountId, {
    type: 'km:cmd:trade-create',
    toUserId,
    give: { cards: [], chakra: amount },
    want: { cards: [], chakra: TRANSFER_RETURN },
    label
  });
  if (!created?.ok || !created?.tradeId) return { ok: false, error: created?.error || 'Échange non créé.' };
  const accepted = await deps.sendCommand(toAccountId, { type: 'km:cmd:trade-accept', tradeId: created.tradeId, label });
  if (!accepted?.ok) {
    await deps.sendCommand(fromAccountId, { type: 'km:cmd:trade-cancel', tradeId: created.tradeId }).catch(() => {});
    return { ok: false, error: accepted?.error || 'Échange non accepté.' };
  }
  deps.onSent();
  return { ok: true };
}
