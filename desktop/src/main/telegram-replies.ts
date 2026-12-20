import { isSavingGoal, normalizeSettings } from '../../../src/types/settings';
import { computeListingFee, computeNetProceeds } from '../../../src/lib/analytics/fees';
import type { CardPrices } from '../../../src/types/messages';
import { chakra, num, plural } from '../shared/format';
import type { AccountSnapshot, CatalogCard } from '../shared/types';
import type { MarketDeal } from '../../../src/types/kyara';
import type { CardGoal, PackRoute } from '../../../src/lib/analytics/card-goal';
import { isHalfPrice } from '../../../src/lib/analytics/trading';
import { listApprovals } from '../renderer/approvals-report';
import { buildGoalReport, goalLabel } from '../renderer/goals-report';
import { attentionItems } from '../renderer/attention';
import { awayFigures, awayGain, buildAwayReport, sinceLabel, type Visit } from '../renderer/away-report';
import { cardStateLabel, listCardAccounts } from '../renderer/card-report';
import { blockedReason, buildDealsReport, tradingDay } from '../renderer/deals-report';
import { extractAccountMetrics } from '../renderer/dashboard-metrics';

export interface Button {
  text: string;
  callback_data: string;
  /** Colour of the button: green, red or blue. Older Telegram apps ignore it. */
  style?: 'success' | 'danger' | 'primary';
}
export interface Reply {
  text: string;
  /** One row per line. */
  buttons?: Button[][];
  /** The card whose picture goes with the text. */
  photo?: number;
}
export interface CardPrice {
  median: number | null;
  lowest: number | null;
}

