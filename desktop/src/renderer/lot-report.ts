import { computeNetProceeds } from '../../../src/lib/analytics/fees';
import type { CardPrices } from '../../../src/types/messages';
import type { AccountSnapshot, CatalogCard } from '../shared/types';
import { findCards } from './card-report';

export interface LotLine {
  /** Text typed by the player. */
  query: string;
  qty: number;
  /** Cards this text may mean, the likeliest first. */
  matches: CatalogCard[];
  card: CatalogCard;
}

export interface LotReport {
  /** Sum of the usual prices, the base sellers usually announce a percentage of. */
  median: number;
  /** What the lot brings if every card sells at its usual price, fees paid. */
  atMedian: number;
  /** Same with the careful value of each card. */
  careful: number;
  /** Highest price that still leaves MIN_GAIN on the careful value. */
  maxPrice: number;
  /** Cards without any known price, counted as recycled. */
  unknown: number;
}

export type LotVerdict = 'good' | 'risky' | 'bad';

const MIN_GAIN = 1.1;
const MAX_MATCHES = 30;
const CAREFUL_SHARE = 0.9;

/** One card per line or between commas, with an optional quantity: "Gojo x2", "2x Gojo". */
export function parseLot(text: string, catalog: CatalogCard[], accounts: AccountSnapshot[]): { lines: LotLine[]; unknown: string[] } {
  const lines: LotLine[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const [, before, name, after] = /^(?:(\d{1,3})\s*[x×]\s+|[-*•]\s+)?(.+?)(?:\s+[x×]\s*(\d{1,3}))?$/i.exec(part)!;
    const matches = findCards(catalog, accounts, name).slice(0, MAX_MATCHES);
    if (matches.length) lines.push({ query: name, qty: Math.max(1, Number(before ?? after ?? 1)), matches, card: matches[0] });
    else unknown.push(part);
  }
  return { lines, unknown };
}

/**
 * Careful value: sold 10 % under the cheaper of the usual price and the cheapest listing, or recycled if that pays
 * more. A card nobody bought this week only counts for its recycling.
 */
export function carefulValue(p: CardPrices): number {
  const price = Math.min(p.median ?? Infinity, p.lowest ?? Infinity);
  if (!Number.isFinite(price) || p.sales7d === 0) return p.recycle;
  return Math.max(p.recycle, computeNetProceeds(price * CAREFUL_SHARE));
}

export function buildLotReport(lines: LotLine[], prices: Record<number, CardPrices | undefined>): LotReport {
  const report = { median: 0, atMedian: 0, careful: 0, unknown: 0 };
  for (const { card, qty } of lines) {
    const p = prices[Number(card.id)];
    if (!p) {
      report.unknown += 1;
      continue;
    }
    const usual = p.median ?? p.lowest;
    if (!usual) report.unknown += 1;
    report.median += qty * (usual ?? 0);
    report.atMedian += qty * Math.max(p.recycle, computeNetProceeds(usual ?? 0));
    report.careful += qty * carefulValue(p);
  }
  return { ...report, maxPrice: Math.floor(report.careful / MIN_GAIN) };
}

export const lotVerdict = (r: LotReport, asked: number): LotVerdict =>
  asked <= r.maxPrice ? 'good' : asked <= r.careful ? 'risky' : 'bad';
