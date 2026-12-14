import type { JournalItem } from '../../../src/types/journal';
import { chakra, plural } from '../shared/format';
import type { AccountSnapshot, StoredBestPull } from '../shared/types';

const COUNTERS = [
  'chakraFromSales', 'chakraFromRecycle', 'cardsSold', 'cardsRecycled', 'boostersOpenedCount', 'newCardsPulledCount',
  'mythicsPulledCount', 'legendariesPulledCount'
] as const;
type Counters = Record<(typeof COUNTERS)[number], number>;

/** Counters of every account when the player was last seen. */
export interface Visit {
  at: number;
  accounts: Record<string, Counters & { startedAt: number }>;
}

export interface AwayReport {
  since: number;
  gained: number;
  sold: number;
  recycled: number;
  opened: number;
  newCards: number;
  mythics: number;
  legendaries: number;
  bought: number;
  spent: number;
  /** The journal no longer reaches back to the last visit, so purchases and problems are a minimum. */
  partial: boolean;
  pulls: Array<{ pull: StoredBestPull; accountName: string }>;
  /** Most frequent first. */
  problems: Array<{ text: string; count: number }>;
  isEmpty: boolean;
}

/** Same limit as JOURNAL_MAX in src/content/journal.ts. */
const JOURNAL_MAX = 500;

const readCounters = (snap: AccountSnapshot) => {
  const stats = snap.cumulativeStats || {};
  return { ...(Object.fromEntries(COUNTERS.map((k) => [k, Number(stats[k]) || 0])) as Counters), startedAt: Number(stats.startedAt) || 0 };
};

export const takeVisit = (accounts: AccountSnapshot[], now = Date.now()): Visit => ({
  at: now,
  accounts: Object.fromEntries(accounts.map((a) => [a.account.id, readCounters(a)]))
});

function purchase(entry: JournalItem): { qty: number; price: number } {
  const d = entry.details as { price?: number; qty?: number; dryRun?: boolean } | null | undefined;
  if (entry.type !== 'buy' || !d || d.dryRun || !(Number(d.price) > 0)) return { qty: 0, price: 0 };
  return { qty: Number(d.qty ?? 1), price: Number(d.price) };
}

export function buildAwayReport(accounts: AccountSnapshot[], visit: Visit): AwayReport {
  const sum = Object.fromEntries(COUNTERS.map((k) => [k, 0])) as Counters;
  const pulls: AwayReport['pulls'] = [];
  const problems = new Map<string, number>();
  let bought = 0;
  let spent = 0;
  let partial = false;

  for (const snap of accounts) {
    const before = visit.accounts[snap.account.id];
    if (before) {
      const now = readCounters(snap);
      // Counters restart from zero when the player resets them.
      const isReset = now.startedAt !== before.startedAt;
      for (const k of COUNTERS) sum[k] += Math.max(0, now[k] - (isReset ? 0 : before[k]));
    }
    const journal = snap.journal || [];
    if (journal.length >= JOURNAL_MAX && Number(journal.at(-1)?.ts) > visit.at) partial = true;
    for (const entry of journal) {
      if (Number(entry.ts) <= visit.at) continue;
      const { qty, price } = purchase(entry);
      bought += qty;
      spent += price;
      if (entry.type === 'error' || entry.type === 'warn') problems.set(entry.message, (problems.get(entry.message) || 0) + 1);
    }
    for (const pull of snap.bestPulls || []) {
      if ((pull.rarity === 'M' || pull.rarity === 'L') && Number(pull.pulledAt) > visit.at) pulls.push({ pull, accountName: snap.account.name });
    }
  }

  return {
    since: visit.at,
    gained: sum.chakraFromSales + sum.chakraFromRecycle,
    sold: sum.cardsSold,
    recycled: sum.cardsRecycled,
    opened: sum.boostersOpenedCount,
    newCards: sum.newCardsPulledCount,
    mythics: sum.mythicsPulledCount,
    legendaries: sum.legendariesPulledCount,
    bought,
    spent,
    partial,
    pulls: pulls
      .sort((a, b) => Number(b.pull.rarity === 'M') - Number(a.pull.rarity === 'M') || Number(b.pull.medianPrice || 0) - Number(a.pull.medianPrice || 0))
      .slice(0, 5),
    problems: [...problems].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count),
    isEmpty: COUNTERS.every((k) => sum[k] === 0) && bought === 0 && pulls.length === 0 && problems.size === 0
  };
}

/** The journal may miss older purchases, so the net gain is then the highest it can be. */
export const awayGain = (r: AwayReport): string =>
  r.gained > 0 || r.spent > 0 ? `${r.gained > 0 ? '+' : ''}${chakra(r.gained)} gagnés (net : ${chakra(r.gained - r.spent)}${r.partial ? ' au plus' : ''})` : 'Aucun chakra gagné';

/** One short line per kind of event, without those that did not happen. */
export const awayFigures = (r: AwayReport): string[] => ([
  [r.sold, plural(r.sold, 'carte vendue', 'cartes vendues')],
  [r.recycled, plural(r.recycled, 'carte recyclée', 'cartes recyclées')],
  [r.opened, plural(r.opened, 'booster ouvert', 'boosters ouverts')],
  [r.newCards, plural(r.newCards, 'nouvelle carte', 'nouvelles cartes')],
  [r.mythics, plural(r.mythics, 'mythique')],
  [r.legendaries, plural(r.legendaries, 'légendaire')],
  [r.bought, `${r.partial ? 'au moins ' : ''}${plural(r.bought, 'carte achetée', 'cartes achetées')} pour ${chakra(r.spent)}`]
] as Array<[number, string]>).filter(([n]) => n > 0).map(([, text]) => text);

/** "hier à 22:14", "à 09:30" or "le 3 décembre à 18:00". */
export function sinceLabel(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return `à ${time}`;
  if (at >= new Date(midnight).setDate(new Date(midnight).getDate() - 1)) return `hier à ${time}`;
  return `le ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} à ${time}`;
}
