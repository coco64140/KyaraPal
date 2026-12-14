import { describe, expect, it } from 'vitest';
import { buildDealsReport, tradingDay } from '../src/renderer/deals-report';
import { computeNetProceeds } from '../../src/lib/analytics/fees';
import type { AccountSnapshot } from '../src/shared/types';

const now = Date.now();
const deal = (id: string, over = {}) => ({ id, characterId: 1, name: id, rarity: 'E', paid: 100, target: 180, at: now - 1000, ...over });
const account = (deals: unknown[], settings = {}, activeListings: unknown[] = []) =>
  ({ account: { id: 'a', name: 'A' }, settings: { masterEnabled: true, ...settings }, dashboard: { activeListings }, deals }) as unknown as AccountSnapshot;

it('tradingDay compares the trades opened today with the targets, and tells when the budget is too small', () => {
  const day = (deals: unknown[], settings = {}) => tradingDay(account(deals, settings), now);
  const today = deal('t', { at: now });
  const gain = computeNetProceeds(180) - 100;
  expect(day([today, deal('old', { at: now - 48 * 3_600_000 }), deal('lone', { at: now, paid: 0, isLone: true })]).gain).toBe(gain);
  expect(day([today], { tradingDailyMax: gain }).status).toBe('maximum du jour atteint');
  expect(day([]).warning).toBeUndefined();
  expect(day([], { dailyBuyBudget: 500 }).warning?.replace(/\s/g, ' ')).toContain("demande 2 000 ◆ d'achats");
  expect(day([], { dailyBuyBudget: 2000 }).warning).toBeUndefined();
});

describe('buildDealsReport', () => {
  it('gives one listing to the oldest of two purchases of the same card', () => {
    const report = buildDealsReport([account([deal('new'), deal('old', { at: now - 5000 })], {}, [{ character: { id: 1 }, price: 200 }])], now);
    expect(report.rows.map((r) => [r.name, r.status, r.price])).toEqual([['new', 'waiting', 180], ['old', 'listed', 200]]);
    expect(report).toMatchObject({ tied: 200, open: 2, gain: 0, sold: 0 });
  });

  it('counts only confirmed sales, after fees, and flags losses', () => {
    const report = buildDealsReport([account([
      deal('win', { soldAt: now, soldFor: 200 }),
      deal('loss', { rarity: 'R', soldAt: now, soldFor: 90 }),
      deal('lost track', { at: now - 31 * 86_400_000 })
    ])], now);
    const win = computeNetProceeds(200) - 100;
    const loss = computeNetProceeds(90) - 100;
    expect(report).toMatchObject({ gain: win + loss, sold: 2, losses: 1, tied: 0, open: 0 });
    expect(report.byRarity).toEqual([{ rarity: 'E', gain: win, sold: 1 }, { rarity: 'R', gain: loss, sold: 1 }]);
    expect(report.rows.at(-1)).toMatchObject({ status: 'dropped', gain: 0 });
  });

  it('says why a card is not on sale', () => {
    const blocked = (settings: object) => buildDealsReport([account([deal('x')], settings)], now).rows[0].blocked;
    expect(blocked({})).toBeUndefined();
    expect(blocked({ masterEnabled: false })).toBe('Pilote en pause');
    expect(blocked({ autoSellEnabled: false })).toBe('Vente automatique éteinte');
  });

  it('follows a card sold without its replacement apart from the gains', () => {
    const lone = { id: 'l', characterId: 5, name: 'E', paid: 0, target: 90, at: Date.now(), isLone: true };
    expect(buildDealsReport([account([lone], {}, [{ characterId: 5, price: 90 }])])).toMatchObject({ gain: 0, open: 0, tied: 0, rows: [{ status: 'listed', price: 90 }] });
    expect(buildDealsReport([account([{ ...lone, soldAt: Date.now(), soldFor: 90 }])])).toMatchObject({ gain: 0, sold: 0, rows: [{ status: 'sold' }] });
  });
});
