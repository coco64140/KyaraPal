import { describe, expect, it } from 'vitest';
import { buildLotReport, carefulValue, lotVerdict, parseLot } from '../src/renderer/lot-report';
import type { CatalogCard } from '../src/shared/types';

const catalog = [
  { id: 1, name: 'Satoru Gojo', series: 'JJK', rarity: 'E' },
  { id: 2, name: 'Gojo enfant', series: 'JJK', rarity: 'C' },
  { id: 3, name: 'Denji', series: 'CSM', rarity: 'E' },
  { id: 4, name: 'Android 18', series: 'DBZ', rarity: 'E' }
] as CatalogCard[];
const price = (over = {}) => ({ median: 100, lowest: 100, sales7d: 5, recycle: 15, ...over });

describe('lot report', () => {
  it('reads names with a quantity before or after, and keeps what it does not know', () => {
    const { lines, unknown } = parseLot('satoru gojo x2, 3x denji\n- gojo\nAndroid 18\n\nPersonne', catalog, []);
    expect(lines.map((l) => [l.card.id, l.qty, l.matches.length])).toEqual([[1, 2, 1], [3, 3, 1], [2, 1, 2], [4, 1, 1]]);
    expect(unknown).toEqual(['Personne']);
  });

  it('values a card at the safest of its prices, never under its recycling', () => {
    expect(carefulValue(price())).toBe(83);
    expect(carefulValue(price({ lowest: 50 }))).toBe(41);
    expect(carefulValue(price({ median: 15, lowest: 15 }))).toBe(15);
    expect(carefulValue(price({ sales7d: 0 }))).toBe(15);
    expect(carefulValue(price({ median: null, lowest: null }))).toBe(15);
  });

  it('gives the highest price worth paying and a verdict', () => {
    const { lines } = parseLot('denji x2', catalog, []);
    const report = buildLotReport(lines, { 3: price() });
    expect(report).toEqual({ median: 200, atMedian: 186, careful: 166, maxPrice: 150, unknown: 0 });
    expect([140, 160, 180].map((asked) => lotVerdict(report, asked))).toEqual(['good', 'risky', 'bad']);
    expect(buildLotReport(lines, {}).unknown).toBe(1);
  });
});
