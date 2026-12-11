import { DatabaseSync } from 'node:sqlite';
import type { PriceCacheEntry } from '../shared/types';

/**
 * Local price history: one point per card and hour, fed from the engine's kmPriceCache writes
 * (every account shares the same market, so their writes merge into the same rows).
 */
export interface PricePoint {
  at: number;
  median7d: number | null;
  lowestFixed: number | null;
  sales7d: number | null;
}

export interface PriceAlert {
  characterId: number;
  name: string;
  /** Notify when the price drops to this value or lower. */
  below?: number | null;
  /** Notify when the price rises to this value or higher. */
  above?: number | null;
}

export interface TriggeredAlert {
  alert: PriceAlert;
  kind: 'below' | 'above';
  price: number;
}

const HOUR_MS = 60 * 60 * 1000;
export const PRICE_HISTORY_RETENTION_MS = 180 * 24 * HOUR_MS;

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== undefined && Number.isFinite(n) && n > 0 ? n : null;
};

/** The price an alert watches: the cheapest live listing, else the 7-day median. */
const watchedPrice = (entry: PriceCacheEntry | undefined): number | null => num(entry?.lf ?? entry?.lowestFixed) ?? num(entry?.m7 ?? entry?.median7d);

export class PriceHistory {
  private readonly db: DatabaseSync;
  /** Whether each alert side was already met, so it fires once per crossing. */
  private alertMet = new Map<string, boolean>();

  constructor(file: string, now = Date.now()) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS price_points (
        character_id INTEGER NOT NULL,
        hour INTEGER NOT NULL,
        median7d REAL,
        lowest_fixed REAL,
        sales7d INTEGER,
        PRIMARY KEY (character_id, hour)
      ) WITHOUT ROWID;
    `);
    this.db.prepare('DELETE FROM price_points WHERE hour < ?').run(now - PRICE_HISTORY_RETENTION_MS);
  }

  /** Stores the entries of a kmPriceCache value ({ [characterId]: { m7, lf, s7, at } }); returns rows written. */
  record(entries: Record<string, PriceCacheEntry>, now = Date.now()): number {
    const upsert = this.db.prepare(
      'INSERT OR REPLACE INTO price_points (character_id, hour, median7d, lowest_fixed, sales7d) VALUES (?, ?, ?, ?, ?)'
    );
    let written = 0;
    this.db.exec('BEGIN');
    try {
      for (const [key, entry] of Object.entries(entries || {})) {
        const id = Number(key);
        const median = num(entry?.m7 ?? entry?.median7d);
        if (!Number.isInteger(id) || id <= 0 || median === null) continue;
        const at = Number(entry?.at) > 0 ? Math.min(Number(entry.at), now) : now;
        const sales = Number(entry?.s7 ?? entry?.sales7d);
        upsert.run(id, Math.floor(at / HOUR_MS) * HOUR_MS, median, num(entry?.lf ?? entry?.lowestFixed), Number.isFinite(sales) ? sales : null);
        written += 1;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return written;
  }

  series(characterId: number, sinceMs: number): PricePoint[] {
    const rows = this.db
      .prepare('SELECT hour, median7d, lowest_fixed, sales7d FROM price_points WHERE character_id = ? AND hour >= ? ORDER BY hour')
      .all(characterId, sinceMs) as Array<{ hour: number; median7d: number | null; lowest_fixed: number | null; sales7d: number | null }>;
    return rows.map((r) => ({ at: r.hour, median7d: r.median7d, lowestFixed: r.lowest_fixed, sales7d: r.sales7d }));
  }

  /** Alerts whose threshold is newly crossed by these entries. */
  checkAlerts(alerts: readonly PriceAlert[], entries: Record<string, PriceCacheEntry>): TriggeredAlert[] {
    const fired: TriggeredAlert[] = [];
    for (const alert of alerts) {
      const price = watchedPrice(entries?.[String(alert.characterId)]);
      if (price === null) continue;
      const sides: Array<['below' | 'above', boolean]> = [];
      if (num(alert.below) !== null) sides.push(['below', price <= Number(alert.below)]);
      if (num(alert.above) !== null) sides.push(['above', price >= Number(alert.above)]);
      for (const [kind, met] of sides) {
        const key = `${alert.characterId}:${kind}`;
        if (met && !this.alertMet.get(key)) fired.push({ alert, kind, price });
        this.alertMet.set(key, met);
      }
    }
    return fired;
  }

  close(): void {
    try { this.db.close(); } catch {}
  }
}
