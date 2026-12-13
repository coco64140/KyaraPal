import { describe, expect, it } from 'vitest';
import type { AccountSnapshot } from '../src/shared/types';
import { buildAwayReport, sinceLabel, takeVisit } from '../src/renderer/away-report';

const now = new Date(2026, 11, 13, 9, 0).getTime();
const left = now - 8 * 3_600_000;
const snap = (id: string, stats: object, over: object = {}) =>
  ({ account: { id, name: id }, cumulativeStats: { startedAt: 1, ...stats }, journal: [], bestPulls: [], ...over }) as unknown as AccountSnapshot;

describe('buildAwayReport', () => {
  it('counts only what changed since the last visit, over every account', () => {
    const visit = takeVisit([snap('a', { chakraFromSales: 100, cardsSold: 3 }), snap('b', { chakraFromRecycle: 50 })], left);
    const report = buildAwayReport([snap('a', { chakraFromSales: 400, cardsSold: 5 }), snap('b', { chakraFromRecycle: 60, boostersOpenedCount: 2 })], visit);
    expect(report).toMatchObject({ gained: 310, sold: 2, opened: 2, recycled: 0, isEmpty: false });
  });

  it('is empty when nothing happened', () => {
    const accounts = [snap('a', { chakraFromSales: 100 }, { journal: [{ ts: now, type: 'info', message: 'Observation' }, { ts: left - 1, type: 'error', message: 'Avant' }] })];
    expect(buildAwayReport(accounts, takeVisit(accounts, left)).isEmpty).toBe(true);
  });

  it('restarts from zero after a reset, and does not credit an account added since with nothing to compare', () => {
    const visit = takeVisit([snap('a', { chakraFromSales: 900 })], left);
    expect(buildAwayReport([snap('a', { chakraFromSales: 40, startedAt: 2 }), snap('new', { chakraFromSales: 5000 })], visit).gained).toBe(40);
  });

  it('adds up real purchases, groups problems and keeps the best rare pulls', () => {
    const journal = [
      { ts: now, type: 'buy', message: 'x', details: { price: 30 } },
      { ts: now, type: 'buy', message: 'lot', details: { price: 100, qty: 4, dryRun: false } },
      { ts: now, type: 'buy', message: '[SIMULATION]', details: { price: 70, dryRun: true } },
      { ts: left - 1, type: 'buy', message: 'avant', details: { price: 999 } },
      ...['p1', 'p2', 'p2'].map((message) => ({ ts: now, type: 'warn', message }))
    ];
    const bestPulls = [
      { characterId: 1, rarity: 'L', medianPrice: 900, pulledAt: now }, { characterId: 2, rarity: 'M', medianPrice: 10, pulledAt: now },
      { characterId: 3, rarity: 'E', pulledAt: now }, { characterId: 4, rarity: 'M', pulledAt: left - 1 }
    ];
    const accounts = [snap('a', {}, { journal, bestPulls })];
    const report = buildAwayReport(accounts, takeVisit(accounts, left));
    expect(report).toMatchObject({ bought: 5, spent: 130, partial: false, problems: [{ text: 'p2', count: 2 }, { text: 'p1', count: 1 }] });
    expect(report.pulls.map((p) => p.pull.characterId)).toEqual([2, 1]);
  });

  it('says when the journal is too short to cover the absence', () => {
    const journal = Array.from({ length: 500 }, () => ({ ts: now, type: 'info', message: '' }));
    expect(buildAwayReport([snap('a', {}, { journal })], takeVisit([], left)).partial).toBe(true);
  });

  it('names the day', () => {
    expect(sinceLabel(new Date(2026, 11, 13, 7, 5).getTime(), now)).toBe('à 07:05');
    expect(sinceLabel(new Date(2026, 11, 12, 22, 14).getTime(), now)).toBe('hier à 22:14');
    expect(sinceLabel(new Date(2026, 11, 3, 18, 0).getTime(), now)).toBe('le 3 décembre à 18:00');
  });
});
