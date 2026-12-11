import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PRICE_HISTORY_RETENTION_MS, PriceHistory } from '../src/main/price-history';

const open: PriceHistory[] = [];
const dirs: string[] = [];
afterEach(() => {
  while (open.length) open.pop()!.close();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});
const make = (now = Date.UTC(2026, 11, 1)) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-prices-'));
  dirs.push(dir);
  const h = new PriceHistory(path.join(dir, 'p.sqlite'), now);
  open.push(h);
  return { h, file: path.join(dir, 'p.sqlite') };
};
const HOUR = 3_600_000;

describe('PriceHistory', () => {
  it('keeps one point per card and hour, skips invalid entries, returns the series in order', () => {
    const t0 = Date.UTC(2026, 11, 1, 10);
    const { h } = make(t0);
    expect(h.record({ 3: { m7: 500, lf: 480, s7: 12, at: t0 + 60_000 }, x: { m7: 1 }, 4: { m7: 0 } }, t0 + HOUR)).toBe(1);
    h.record({ 3: { m7: 510, lf: 470, s7: 13, at: t0 + 30 * 60_000 } }, t0 + HOUR);
    h.record({ 3: { m7: 520, lf: null, at: t0 + HOUR + 5 } }, t0 + 2 * HOUR);
    expect(h.series(3, 0)).toEqual([
      { at: t0, median7d: 510, lowestFixed: 470, sales7d: 13 },
      { at: t0 + HOUR, median7d: 520, lowestFixed: null, sales7d: null }
    ]);
    expect(h.series(3, t0 + HOUR)).toHaveLength(1);
    expect(h.series(4, 0)).toEqual([]);
  });

  it('drops points older than the retention window when reopened', () => {
    const t0 = Date.UTC(2026, 0, 1);
    const { h, file } = make(t0);
    h.record({ 3: { m7: 500, at: t0 } }, t0);
    h.close();
    const later = new PriceHistory(file, t0 + PRICE_HISTORY_RETENTION_MS + HOUR);
    open.push(later);
    expect(later.series(3, 0)).toEqual([]);
  });

  it('fires each alert side once per crossing, on the lowest listing or else the median', () => {
    const { h } = make();
    const alerts = [{ characterId: 3, name: 'Gamma', below: 400, above: 900 }];
    expect(h.checkAlerts(alerts, { 3: { m7: 500, lf: 450 } })).toEqual([]);
    expect(h.checkAlerts(alerts, { 3: { m7: 500, lf: 390 } })).toEqual([{ alert: alerts[0], kind: 'below', price: 390 }]);
    expect(h.checkAlerts(alerts, { 3: { m7: 500, lf: 380 } })).toEqual([]);
    expect(h.checkAlerts(alerts, { 3: { m7: 500, lf: 420 } })).toEqual([]);
    expect(h.checkAlerts(alerts, { 3: { m7: 950 } })).toEqual([{ alert: alerts[0], kind: 'above', price: 950 }]);
    expect(h.checkAlerts(alerts, { 4: { m7: 1 } })).toEqual([]);
  });
});