/** Puts the account first, in brackets, once there are several: `[Second] `. */
export const tag = (name: string, isMulti: boolean): string => (isMulti ? `[${name}] ` : '');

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
    const who = accounts.length > 1 ? `[${snap.account.name}] ` : `${snap.account.name} : `;
    return `${who}${pilot}${m.synced ? `, ${chakra(m.chakra)}` : ''}${mythic}`;
  });
  const problems = attentionItems(accounts).map((item) => item.title);
  const waiting = listApprovals(accounts).pending.length;
  const report = visit && buildAwayReport(accounts, visit);
  return [
    lines.join('\n'),
    ...accounts.map(goalLine),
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

/** Where the goal stands, and what selling spare copies would change. Empty without a goal, or once reached. */
export function goalLine(snap: AccountSnapshot): string {
  const report = buildGoalReport(snap);
  if (!report || report.done) return '';
  const name = goalLabel(report.goal).replace(/^./, (c) => c.toLowerCase());
  if (!report.ready) return `Objectif : ${name}.`;
  const when = report.days === null ? 'aucun gain depuis 24 h pour estimer la date' : report.days === 0 ? 'le chakra est prêt' : `environ ${plural(report.days, 'jour')}`;
  const spares = goalSpares(snap);
  const won = spares.reduce((sum, s) => sum + computeNetProceeds(s.price), 0);
  const days = report.days && report.perDay > 0 ? Math.min(report.days, Math.round(won / report.perDay)) : 0;
  return [
    `Objectif : ${name}, ${Math.floor(report.pct)} %, ${when}.`,
    spares.length ? `Vendre ${plural(spares.length, 'doublon')} (${spares.map((s) => s.name).join(', ')}) rapporterait ${chakra(won)}${days ? `, soit ${plural(days, 'jour')} de gagné${days > 1 ? 's' : ''}` : ''}.` : ''
  ].filter(Boolean).join('\n');
}

export interface Spare {
  characterId: number;
  name: string;
  rarity: string;
  price: number;
}

/** Spare copies that can be listed now at a known price, dearest first. Protected cards and waiting requests are left out. */
export function listSpares(snap: AccountSnapshot, rarities: string[] = []): Spare[] {
  const held = new Set([...snap.pinnedCards.map(Number), ...listApprovals([snap]).pending.map((r) => r.characterId)]);
  return (snap.dashboard?.duplicates || []).flatMap((d) => {
    const price = Number(d?.prices?.recommended) || 0;
    if (!(Number(d?.spare) > 0) || !price || d?.pinned || held.has(Number(d?.characterId)) || (rarities.length && !rarities.includes(String(d?.rarity)))) return [];
    return [{ characterId: Number(d!.characterId), name: String(d!.name), rarity: String(d!.rarity), price }];
  }).sort((a, b) => b.price - a.price);
}

/** At most three copies whose sale brings the goal closer. Nothing when the pilot already sells them itself. */
export function goalSpares(snap: AccountSnapshot): Spare[] {
  const report = buildGoalReport(snap);
  if (!report?.short || report.done) return [];
  const s = normalizeSettings(snap.settings);
  return s.autoSellEnabled && s.masterEnabled ? [] : listSpares(snap).slice(0, 3);
}

/** What happened since the last morning, one part per account that has something to tell. */
export function morningReply(accounts: AccountSnapshot[], visit: Visit): Reply {
  const parts = accounts.map((snap) => {
    const report = buildAwayReport([snap], visit);
    const lines = [...(report.gained || report.spent ? [awayGain(report)] : []), ...awayFigures(report), goalLine(snap)].filter(Boolean);
    return lines.length ? [accounts.length > 1 ? `[${snap.account.name}]` : '', ...lines].filter(Boolean).join('\n') : '';
  }).filter(Boolean);
  const waiting = listApprovals(accounts).pending.length;
  return {
    text: [
      `Ton résumé, depuis ${sinceLabel(visit.at)} :`,
      ...(parts.length ? parts : ['Rien de nouveau.']),
      waiting ? `${plural(waiting, 'demande attend', 'demandes attendent')} ta réponse.` : ''
    ].filter(Boolean).join('\n\n'),
    buttons: [[{ text: 'Ne plus recevoir ce résumé', callback_data: 'M:0' }]]
  };
}

function timeLeft(endsAt: string | null | undefined, now: number): string {
  const ms = Date.parse(String(endsAt)) - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return ', terminée';
  return ms < HOUR_MS ? `, encore ${Math.ceil(ms / 60_000)} min` : `, encore ${Math.floor(ms / HOUR_MS)} h`;
}

/** Listings in progress, the first to end on top, then the latest sales. */
export function salesReply(accounts: AccountSnapshot[], now = Date.now()): string {
  // One section per account, each under its name.
  if (accounts.length > 1) return accounts.map((snap) => `[${snap.account.name}]\n${salesReply([snap], now)}`).join('\n\n');
  const listings = accounts
    .flatMap((snap) => (snap.dashboard?.activeListings || []).map((l) => ({
      endsAt: Date.parse(String(l?.endsAt)) || Infinity,
      line: `${l?.name || 'Carte'} : ${chakra(Number(l?.price) || 0)}${timeLeft(l?.endsAt, now)}`
    })))
    .sort((a, b) => a.endsAt - b.endsAt);
  const sales = accounts
    .flatMap((snap) => (snap.journal || [])
      .filter((entry) => entry.type === 'sold')
      .map((entry) => ({ ts: Number(entry.ts), line: `${entry.message.replace(/^Carte vendue : /, '')}, ${sinceLabel(Number(entry.ts), now)}` })))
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

const signed = (n: number): string => `${n > 0 ? '+' : ''}${chakra(n)}`;

const isOnLabel = (isOn: boolean | undefined, plural = 's') => (isOn ? `allumé${plural}` : `éteint${plural}`);

/** Each account's trades: the gains, what is in progress, and a button to look for offers once trading is on. The switches are in tradingSettingsReply. */
export function tradingReply(accounts: AccountSnapshot[], now = Date.now()): Reply {
  const isMulti = accounts.length > 1;
  const on = (name: string) => (isMulti ? ` (${name})` : '');
  const rows = accounts.map((snap) => ({ snap, s: normalizeSettings(snap.settings) }));
  return {
    text: rows.map(({ snap, s }) => {
      const report = buildDealsReport([snap], now);
      const open = report.rows.filter((r) => r.status === 'listed' || r.status === 'waiting');
      const hidden = open.length - MAX_LISTINGS;
      const isAny = s.autoMarketEnabled || s.tradingEnabled;
      const today = tradingDay(snap, now);
      const blocked = !s.masterEnabled ? 'Pilote en pause : aucun trade pour le moment.'
        : s.goal && !isSavingGoal(s.goal) ? 'En attente de la fin de ton objectif.'
        : s.dryRun ? 'Simulation active : aucun vrai trade.' : '';
      return [
        [
          isMulti ? `[${snap.account.name}]` : '',
          `Rachats auto : ${isOnLabel(s.autoMarketEnabled)}. Trades risqués : ${isOnLabel(s.tradingEnabled)}.`,
          isAny ? `Gain prévu aujourd'hui : ${signed(today.gain)} (${today.status})` : '',
          s.tradingEnabled ? today.warning ?? '' : '',
          isAny ? blocked : ''
        ].filter(Boolean).join('\n'),
        report.sold > 0 ? `Gain réel : ${signed(report.gain)} sur ${plural(report.sold, 'carte revendue', 'cartes revendues')}` : 'Aucune carte revendue pour le moment.',
        open.length
          ? [
              `En cours (${num(open.length)}) :`,
              ...open.slice(0, MAX_LISTINGS).map((r) => {
                const sale = `${r.status === 'listed' ? 'en vente' : 'à vendre'} à ${chakra(r.price)}`;
                return `${r.name} : ${r.isLone ? `${sale}, pas rachetée` : `${r.isInvest ? 'achetée' : 'rachetée'} ${chakra(r.paid)}, ${sale}, gain prévu ${signed(r.gain)}`}`;
              }),
              hidden > 0 ? `et ${plural(hidden, 'autre')}` : ''
            ].filter(Boolean).join('\n')
          : 'Aucun trade en cours.'
      ].join('\n\n');
    }).join('\n\n'),
    buttons: rows
      .filter(({ snap, s }) => (s.autoMarketEnabled || s.tradingEnabled) && !snap.needsLogin)
      .map(({ snap }) => [{ text: `Chercher des bonnes affaires${on(snap.account.name)}`, callback_data: `b:${snap.account.id}` }])
  };
}

/** The trading switches of every account, with a button to flip each. `exchanges`: whether exchanges between accounts are on, given once there are several. */
export function tradingSettingsReply(accounts: AccountSnapshot[], exchanges?: boolean, back = 'z'): Reply {
  const isMulti = accounts.length > 1;
  const on = (name: string) => (isMulti ? ` (${name})` : '');
  const rows = accounts.map((snap) => ({ snap, s: normalizeSettings(snap.settings) }));
  return {
    text: [
      ...rows.map(({ snap, s }) => [
        isMulti ? `[${snap.account.name}]` : '',
        `Rachats auto (vendre puis racheter moins cher) : ${isOnLabel(s.autoMarketEnabled)}`,
        `Trades risqués : ${s.tradingEnabled ? `allumés, ${chakra(s.tradingMaxStake!)} au plus par carte, ${s.tradingMinRate} % de bénéfice minimum` : 'éteints'}`
      ].filter(Boolean).join('\n')),
      exchanges === undefined ? '' : `Échanges entre tes comptes : ${isOnLabel(exchanges)}`,
      rows.some(({ s }) => !s.autoMarketEnabled || !s.tradingEnabled)
        ? "Avant d'allumer : si l'exemplaire à racheter est déjà parti, ta carte reste en vente, même si c'est la seule. Protège celles que tu veux garder."
        : ''
    ].filter(Boolean).join('\n\n'),
    buttons: [
      ...rows.flatMap(({ snap, s }) => ([['m', 'les rachats auto', s.autoMarketEnabled], ['r', 'les trades risqués', s.tradingEnabled]] as const).map(([kind, label, isOn]) => [
        { text: `${isOn ? 'Éteindre' : 'Allumer'} ${label}${on(snap.account.name)}`, callback_data: `x:${snap.account.id}:${kind}:${isOn ? 0 : 1}` }
      ])),
      ...(exchanges === undefined ? [] : [[{ text: `${exchanges ? 'Éteindre' : 'Allumer'} les échanges entre comptes`, callback_data: `X:${isMulti ? '' : `${accounts[0].account.id}:`}${exchanges ? 0 : 1}` }]]),
      [{ text: 'Retour au trading', callback_data: back }]
    ]
  };
}

/** Undervalued offers found for one account. `isTaken`: already bought, or tried. */
export interface Bargains {
  id: string;
  accountId: string;
  at: number;
  scanned: number;
  rows: Array<MarketDeal & { isTaken?: boolean }>;
}

/** The numbers stay those of the first list once an offer is taken. */
/** `accountName`: given once there are several accounts. */
export function bargainsReply({ id, rows, scanned }: Bargains, accountName?: string): Reply {
  const who = accountName ? `[${accountName}] ` : '';
  const open = rows.map((d, i) => ({ d, i })).filter(({ d }) => !d.isTaken);
  const half = rows.filter(isHalfPrice).length;
  if (!open.length) {
    return { text: who + (rows.length ? 'Plus aucune offre dans cette liste. Renvoie /trading pour chercher à nouveau.' : `Aucune carte sous-évaluée à ta portée sur ${plural(scanned, 'annonce lue', 'annonces lues')}. Réessaie plus tard.`) };
  }
  return {
    text: [
      who + (half === rows.length
        ? `${plural(rows.length, 'offre')} à moitié prix ou moins, sur ${plural(scanned, 'annonce lue', 'annonces lues')} :`
        : `${half ? `Seulement ${plural(half, 'offre')}` : 'Aucune offre'} à moitié prix sur ${plural(scanned, 'annonce lue', 'annonces lues')}. Voici les plus dévaluées :`),
      ...open.map(({ d, i }) => [
        `${i + 1}. ${d.name}, ${RARITY[d.rarity] || d.rarity}`,
        `${chakra(d.buyPrice)} au lieu de ${chakra(d.refMedian!)} (-${d.discountPct} %), ${plural(d.sales7d, 'vente')} en 7 jours`,
        `Revente visée ${chakra(d.targetResalePrice!)}, gain prévu ${signed(d.flipProfit!)}`
      ].join('\n')),
      'Sur laquelle investir ?'
    ].join('\n\n'),
    buttons: open.map(({ d, i }) => [{ text: `${i + 1}. ${d.name}, ${chakra(d.buyPrice)}`, callback_data: `i:${id}:${i}` }])
  };
}

export function confirmBargainReply({ id, rows }: Bargains, index: number, snap: AccountSnapshot, isMulti = false): Reply {
  const d = rows[index];
  const blocked = blockedReason(snap);
  return {
    text: [
      `${tag(snap.account.name, isMulti)}Acheter ${d.name} à ${chakra(d.buyPrice)} ?`,
      `Revente visée ${chakra(d.targetResalePrice!)}, gain prévu ${signed(d.flipProfit!)} après les frais. Ce gain n'est pas garanti.`,
      d.isMissing
        ? "KyaraPal la note et la met en vente dès que Kyara autorise sa revente."
        : "Tu en as déjà un exemplaire : il sera mis en vente sans attendre, et l'achat le remplace.",
      blocked ? `${blocked} : rien ne sera mis en vente tant que ça dure.` : ''
    ].filter(Boolean).join('\n'),
    buttons: [[{ text: 'Retour', callback_data: `h:${id}` }, { text: `Acheter ${chakra(d.buyPrice)}`, callback_data: `o:${id}:${index}` }]]
  };
}

/** A card on the market that the player may take back. */
export interface Withdrawal {
  accountId: string;
  accountName: string;
  listingId: string;
  characterId: number;
  name: string;
  price: number;
  /** No other copy is owned: once sold, the card is gone. */
  isLast: boolean;
}

/** Listings in progress, only copies on top, then the dearest. */
export const listWithdrawals = (accounts: AccountSnapshot[]): Withdrawal[] =>
  accounts
    .filter((snap) => !snap.needsLogin)
    .flatMap((snap) => (snap.dashboard?.activeListings || []).flatMap((l) => {
      const characterId = Number(l?.characterId);
      if (!l?.id || !characterId) return [];
      const isLast = !(Number(snap.ownedCounts?.[characterId]) > 1);
      return [{ accountId: snap.account.id, accountName: snap.account.name, listingId: String(l.id), characterId, name: l.name || 'Carte', price: Number(l.price) || 0, isLast }];
    }))
    .sort((a, b) => Number(b.isLast) - Number(a.isLast) || b.price - a.price)
    .slice(0, MAX_LISTINGS);

/** `listId` ties the buttons to the rows the player saw. */
export function withdrawalsReply(rows: Withdrawal[], listId: string, isMulti: boolean, back = 'u'): Reply {
  if (!rows.length) return { text: 'Aucune carte en vente.' };
  return {
    text: 'Quelle carte retirer de la vente ?',
    buttons: [
      ...rows.map((r, i) => [{ text: `${r.name}, ${chakra(r.price)}${r.isLast ? ', seul exemplaire' : ''}${isMulti ? ` (${r.accountName})` : ''}`, callback_data: `w:${listId}:${i}` }]),
      [{ text: 'Retour aux ventes', callback_data: back }]
    ]
  };
}

export const confirmWithdrawalReply = (row: Withdrawal, listId: string, index: number, isMulti = false): Reply => ({
  text: [
    `${tag(row.accountName, isMulti)}Retirer ${row.name} de la vente (${chakra(row.price)}) ?`,
    `Les frais de l'annonce, ${chakra(computeListingFee(row.price))}, sont perdus.`,
    'La carte sera aussi protégée, pour que le pilote ne la remette pas en vente.'
  ].join('\n'),
  buttons: [[{ text: 'Laisser en vente', callback_data: `l:${listId}` }, { text: 'Retirer et protéger', callback_data: `k:${listId}:${index}` }]]
});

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
    const line: Button[] = [];
    // The last copy too: the price is asked to the market once tapped.
    if (row.owned > row.listed.length && !row.isPinned && !row.isSimulating) {
      line.push({ style: 'primary', text: `Vendre${on}`, callback_data: `q:${row.accountId}:${characterId}` });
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
    buttons,
    photo: characterId
  };
}

/** A card whose cheapest offer stands well above what it usually sells for. */
export interface Potential {
  card: CatalogCard;
  median: number;
  lowest: number;
  sales7d: number | null;
  /** Just below the cheapest offer. */
  price: number;
}

/** Cards whose cheapest offer is at least `minRatio` times their usual price, the biggest gain first. */
export function findPotential(cards: CatalogCard[], prices: Record<number, CardPrices>, minRatio = 1.3): Potential[] {
  return cards
    .flatMap((card) => {
      const p = prices[Number(card.id)];
      if (!p?.median || !p.lowest || p.lowest < p.median * minRatio) return [];
      return [{ card, median: p.median, lowest: p.lowest, sales7d: p.sales7d, price: p.lowest - 1 }];
    })
    .sort((a, b) => b.price - b.median - (a.price - a.median));
}

/** `owners`: on which accounts each card is, once there are several. */
/** `accountId`: whose collection, so that a tap opens the card for that account. */
export function potentialReply(found: Potential[], checked: number, accountId?: string): Reply {
  const analysed = plural(checked, 'carte analysée', 'cartes analysées');
  if (!found.length) {
    return { text: `Aucune de tes légendaires ou mythiques ne se vend nettement au-dessus de son prix habituel en ce moment (${analysed}).` };
  }
  const shown = found.slice(0, MAX_MATCHES);
  return {
    text: [
      `${found.length > 1 ? `${num(found.length)} cartes se vendent` : '1 carte se vend'} bien au-dessus de ${found.length > 1 ? 'leur' : 'son'} prix habituel (${analysed}) :`,
      ...shown.map(({ card, median, lowest, sales7d, price }, i) => [
        `${i + 1}. ${card.name}, ${RARITY[card.rarity] || card.rarity}`,
        `En vente dès ${chakra(lowest)}, prix habituel ${chakra(median)} (+${Math.round((lowest / median - 1) * 100)} %)${sales7d != null ? `, ${plural(sales7d, 'vente')} en 7 jours` : ''}`,
        `À vendre vers ${chakra(price)} : tu recevrais ${chakra(computeNetProceeds(price))}.`
      ].join('\n')),
      "Le prix habituel vient des ventes de la semaine, l'autre des annonces en cours : une annonce chère ne part pas toujours. Touche une carte pour la vendre."
    ].join('\n\n'),
    buttons: shown.map(({ card, price }, i) => [{ text: `${i + 1}. ${card.name}, ${chakra(price)}`, callback_data: accountId ? `C:${accountId}:${card.id}` : `c:${card.id}` }])
  };
}

/** A chance as a percentage, precise enough for small ones. */
export function percent(x: number): string {
  const p = x * 100;
  if (p > 0 && p < 0.01) return 'moins de 0,01 %';
  return `${p.toLocaleString('fr-FR', { maximumFractionDigits: p >= 10 ? 0 : p >= 1 ? 1 : 2 })} %`;
}

/** The ways to get the card that the buttons offer: the market within the chakra held, the cheapest paid pack, the free packs held. */
export function goalChoices(goal: CardGoal): { market: number | null; paid: PackRoute | null; free: PackRoute | null } {
  const paid = goal.plan.packs.find((r) => !r.usesFreePacks && r.packsInBudget > 0) ?? null;
  const free = goal.plan.packs.find((r) => r.usesFreePacks && r.packsInBudget > 0) ?? null;
  const market = goal.listing && goal.listing.price <= goal.chakra ? goal.listing.price : null;
  return { market, paid, free };
}

/** Market against boosters for one card. `packBudget`: the most the boosters may cost. */
export function goalReply(goal: CardGoal, rarity: string, packBudget: number): string {
  const { plan, listing } = goal;
  const lines = [`Objectif : ${goal.name}, ${RARITY[rarity] || rarity}`, `Ton chakra : ${chakra(goal.chakra)}`, ''];
  if (goal.isOwned) return [...lines, 'Tu as déjà cette carte.'].join('\n');
  lines.push(listing ? `Marché : la moins chère à ${chakra(listing.price)}.` : 'Marché : aucune en vente.');
  if (!plan.packs.length) lines.push('Boosters : aucun booster ouvrable ne la donne.');
  for (const r of plan.packs.slice(0, 3)) {
    const odds = `${percent(r.perPack)} par booster, ${num(Math.ceil(r.expectedPacks))} boosters en moyenne`;
    if (r.usesFreePacks) {
      lines.push(`${r.name} (packs gratuits) : ${odds}.${r.packsInBudget ? ` Avec tes ${r.packsInBudget} packs gratuits : ${percent(r.chanceInBudget)} de chance.` : ''}`);
    } else {
      lines.push(`${r.name} : ${odds}, soit ${chakra(r.expectedCost)} en moyenne. Avec ${chakra(packBudget)} : ${percent(r.chanceInBudget)} de chance.`);
    }
  }
  if (rarity === 'M' && plan.packs.length) lines.push('La pitié Mythique est comptée.');
  const paid = plan.packs.find((r) => !r.usesFreePacks);
  lines.push('');
  if (plan.best === 'market' && listing) {
    lines.push(paid ? `Le moins cher : l'acheter, contre ${chakra(paid.expectedCost)} en moyenne par les boosters.` : "Le moins cher : l'acheter.");
  } else if (plan.best === 'packs' && paid) {
    lines.push(`Le moins cher : les boosters. L'achat ne vaut le coup que sous ${chakra(paid.expectedCost)}.`);
  } else if (plan.best === 'packs') {
    lines.push('Seuls les packs gratuits la donnent : rien à acheter.');
  } else lines.push('Aucun moyen de l\'obtenir pour le moment.');
  return lines.join('\n');
}
