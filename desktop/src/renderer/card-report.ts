import type { JournalItem } from '../../../src/types/journal';
import { normalizeSettings } from '../../../src/types/settings';
import { chakra, plural } from '../shared/format';
import type { AccountSnapshot, CatalogCard } from '../shared/types';

export interface CardAccountRow {
  accountId: string;
  accountName: string;
  needsLogin: boolean;
  owned: number;
  /** Copies that can be listed now. */
  spare: number;
  isPinned: boolean;
  /** Prices asked for the copies on the market. */
  listed: number[];
  suggestedPrice: number | null;
  /** The pilot does not list it before this time, after listings without a buyer. */
  restUntil: number | null;
  wish: { budget: number; autoBuy: boolean } | null;
  isSimulating: boolean;
  /** The pilot buys wished cards on this account. */
  buysWishes: boolean;
}

export interface CardEvent {
  at: number;
  accountId: string;
  accountName: string;
  kind: 'pull' | 'buy' | 'sold' | 'recycle';
  /** Price before fees, or chakra gained by recycling. */
  price: number;
  qty: number;
  packName?: string;
}

/** A purchase for resale is in both the journal and the deals, written moments apart. */
const SAME_EVENT_MS = 5 * 60_000;

interface CardDetails {
  characterId?: number;
  price?: number;
  qty?: number;
  dryRun?: boolean;
  /** One grouped purchase covers several cards. */
  cards?: Array<{ characterId: number; price: number; qty?: number }>;
}

function journalEvent(entry: JournalItem, characterId: number): Pick<CardEvent, 'kind' | 'price' | 'qty'> | null {
  if (entry.type !== 'buy' && entry.type !== 'sold' && entry.type !== 'recycle') return null;
  const d = entry.details as CardDetails | null | undefined;
  if (!d || d.dryRun) return null;
  const hit = Number(d.characterId) === characterId ? d : d.cards?.find((c) => c.characterId === characterId);
  return hit ? { kind: entry.type, price: Number(hit.price) || 0, qty: Number(hit.qty) || 1 } : null;
}

export function listCardAccounts(characterId: number, accounts: AccountSnapshot[]): CardAccountRow[] {
  return accounts.map((snap) => {
    const s = normalizeSettings(snap.settings);
    const duplicate = snap.dashboard?.duplicates?.find((d) => Number(d?.characterId) === characterId);
    const wish = snap.wishlist.find((w) => Number(w.characterId) === characterId);
    const isOwned = (snap.ownedIds || []).some((id) => Number(id) === characterId);
    return {
      accountId: snap.account.id,
      accountName: snap.account.name,
      needsLogin: snap.needsLogin,
      owned: isOwned ? Math.max(1, Number(snap.ownedCounts?.[characterId]) || 0) : 0,
      spare: Number(duplicate?.spare) || 0,
      isPinned: snap.pinnedCards.some((id) => Number(id) === characterId),
      listed: (snap.dashboard?.activeListings || [])
        .filter((l) => Number((l as { character?: { id?: number } }).character?.id ?? l?.characterId) === characterId)
        .map((l) => Number(l?.price) || 0),
      suggestedPrice: Number(duplicate?.prices?.recommended) || null,
      restUntil: snap.restUntil?.[characterId] ?? null,
      wish: wish ? { budget: Number(wish.maxBudget ?? wish.budgetChakra) || 0, autoBuy: Boolean(wish.autoBuy) } : null,
      isSimulating: s.dryRun,
      buysWishes: s.wishlistAutoBuyEnabled && !s.goal
    };
  });
}

export function cardStateLabel(row: CardAccountRow): string {
  if (row.needsLogin) return 'Connexion à faire';
  const wish = row.wish && `dans les envies, ${chakra(row.wish.budget)} au plus${row.wish.autoBuy ? ', achat automatique' : ''}`;
  if (row.owned === 0) return ['Pas dans la collection', wish].filter(Boolean).join(', ');
  return [
    plural(row.owned, 'exemplaire'),
    row.listed.length > 0 && `en vente à ${row.listed.map(chakra).join(' et ')}`,
    row.isPinned && 'protégée',
    row.restUntil && `pas d'acheteur, prochaine annonce du pilote le ${new Date(row.restUntil).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`,
    row.owned > 1 && row.spare === 0 && !row.isPinned && row.listed.length === 0 && 'aucun ne peut être vendu pour le moment',
    wish
  ].filter(Boolean).join(', ');
}

