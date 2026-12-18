import type { KyaraSettings } from '../types/settings';

export type ApprovalKind = 'sell' | 'recycle' | 'buy';

/** Something the pilot wants to do and the player's answer. One per card, with purchases kept apart. */
export interface Approval {
  kind: ApprovalKind;
  characterId: number;
  name: string;
  rarity: string;
  qty: number;
  /** Asking price, purchase price, or chakra gained by recycling. */
  amount: number;
  listingId?: string;
  /** Resale price aimed at, for a card bought to be resold (kind 'buy') or being resold (kind 'sell'). */
  target?: number;
  /** A risky trade. */
  isRisky?: boolean;
  /** Last time the pilot asked, then the time of the answer. */
  at: number;
  status: 'pending' | 'accepted' | 'refused';
}

const HOUR_MS = 3_600_000;
/** How long an answer holds. */
export const DECISION_MS = 7 * 24 * HOUR_MS;

/** A request the pilot stopped renewing is out of date: the listing is gone or the card is no longer spare. */
export function isApprovalLive(a: Approval, now = Date.now()): boolean {
  return now - a.at < (a.status !== 'pending' ? DECISION_MS : a.kind === 'buy' ? 2 * HOUR_MS : 24 * HOUR_MS);
}

export const isSameSlot = (a: Pick<Approval, 'kind' | 'characterId'>, b: Pick<Approval, 'kind' | 'characterId'>): boolean =>
  a.characterId === b.characterId && (a.kind === 'buy') === (b.kind === 'buy');

function hasRule(r: Pick<Approval, 'kind' | 'rarity' | 'amount' | 'target' | 'isRisky'>, s: Partial<KyaraSettings>): boolean {
  // The player let risky trades go without asking: their stake and daily maximum bound them.
  if (r.kind === 'buy') return !r.isRisky && Number(s.askBeforeBuyAbove) > 0 && r.amount > Number(s.askBeforeBuyAbove);
  // Reselling is what the card was bought for.
  if (r.kind === 'sell' && r.target) return false;
  const rarities: readonly string[] = (r.kind === 'sell' ? s.askBeforeSellRarities : s.askBeforeRecycleRarities) || [];
  return rarities.includes(r.rarity);
}

/**
 * What the pilot may do now. A refusal protects the card from both selling and recycling, whatever the rules
 * say; a refused purchase is only offered again at a lower price.
 */
export function approvalState(
  list: Approval[],
  r: Pick<Approval, 'kind' | 'characterId' | 'rarity' | 'amount' | 'qty' | 'target' | 'isRisky'>,
  settings: Partial<KyaraSettings>,
  now = Date.now()
): 'go' | 'ask' | 'no' {
  const known = list.find((a) => isSameSlot(a, r) && isApprovalLive(a, now));
  if (known?.status === 'refused' && (r.kind !== 'buy' || r.amount >= known.amount)) return 'no';
  if (!hasRule(r, settings)) return 'go';
  return known?.status === 'accepted' && known.kind === r.kind && r.qty <= known.qty ? 'go' : 'ask';
}
