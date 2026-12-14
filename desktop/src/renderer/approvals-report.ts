import { DECISION_MS, isApprovalLive, type Approval } from '../../../src/lib/approvals';
import type { Rarity } from '../../../src/types/kyara';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import { chakra, num } from '../shared/format';

export interface ApprovalRow extends Approval {
  accountId: string;
  accountName: string;
}

/** Requests of every account, newest first, then the answers still in force. */
export function listApprovals(accounts: AccountSnapshot[], now = Date.now()): { pending: ApprovalRow[]; decided: ApprovalRow[] } {
  const rows = accounts
    .flatMap((snap) => (snap.approvals || []).map((a): ApprovalRow => ({ ...a, accountId: snap.account.id, accountName: snap.account.name })))
    .filter((a) => isApprovalLive(a, now))
    .sort((a, b) => b.at - a.at);
  return { pending: rows.filter((a) => a.status === 'pending'), decided: rows.filter((a) => a.status !== 'pending') };
}

export const requestLabel = (a: Approval): string =>
  a.kind === 'sell' ? `Vendre à ${chakra(a.amount)}`
    : a.kind === 'buy' ? `${a.isRisky ? 'Trade risqué du jour : racheter' : a.target ? 'Vendre le tien et racheter' : 'Acheter'} à ${chakra(a.amount)}`
    : `Recycler ${a.qty > 1 ? `${num(a.qty)} exemplaires` : 'un exemplaire'} pour ${chakra(a.amount)}`;

export function decisionLabel(a: Approval): string {
  const until = new Date(a.at + DECISION_MS).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  if (a.status === 'accepted') return `${a.kind === 'sell' ? 'Vente acceptée' : 'Recyclage accepté'} jusqu'au ${until}`;
  return a.kind === 'buy' ? `Pas d'achat à ${chakra(a.amount)} ou plus jusqu'au ${until}` : `Ni vendue ni recyclée jusqu'au ${until}`;
}

const PLURALS: Record<Rarity, string> = { C: 'communes', U: 'peu communes', R: 'rares', E: 'épiques', L: 'légendaires', M: 'mythiques' };

/** The rule to relax so that the pilot stops asking for this case. */
export function alwaysAccept(a: Approval, raw: Partial<KyaraSettings>): { label: string; patch: Partial<KyaraSettings> } {
  const s = normalizeSettings(raw);
  if (a.kind === 'buy') return { label: `Accepter et ne plus demander jusqu'à ${chakra(a.amount)}`, patch: { askBeforeBuyAbove: a.amount } };
  const key = a.kind === 'sell' ? 'askBeforeSellRarities' : 'askBeforeRecycleRarities';
  return {
    label: `Accepter et toujours ${a.kind === 'sell' ? 'vendre' : 'recycler'} les ${PLURALS[a.rarity as Rarity]}`,
    patch: { [key]: s[key]!.filter((r) => r !== a.rarity) }
  };
}

export const spentToday = (snap: AccountSnapshot, now = new Date()): number =>
  snap.buySpent?.day === now.toDateString() ? snap.buySpent.amount : 0;
