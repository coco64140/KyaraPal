import { computeNetProceeds } from '../../../src/lib/analytics/fees';
import type { Rarity } from '../../../src/types/kyara';
import { normalizeSettings, type KyaraSettings } from '../../../src/types/settings';
import { alwaysAccept, requestLabel, type ApprovalRow } from '../renderer/approvals-report';
import { chakra, num, plural } from '../shared/format';
import { RARITY, tag, type CardPrice, type Reply } from './telegram-replies';

export interface Advice {
  isYes: boolean;
  why: string;
  /** Chakra received once done, fees taken off. 0 for a purchase. */
  earns: number;
  costs: number;
}

/** What the bot thinks of a request, from the usual price of the card. Without one it never advises to accept. */
export function advise(row: ApprovalRow, price: CardPrice | null): Advice {
  const usual = price?.median || null;
  const earns = row.kind === 'sell' ? computeNetProceeds(row.amount) : row.kind === 'recycle' ? row.amount : 0;
  const costs = row.kind === 'buy' ? row.amount : 0;
  const say = (isYes: boolean, why: string): Advice => ({ isYes, why, earns, costs });
  if (row.rarity === 'M' && row.kind !== 'buy') return say(false, 'une Mythique mérite ton avis');
  if (row.isRisky) return say(false, 'trade risqué');
  if (!usual) return say(false, 'prix habituel inconnu');
  const compared = `prix habituel ${chakra(usual)}`;
  if (row.kind === 'sell') return say(row.amount >= usual * 0.9, compared);
  if (row.kind === 'recycle') {
    const sold = computeNetProceeds(usual) * row.qty;
    return sold <= row.amount ? say(true, 'rapporte plus que la vente') : say(false, `la vente rapporterait environ ${chakra(sold)}`);
  }
  if (row.target && computeNetProceeds(row.target) <= row.amount) return say(false, 'revente sans bénéfice');
  return say(row.amount <= usual, compared);
}

const MAX_LINES = 8;

/** Every request in one message: what to accept, what to look at, and a single button to follow the advice. */
export function digestReply(id: string, rows: Array<{ row: ApprovalRow; advice: Advice }>, isMulti: boolean): Reply {
  const yes = rows.filter((r) => r.advice.isYes);
  const no = rows.filter((r) => !r.advice.isYes);
  const sum = (key: 'earns' | 'costs') => yes.reduce((total, r) => total + r.advice[key], 0);
  const list = (title: string, part: typeof rows) => part.length ? [
    title,
    ...part.slice(0, MAX_LINES).map(({ row, advice }) => `• ${tag(row.accountName, isMulti)}${row.name} (${RARITY[row.rarity] || row.rarity}) : ${requestLabel(row).replace(/^./, (c) => c.toLowerCase())}, ${advice.why}`),
    part.length > MAX_LINES ? `et ${plural(part.length - MAX_LINES, 'autre')}` : ''
  ].filter(Boolean).join('\n') : '';
  const money = [sum('earns') ? `tu recevrais environ ${chakra(sum('earns'))}` : '', sum('costs') ? `tu dépenserais ${chakra(sum('costs'))}` : ''].filter(Boolean).join(' et ');
  return {
    text: [
      `${plural(rows.length, 'demande')} à valider. ${yes.length ? `Je conseille d'en accepter ${num(yes.length)} : ${money}.` : 'Aucune évidente : regarde-les une par une.'}`,
      list('À accepter :', yes),
      list('À regarder :', no)
    ].filter(Boolean).join('\n\n'),
    buttons: [
      ...(yes.length ? [[{ text: yes.length > 1 ? `Accepter les ${num(yes.length)} conseillées` : 'Accepter la demande conseillée', callback_data: `f:${id}`, style: 'success' as const }]] : []),
      [{ text: 'Voir une par une', callback_data: `F:${id}` }]
    ]
  };
}

/** Yes in a row for one kind of request, so that the bot can offer to stop asking. */
export interface Habit {
  yes: number;
  /** Highest amount accepted in that run. */
  max: number;
}
const LEARN_AFTER = 3;
/** After "continue à demander": as many more yes before the next offer. */
const SNOOZE = -7;

export const habitKey = (row: Pick<ApprovalRow, 'accountId' | 'kind' | 'rarity'>): string => `${row.accountId}:${row.kind}:${row.kind === 'buy' ? '-' : row.rarity}`;

/** Notes an answer. True when it is time to offer to do it alone: never for a Mythic nor a trade, which keep their own rules. */
export function noteAnswer(habits: Record<string, Habit>, row: ApprovalRow, isYes: boolean): boolean {
  if (row.isRisky || row.target || (row.rarity === 'M' && row.kind !== 'buy')) return false;
  const habit = (habits[habitKey(row)] ??= { yes: 0, max: 0 });
  if (!isYes) {
    Object.assign(habit, { yes: Math.min(habit.yes, 0), max: 0 });
    return false;
  }
  habit.yes += 1;
  habit.max = Math.max(habit.max, row.amount);
  return habit.yes === LEARN_AFTER;
}

export const snooze = (habit: Habit): void => { habit.yes = SNOOZE; };

const NAMES: Record<string, string> = { C: 'communes', U: 'peu communes', R: 'rares', E: 'épiques', L: 'légendaires', M: 'mythiques' };
/** "vendre les cartes épiques", or "acheter jusqu'à 300 ◆". */
const actionOf = (kind: string, rarity: string, max: number) =>
  kind === 'buy' ? `acheter jusqu'à ${chakra(max)}` : `${kind === 'sell' ? 'vendre' : 'recycler'} les cartes ${NAMES[rarity]}`;

export function habitReply(key: string, habit: Habit, accountName: string | undefined): Reply {
  const [, kind, rarity] = key.split(':');
  return {
    text: `${accountName ? `[${accountName}] ` : ''}Tu viens d'accepter ${LEARN_AFTER} demandes du même genre. Je peux ${actionOf(kind, rarity, habit.max)} seul, sans te demander ?`,
    buttons: [[{ text: 'Continue à demander', callback_data: `N:${key}` }, { text: 'Oui, fais-le seul', callback_data: `L:${key}`, style: 'success' }]]
  };
}

/** The setting to change so that the pilot stops asking, and the one that puts it back. */
export function habitPatch(key: string, habit: Habit, settings: Partial<KyaraSettings>): { patch: Partial<KyaraSettings>; undo: string; done: string } {
  const [, kind, rarity] = key.split(':') as [string, ApprovalRow['kind'], Rarity];
  return {
    patch: alwaysAccept({ kind, rarity, amount: habit.max } as ApprovalRow, settings).patch,
    undo: `U:${key}:${normalizeSettings(settings).askBeforeBuyAbove}`,
    done: `C'est noté : le pilote peut ${actionOf(kind, rarity, habit.max)} sans te demander.`
  };
}

export function habitUndo(key: string, threshold: number, settings: Partial<KyaraSettings>): Partial<KyaraSettings> {
  const [, kind, rarity] = key.split(':') as [string, ApprovalRow['kind'], Rarity];
  if (kind === 'buy') return { askBeforeBuyAbove: threshold };
  const name = kind === 'sell' ? 'askBeforeSellRarities' : 'askBeforeRecycleRarities';
  return { [name]: [...new Set([...normalizeSettings(settings)[name]!, rarity])] };
}