/** Everything that happened to one card on every account, newest first. */
export function listCardEvents(characterId: number, accounts: AccountSnapshot[]): CardEvent[] {
  return accounts
    .flatMap((snap) => {
      const base = { accountId: snap.account.id, accountName: snap.account.name };
      const events: CardEvent[] = (snap.journal || []).flatMap((entry) => {
        const event = journalEvent(entry, characterId);
        return event ? [{ ...base, ...event, at: Number(entry.ts) }] : [];
      });
      // Deals are kept longer than the journal, which only holds the last 500 lines.
      const addOnce = (event: CardEvent) => {
        if (!events.some((e) => e.kind === event.kind && Math.abs(e.at - event.at) < SAME_EVENT_MS)) events.push(event);
      };
      for (const deal of snap.deals || []) {
        if (deal.characterId !== characterId) continue;
        if (!deal.isLone) addOnce({ ...base, kind: 'buy', at: deal.at, price: deal.paid, qty: 1 });
        if (deal.soldAt) addOnce({ ...base, kind: 'sold', at: deal.soldAt, price: deal.soldFor ?? 0, qty: 1 });
      }
      for (const pull of snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || []) {
        if (Number(pull?.characterId) !== characterId || !pull?.pulledAt) continue;
        events.push({ ...base, kind: 'pull', at: Number(pull.pulledAt), price: 0, qty: 1, packName: pull.packName });
      }
      return events;
    })
    .sort((a, b) => b.at - a.at);
}

export const simplify = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Cards whose name holds every word typed, an exact name first, then those the player owns. */
export function findCards(catalog: CatalogCard[], accounts: AccountSnapshot[], query: string): CatalogCard[] {
  const q = simplify(query);
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const owned = new Set(accounts.flatMap((a) => a.ownedIds || []));
  const score = (c: CatalogCard) => Number(simplify(c.name) === q) * 2 + Number(owned.has(Number(c.id)));
  return catalog
    .filter((c) => { const name = simplify(c.name); return words.every((w) => name.includes(w)); })
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'fr'));
}

/** What a search asks for besides a name: rarities, and a price range in chakra. */
export interface CardCriteria {
  rarities: string[];
  min: number | null;
  max: number | null;
  /** Left over: parts of a name. */
  words: string[];
}

const RARITY_WORDS: Array<[RegExp, string]> = [
  [/\bpeu communes?\b/g, 'U'], [/\bcommunes?\b/g, 'C'], [/\brares?\b/g, 'R'],
  [/\bepiques?\b/g, 'E'], [/\blegendaires?\b/g, 'L'], [/\bmythiques?\b/g, 'M']
];
// 1000, 1 000, 1.000, 1k, 1,5k
const NUM = String.raw`(\d+(?:[.,]\d+)?\s*k\b|\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+)`;
const ABOVE = new RegExp(String.raw`(?:au[- ]?dessus d[e']|plus d[e']|plus cher(?:e?s)? que|superieure?s? a|>=?|min(?:imum)?)\s*` + NUM, 'g');
const BELOW = new RegExp(String.raw`(?:en[- ]?dessous d[e']|au[- ]?dessous d[e']|sous|moins d[e']|moins cher(?:e?s)? que|inferieure?s? a|<=?|max(?:imum)?)\s*` + NUM, 'g');
const BETWEEN = new RegExp(String.raw`entre\s*` + NUM + String.raw`\s*(?:et|a|-)\s*` + NUM, 'g');
const FILLER = new Set(['carte', 'cartes', 'mes', 'les', 'des', 'de', 'du', 'd', 'la', 'le', 'prix', 'a', 'qui', 'valent', 'vaut', 'valant', 'chakra', 'chakras', 'et', 'ou', 'en', 'vente']);

const amount = (text: string): number => {
  const t = text.replace(/\s/g, '');
  return t.endsWith('k') ? Math.round(Number(t.slice(0, -1).replace(',', '.')) * 1000) : Number(t.replace(/[.,]/g, ''));
};

export function parseCardCriteria(query: string): CardCriteria {
  let q = simplify(query).replace(/◆/g, ' ');
  const criteria: CardCriteria = { rarities: [], min: null, max: null, words: [] };
  q = q.replace(BETWEEN, (_m, a: string, b: string) => {
    [criteria.min, criteria.max] = [amount(a), amount(b)].sort((x, y) => x - y);
    return ' ';
  });
  q = q.replace(ABOVE, (_m, a: string) => { criteria.min = amount(a); return ' '; });
  q = q.replace(BELOW, (_m, a: string) => { criteria.max = amount(a); return ' '; });
  for (const [pattern, rarity] of RARITY_WORDS) {
    q = q.replace(pattern, () => {
      if (!criteria.rarities.includes(rarity)) criteria.rarities.push(rarity);
      return ' ';
    });
  }
  criteria.words = q.split(/[\s']+/).filter((w) => w && !FILLER.has(w));
  return criteria;
}

export const hasCriteria = (c: CardCriteria): boolean => c.rarities.length > 0 || c.min !== null || c.max !== null;
