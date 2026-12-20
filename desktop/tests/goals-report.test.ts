import { describe, expect, it } from 'vitest';
import type { Goal } from '../../src/types/settings';
import type { AccountSnapshot } from '../src/shared/types';
import { attentionItems } from '../src/renderer/attention';
import { buildGoalReport, etaLabel } from '../src/renderer/goals-report';

const now = Date.now();
const account = (goal: Goal | null, chakra: number, over: { earned?: number; deals?: unknown[]; dashboard?: object } = {}) =>
  ({
    account: { id: 'a', name: 'A' }, bestPulls: [], journal: [],
    settings: { masterEnabled: true, goal, autoMarketReserveChakra: 200 },
    dashboard: { authenticated: true, me: { id: 1, chakra }, ...over.dashboard },
    cumulativeStats: { hourlyHistory: [{ hourTs: now, salesChakra: over.earned ?? 0, recycleChakra: 0 }] },
    deals: over.deals ?? []
  }) as unknown as AccountSnapshot;
const series = (missingCount: number) => ({ goalSeries: { series: 'Saga', owned: 5 - missingCount, total: 5, missingCount, completionPct: 80, estimatedCostToComplete: missingCount * 300, missingCards: [] } });

describe('buildGoalReport', () => {
  it('has nothing to say without a goal', () => {
    expect(buildGoalReport(account(null, 100), now)).toBeNull();
  });

  it('counts what is above the reserve for purchases, and the whole balance when saving', () => {
    expect(buildGoalReport(account({ kind: 'series', series: 'Saga' }, 500, { earned: 100, dashboard: series(2) }), now))
      .toMatchObject({ ready: true, done: false, cost: 600, have: 300, short: 300, perDay: 100, days: 3 });
    expect(buildGoalReport(account({ kind: 'chakra', amount: 1000 }, 500, { earned: 100 }), now)).toMatchObject({ have: 500, short: 500, days: 5, pct: 50 });
  });

  it('takes the price of resold cards off the daily gain', () => {
    const deals = [{ paid: 80, soldAt: now - 1000 }, { paid: 900, soldAt: now - 2 * 86_400_000 }, { paid: 50 }];
    expect(buildGoalReport(account({ kind: 'chakra', amount: 1000 }, 500, { earned: 100, deals }), now)).toMatchObject({ perDay: 20, days: 25 });
    expect(buildGoalReport(account({ kind: 'chakra', amount: 1000 }, 500), now)?.days).toBeNull();
  });

  it('waits for figures of the chosen series instead of showing those of another one', () => {
    expect(buildGoalReport(account({ kind: 'series', series: 'Other' }, 500, { dashboard: series(0) }), now)).toMatchObject({ ready: false, done: false });
  });

  it('tells the player when a goal is reached', () => {
    const done = account({ kind: 'series', series: 'Saga' }, 500, { dashboard: series(0) });
    expect(buildGoalReport(done, now)?.done).toBe(true);
    expect(attentionItems([done]).map((i) => i.action)).toEqual(['goal']);
    expect(attentionItems([account({ kind: 'chakra', amount: 1000 }, 500)])).toEqual([]);
  });

  it('never gives a precise date it cannot back', () => {
    expect([null, 0, 1, 400].map((d) => etaLabel(d, now))).toEqual(['Date inconnue', 'Dès maintenant', "D'ici demain", "Dans plus d'un an"]);
  });
});

it('follows one card until it is in the collection', () => {
  const goal: Goal = { kind: 'card', characterId: 9, name: 'Gojo', budget: 1_000 };
  const snap = account(goal, 700, { earned: 100 });
  expect(buildGoalReport(snap, now)).toMatchObject({ done: false, have: 500, pct: 50, days: 5 });
  expect(buildGoalReport({ ...snap, ownedIds: [9] }, now)).toMatchObject({ done: true, pct: 100 });
});
