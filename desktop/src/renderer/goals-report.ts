import type { RenaissanceSummary, SeriesProgress } from '../../../src/types/kyara';
import { normalizeSettings, type Goal } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import { buildEconomyReport } from './economy-analytics';
import { chakra } from '../shared/format';

const DAY_MS = 86_400_000;

export interface GoalReport {
  goal: Goal;
  /** False until the account has been read again after the goal was chosen. */
  ready: boolean;
  done: boolean;
  pct: number;
  /** What is left to pay, or the amount to gather. */
  cost: number;
  /** Chakra the pilot may use: the balance minus the reserve, or the whole balance when saving. */
  have: number;
  short: number;
  perDay: number;
  /** Days until the chakra is there: 0 now, null when nothing is being earned. */
  days: number | null;
  series?: SeriesProgress;
  renaissance?: RenaissanceSummary;
}

export const goalLabel = (goal: Goal): string =>
  goal.kind === 'series' ? `Finir ${goal.series}` : goal.kind === 'renaissance' ? 'Préparer la renaissance' : goal.kind === 'card' ? `Obtenir ${goal.name}` : `Réunir ${chakra(goal.amount)}`;

export function buildGoalReport(snap: AccountSnapshot, now = Date.now()): GoalReport | null {
  const { goal, autoMarketReserveChakra } = normalizeSettings(snap.settings);
  if (!goal) return null;
  const d = snap.dashboard;
  const balance = Number(d?.me?.chakra ?? 0);
  // Older snapshots may hold a partial summary.
  const renaissance = goal.kind === 'renaissance' && d?.renaissance?.byRarity ? (d.renaissance as RenaissanceSummary) : undefined;
  const series = goal.kind === 'series' && d?.goalSeries?.series === goal.series ? (d.goalSeries as SeriesProgress) : undefined;

  const have = goal.kind === 'chakra' ? balance : Math.max(0, balance - autoMarketReserveChakra);

  let ready = Boolean(d?.me);
  let done = false;
  let pct = 0;
  let cost = 0;
  if (goal.kind === 'chakra') {
    cost = goal.amount;
    done = ready && balance >= cost;
    pct = Math.min(100, Math.floor((balance / cost) * 100));
  } else if (goal.kind === 'card') {
    cost = goal.budget;
    done = (snap.ownedIds || []).some((id) => Number(id) === goal.characterId);
    pct = done ? 100 : Math.min(100, Math.floor((have / cost) * 100));
  } else if (goal.kind === 'series') {
    ready = Boolean(series);
    done = series?.missingCount === 0;
    pct = series?.completionPct ?? 0;
    cost = series?.estimatedCostToComplete ?? 0;
  } else {
    ready = Boolean(renaissance);
    done = Boolean(renaissance?.ready) && (renaissance?.boostersOpened ?? 0) >= (renaissance?.boostersTarget ?? 0);
    pct = renaissance?.overallPct ?? 0;
    cost = renaissance?.estimatedRemainingCost ?? 0;
  }

  const short = Math.max(0, cost - have);
  // A resale only earns its margin, so what the card cost is taken off.
  const resaleCost = (snap.deals || []).reduce((sum, deal) => sum + (deal.soldAt && now - deal.soldAt < DAY_MS ? deal.paid : 0), 0);
  const perDay = Math.max(0, buildEconomyReport([snap], now).last24hTotal - resaleCost);
  const days = short === 0 ? 0 : perDay > 0 ? Math.ceil(short / perDay) : null;
  return { goal, ready, done, pct, cost, have, short, perDay, days, series, renaissance };
}

export function etaLabel(days: number | null, now = Date.now()): string {
  if (days === null) return 'Date inconnue';
  if (days === 0) return 'Dès maintenant';
  if (days === 1) return "D'ici demain";
  if (days > 365) return "Dans plus d'un an";
  return `Vers le ${new Date(now + days * DAY_MS).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
}
