import { chakra, num, plural } from '../shared/format';
import type { AccountSnapshot, CatalogCard } from '../shared/types';
import { listApprovals } from '../renderer/approvals-report';
import { attentionItems } from '../renderer/attention';
import { awayFigures, awayGain, buildAwayReport, sinceLabel, type Visit } from '../renderer/away-report';
import { cardStateLabel, listCardAccounts } from '../renderer/card-report';
import { extractAccountMetrics } from '../renderer/dashboard-metrics';

export interface Button {
  text: string;
  callback_data: string;
}
export interface Reply {
  text: string;
  /** One row per line. */
  buttons?: Button[][];
}
export interface CardPrice {
  median: number | null;
  lowest: number | null;
}

export const RARITY: Record<string, string> = { C: 'Commune', U: 'Peu commune', R: 'Rare', E: 'Épique', L: 'Légendaire', M: 'Mythique' };
const HOUR_MS = 3_600_000;
const MAX_LISTINGS = 20;
const MAX_SALES = 5;
const MAX_MATCHES = 8;

export function stateReply(accounts: AccountSnapshot[], visit?: Visit): string {
  const lines = accounts.map((snap) => {
    const m = extractAccountMetrics(snap);
    const pilot = snap.account.mode === 'manual' ? 'sans pilote' : snap.settings.masterEnabled ? 'pilote lancé' : 'pilote en pause';
    // Without the counter, 250 left would be a guess.
    const mythic = m.synced && snap.dashboard?.me?.pity != null
      ? `\nMythique garantie dans ${plural(Math.max(1, m.pityRemaining), 'booster')} au plus`
      : '';
    return `${snap.account.name} : ${pilot}${m.synced ? `, ${chakra(m.chakra)}` : ''}${mythic}`;
  });
  const problems = attentionItems(accounts).map((item) => item.title);
  const waiting = listApprovals(accounts).pending.length;
  const report = visit && buildAwayReport(accounts, visit);
  return [
    lines.join('\n'),
    problems.length ? `À regarder :\n${problems.join('\n')}` : '',
    waiting ? `${plural(waiting, 'demande attend', 'demandes attendent')} ta réponse.` : '',
    report
      ? [
          `Depuis ton dernier point, ${sinceLabel(report.since)} :`,
          awayGain(report),
          ...awayFigures(report)
        ].join('\n')
      : ''
  ].filter(Boolean).join('\n\n');
}

function timeLeft(endsAt: string | null | undefined, now: number): string {
  const ms = Date.parse(String(endsAt)) - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return ', terminée';
  return ms < HOUR_MS ? `, encore ${Math.ceil(ms / 60_000)} min` : `, encore ${Math.floor(ms / HOUR_MS)} h`;
}

/** Listings in progress, the first to end on top, then the latest sales. */
export function salesReply(accounts: AccountSnapshot[], now = Date.now()): string {
  const on = (snap: AccountSnapshot) => (accounts.length > 1 ? ` (${snap.account.name})` : '');
  const listings = accounts
    .flatMap((snap) => (snap.dashboard?.activeListings || []).map((l) => ({
      endsAt: Date.parse(String(l?.endsAt)) || Infinity,
      line: `${l?.name || 'Carte'} : ${chakra(Number(l?.price) || 0)}${timeLeft(l?.endsAt, now)}${on(snap)}`
    })))
    .sort((a, b) => a.endsAt - b.endsAt);
  const sales = accounts
    .flatMap((snap) => (snap.journal || [])
      .filter((entry) => entry.type === 'sold')
      .map((entry) => ({ ts: Number(entry.ts), line: `${entry.message.replace(/^Carte vendue : /, '')}, ${sinceLabel(Number(entry.ts), now)}${on(snap)}` })))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_SALES);
  const hidden = listings.length - MAX_LISTINGS;
  return [
    listings.length
      ? [`En vente (${num(listings.length)}) :`, ...listings.slice(0, MAX_LISTINGS).map((l) => l.line), hidden > 0 ? `et ${plural(hidden, 'autre')}` : ''].filter(Boolean).join('\n')
      : 'Aucune carte en vente.',
    sales.length ? ['Dernières ventes :', ...sales.map((s) => s.line)].join('\n') : 'Aucune vente récente.'
  ].join('\n\n');
}

export function matchesReply(cards: CatalogCard[]): Reply {
  const hidden = cards.length - MAX_MATCHES;
  return {
    text: hidden > 0 ? `${plural(cards.length, 'carte')} trouvées, voici les ${MAX_MATCHES} premières. Ajoute un mot pour préciser.` : 'Laquelle ?',
    buttons: cards.slice(0, MAX_MATCHES).map((c) => [{ text: `${c.name}, ${RARITY[c.rarity] || c.rarity}`, callback_data: `c:${c.id}` }])
  };
}

/** The card on every account, with what can be done right now. */
export function cardReply(card: CatalogCard, accounts: AccountSnapshot[], price: CardPrice | null): Reply {
  const characterId = Number(card.id);
  const rows = listCardAccounts(characterId, accounts);
  const buttons = rows.filter((row) => !row.needsLogin).map((row) => {
    const on = rows.length > 1 ? ` (${row.accountName})` : '';
    const asked = Math.round(row.suggestedPrice ?? price?.median ?? 0);
    const line: Button[] = [];
    if (row.spare > 0 && !row.isPinned && !row.isSimulating && asked > 0) {
      line.push({ text: `Vendre ${chakra(asked)}${on}`, callback_data: `s:${row.accountId}:${characterId}:${asked}` });
    }
    if (row.owned > 0 || row.isPinned) {
      line.push({ text: `${row.isPinned ? 'Ne plus protéger' : 'Protéger'}${on}`, callback_data: `p:${row.accountId}:${characterId}:${row.isPinned ? 0 : 1}` });
    }
    return line;
  }).filter((line) => line.length);
  const prices = [price?.median && `prix habituel ${chakra(price.median)}`, price?.lowest && `la moins chère en vente ${chakra(price.lowest)}`].filter(Boolean).join(', ');
  return {
    text: [
      `${card.name}, ${RARITY[card.rarity] || card.rarity}`,
      card.series,
      prices ? prices[0].toUpperCase() + prices.slice(1) : 'Prix inconnu',
      '',
      ...rows.map((row) => `${row.accountName} : ${cardStateLabel(row)}`)
    ].join('\n'),
    buttons
  };
}
