import type { Rarity, ResaleDeal } from '../../../src/types/kyara';
import { dealGain, isDealTracked } from '../../../src/lib/analytics/resale';
import { DAILY_FLOOR, DAILY_GOAL, gainToday } from '../../../src/lib/analytics/trading';
import { normalizeSettings } from '../../../src/types/settings';
import { chakra } from '../shared/format';
import type { AccountSnapshot } from '../shared/types';

/** listed: on the market. waiting: not listed yet. dropped: unsold after 30 days, back to the normal rules. */
export type DealStatus = 'listed' | 'waiting' | 'sold' | 'dropped';

export interface DealRow extends ResaleDeal {
  accountName: string;
  status: DealStatus;
  /** Sale price, asked price, or the one planned at purchase. */
  price: number;
  /** Real once sold, expected before. */
  gain: number;
  /** Why a waiting card cannot be listed. */
  blocked?: string;
}

export interface DealsReport {
  rows: DealRow[];
  gain: number;
  sold: number;
  losses: number;
  /** Chakra spent on cards still to be sold. */
  tied: number;
  open: number;
  byRarity: Array<{ rarity: Rarity; gain: number; sold: number }>;
}

/** Where the account stands against its trading targets of the day. */
export function tradingDay(snap: AccountSnapshot, now = Date.now()): { gain: number; status: string; warning?: string } {
  const s = normalizeSettings(snap.settings);
  const gain = gainToday(snap.deals || [], now);
  const goal = Math.min(DAILY_GOAL, s.tradingDailyMax!);
  const needed = Math.ceil((goal * 100) / s.tradingMinRate!);
  return {
    gain,
    status: gain >= s.tradingDailyMax! ? 'maximum du jour atteint'
      : gain >= goal ? `objectif de ${chakra(goal)} atteint`
      : gain >= DAILY_FLOOR ? `minimum de ${chakra(DAILY_FLOOR)} atteint, objectif ${chakra(goal)}`
      : `minimum ${chakra(DAILY_FLOOR)}, objectif ${chakra(goal)}`,
    warning: s.dailyBuyBudget! > 0 && s.dailyBuyBudget! < needed
      ? `À ${s.tradingMinRate} % de bénéfice, gagner ${chakra(goal)} demande ${chakra(needed)} d'achats. Ton plafond est de ${chakra(s.dailyBuyBudget!)} par jour.`
      : undefined
  };
}

const STATUS_ORDER: DealStatus[] = ['waiting', 'listed', 'sold', 'dropped'];
const RARITIES: Rarity[] = ['M', 'L', 'E', 'R', 'U', 'C'];

/** Why the pilot cannot put anything on sale. */
export function blockedReason({ settings }: AccountSnapshot): string | undefined {
  if (!settings.masterEnabled) return 'Pilote en pause';
  if (settings.autoSellEnabled === false) return 'Vente automatique éteinte';
  if (settings.dryRun) return 'Simulation active';
  return undefined;
}

export function buildDealsReport(accounts: AccountSnapshot[], now = Date.now()): DealsReport {
  const rows = accounts.flatMap((snap) => {
    const asked = new Map<number, number[]>();
    for (const l of snap.dashboard?.activeListings || []) {
      const id = Number((l as { character?: { id?: number } }).character?.id ?? l.characterId);
      asked.set(id, [...(asked.get(id) || []), Number(l.price) || 0]);
    }
    // Oldest first: a sale closes the oldest purchase of a card, so that one gets the first listing.
    return [...(snap.deals || [])].sort((a, b) => a.at - b.at).map((deal): DealRow => {
      const base = { ...deal, accountName: snap.account.name };
      if (deal.soldAt) return { ...base, status: 'sold', price: deal.soldFor ?? 0, gain: dealGain(deal, deal.soldFor ?? 0) };
      if (!isDealTracked(deal, now)) return { ...base, status: 'dropped', price: deal.target, gain: 0 };
      const listed = asked.get(deal.characterId)?.shift();
      const price = listed ?? deal.target;
      return { ...base, status: listed ? 'listed' : 'waiting', price, gain: dealGain(deal, price), blocked: listed ? undefined : blockedReason(snap) };
    });
  });
  // A lone sale gave a card away for its price: that is not a gain.
  const sold = rows.filter((r) => r.status === 'sold' && !r.isLone);
  const open = rows.filter((r) => !r.isLone && (r.status === 'listed' || r.status === 'waiting'));
  const sum = (list: DealRow[], key: 'gain' | 'paid') => list.reduce((total, r) => total + r[key], 0);
  return {
    rows: rows.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (b.soldAt ?? b.at) - (a.soldAt ?? a.at)),
    gain: sum(sold, 'gain'),
    sold: sold.length,
    losses: sold.filter((r) => r.gain < 0).length,
    tied: sum(open, 'paid'),
    open: open.length,
    byRarity: RARITIES.flatMap((rarity) => {
      const of = sold.filter((r) => r.rarity === rarity);
      return of.length ? [{ rarity, gain: sum(of, 'gain'), sold: of.length }] : [];
    })
  };
}
