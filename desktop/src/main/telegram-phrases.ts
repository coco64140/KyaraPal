import { parseCardCriteria, simplify } from '../renderer/card-report';
import {
  GOAL_VERBS, INTENTS, LEADING_FILLERS, PAUSE_VERBS, PILOT_OBJECTS, RESUME_VERBS, SEARCH_VERBS, SELL_TAILS, SELL_VERBS, SENTENCE_WORDS, TRAILING_FILLERS
} from './telegram-vocabulary';

/** An order written in plain words. `until`: null for a pause without an end. */
export type Phrase =
  | { kind: 'goal'; name: string; max: number | null }
  | { kind: 'stop-goal' }
  | { kind: 'resume' }
  | { kind: 'home' }
  | { kind: 'sell'; name: string }
  | { kind: 'sell-spares'; rarities: string[] }
  | { kind: 'pause'; until: number | null }
  /** A pause whose end was not understood. */
  | { kind: 'pause-unclear' }
  /** A screen of the bot, or one of its own replies: aide, merci, bonjour. */
  | { kind: 'command'; command: string }
  | { kind: 'search'; query: string }
  /** A sentence that matches nothing: the closest screens are offered. */
  | { kind: 'unknown'; text: string; suggestions: string[] };

const MORNING = 8;
const EVENING = 20;

/** The end of a pause: "2 heures", "jusqu'a demain", "jusqu'a 18h30". Null when not understood. */
function parseEnd(text: string, now: number): number | null {
  const at = (hour: number, minute = 0, isTomorrow = false): number => {
    const date = new Date(now);
    date.setHours(hour, minute, 0, 0);
    if (isTomorrow || date.getTime() <= now) date.setDate(date.getDate() + 1);
    return date.getTime();
  };
  const clock = /(\d{1,2}) ?(?:h|:|heures?)(?: ?(\d{2}))?$/.exec(text);
  const isClock = clock && Number(clock[1]) < 24 && Number(clock[2] || 0) < 60;
  if (/^(?:jusqu'a |jusqu'au |jusque )?demain\b/.test(text)) {
    if (/^(?:jusqu'a |jusqu'au |jusque )?demain(?: matin)?$/.test(text)) return at(MORNING, 0, true);
    if (/demain soir$/.test(text)) return at(EVENING, 0, true);
    return isClock ? at(Number(clock[1]), Number(clock[2] || 0), true) : null;
  }
  if (/^(?:pour |pendant )?(?:la|cette) nuit$/.test(text)) return at(MORNING);
  if (/^jusqu'a ce soir$/.test(text)) return at(EVENING);
  if (/^jusqu'a \d/.test(text)) return isClock ? at(Number(clock[1]), Number(clock[2] || 0)) : null;
  const span = /^(?:pendant |de |pour )?(\d+|une?) ?(min(?:utes?)?|h(?:eures?)?|j(?:ours?)?)$/.exec(text);
  const count = span ? Number(span[1]) || (/^une?$/.test(span[1]) ? 1 : 0) : 0;
  const unit = span?.[2][0] === 'm' ? 60_000 : span?.[2][0] === 'h' ? 3_600_000 : 86_400_000;
  return count > 0 && count * unit <= 30 * 86_400_000 ? now + count * unit : null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]');
/** One alternation of a list, longest first so that "mets en vente" wins over "mets". */
const any = (list: string[]) => `(?:${[...list].sort((a, b) => b.length - a.length).map(escape).join('|')})`;
const LEADING = new RegExp(`^${any(LEADING_FILLERS)}(?:[ ,!]+|$)`);
const TRAILING = new RegExp(`(?:[ ,]+)${any(TRAILING_FILLERS)}$`);
const OBJECT = any(PILOT_OBJECTS);
const RESUME = new RegExp(`^${any(RESUME_VERBS)}(?: ${OBJECT})?$`);
const PAUSE = new RegExp(`^(${any(PAUSE_VERBS)})(?: ${OBJECT})?(?: (.+))?$`);
const TIME_START = /^(?:pendant|pour|jusqu|jusque|des|\d|une?\b|la nuit|cette nuit|demain|ce soir|toute la)/;
const ARTICLE = `(?: (?:la carte|une carte|ma carte|mes cartes|les cartes|la|le|les|l'|un|une|ma|mon|mes|du|de la|des))?`;
const GOAL = new RegExp(`^${any(GOAL_VERBS)}${ARTICLE} (.+)$`);
/** A goal never starts with these: "je veux savoir", "je veux que tu". */
const NOT_A_CARD = /^(?:savoir|voir|que|qu'|faire|mettre|vendre|une pause|pause|tu|connaitre|comprendre|plus|infos?|des infos|le prix|un bilan|un resume|aide|de l'aide|mes ventes)\b/;
const SELL = new RegExp(`^${any(SELL_VERBS)}${ARTICLE} (.+?)(?: ${any(SELL_TAILS)})?$`);
/** "mets shinobu en vente": the card between the verb and the sale. */
const SELL_AROUND = new RegExp(`^(?:mets|met|mettre|place|remets|remet)${ARTICLE} (.+?) (?:en vente|a la vente|sur le marche)(?: ${any(SELL_TAILS)})?$`);
const SEARCH = new RegExp(`^${any(SEARCH_VERBS)}${ARTICLE} (.+)$`);
/** Replies of the bot's own, only when the whole message is one of them. */
const SMALL_TALK = new Set(['merci', 'bonjour']);

const tokens = (text: string) => text.replace(/['-]/g, ' ').split(/\s+/).filter(Boolean);

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let before = prev;
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]));
      // Two letters swapped count as one typo.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** Same word, or a typo in a long one: one letter off from 5 letters, two from 8. */
export function isNear(a: string, b: string): boolean {
  if (a === b) return true;
  const shortest = Math.min(a.length, b.length);
  return shortest >= 5 && Math.abs(a.length - b.length) <= 2 && distance(a, b) <= (shortest >= 8 ? 2 : 1);
}

const PHRASES = INTENTS.map(({ command, phrases }) => ({ command, phrases: phrases.map(tokens) }));

/** The intent whose longest phrase appears in the words, typos allowed. */
function matchIntent(words: string[]): string | null {
  let best: { command: string; size: number } | null = null;
  for (const { command, phrases } of PHRASES) {
    for (const phrase of phrases) {
      if (SMALL_TALK.has(command)) continue;
      const found = words.some((_, i) => phrase.every((w, k) => words[i + k] !== undefined && isNear(words[i + k], w)));
      if (found && (!best || phrase.length > best.size)) best = { command, size: phrase.length };
    }
  }
  return best?.command ?? null;
}

/** Thanks or a greeting, when nothing else is said. */
function matchSmallTalk(words: string[]): string | null {
  for (const { command, phrases } of PHRASES.filter((p) => SMALL_TALK.has(p.command))) {
    const known = new Set(phrases.flat());
    if (words.length && words.every((w) => known.has(w) || [...known].some((k) => isNear(w, k)))) return command;
  }
  return null;
}

/** The screens closest to a sentence that matched nothing. */
function suggest(words: string[]): string[] {
  const useful = words.filter((w) => w.length >= 3 && !SENTENCE_WORDS.has(w));
  const scored = PHRASES.filter((p) => !SMALL_TALK.has(p.command) && p.command !== 'carte').map(({ command, phrases }) => {
    const vocabulary = new Set(phrases.flat());
    return { command, score: useful.filter((w) => [...vocabulary].some((v) => v.length >= 3 && isNear(w, v))).length };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 3).map((s) => s.command);
  for (const fallback of ['accueil', 'demandes', 'aide']) if (picked.length < 3 && !picked.includes(fallback)) picked.push(fallback);
  return picked;
}

/** The message without accents, politeness and punctuation around the order. */
export function cleanPhrase(raw: string): string {
  let q = simplify(raw).replace(/[’`]/g, "'").replace(/\s+/g, ' ')
    .replace(/qu'est[ -]ce/g, 'qu est ce').replace(/-(tu|moi|toi|vous|je|il|on|nous|le|la|les)\b/g, ' $1')
    .replace(/(?:^[\s,.!?]+)|(?:[\s,.!?…]+$)/g, '').replace(/ ?[!?]+/g, '');
  for (let guard = 0; guard < 6; guard++) {
    const next = q.replace(LEADING, '').replace(TRAILING, '').replace(/^[ ,]+|[ ,.]+$/g, '');
    if (!next || next === q) break;
    q = next;
  }
  return q;
}

/** Null when the text is no order: it is then a search. Nothing here spends chakra, each order is confirmed first. */
export function parsePhrase(raw: string, now = Date.now()): Phrase | null {
  const whole = simplify(raw).replace(/[’`]/g, "'").replace(/[\s,.!?…]+/g, ' ').trim();
  const talk = matchSmallTalk(tokens(whole));
  if (talk) return { kind: 'command', command: talk };
  const q = cleanPhrase(raw);
  if (!q) return null;
  if (/^(?:arrete|annule|abandonne|oublie|supprime|stoppe|stop|laisse tomber|efface) (?:l'|mon |cet |ton |l )?objectif$/.test(q)) return { kind: 'stop-goal' };
  if (/^(?:ou en est )?(?:mon |l')?objectif$|^(?:resume|bilan)$|^combien j'ai gagne$/.test(q)) return { kind: 'home' };
  if (RESUME.test(q)) return { kind: 'resume' };
  const pause = PAUSE.exec(q.replace(/^(?:mets?|mettre)(?: toi)?(?: (?:le|les|mes) pilotes?| tout| tous)? en pause\b/, 'pause'));
  if (pause) {
    const isPauseWord = /pause/.test(pause[1]);
    if (!pause[2]) return { kind: 'pause', until: null };
    const rest = pause[2].replace(/^(?:tout |tous )/, '');
    if (isPauseWord || TIME_START.test(rest)) {
      const until = parseEnd(rest.replace(/^des /, 'jusqu\'a ').replace(/^toute la nuit$/, 'la nuit'), now);
      if (until) return { kind: 'pause', until };
      if (isPauseWord) return { kind: 'pause-unclear' };
    }
  }
  const sell = SELL.exec(q) || SELL_AROUND.exec(q);
  if (sell) {
    const { words, rarities } = parseCardCriteria(sell[1]);
    if (words.some((w) => /^doublons?$/.test(w))) return { kind: 'sell-spares', rarities };
    if (words.length && !matchIntent(tokens(sell[1]))) return { kind: 'sell', name: words.join(' ') };
  }
  const goal = GOAL.exec(q);
  if (goal && !NOT_A_CARD.test(goal[1])) {
    const { words, max } = parseCardCriteria(goal[1].replace(/ (?:pour|a|max|maximum|au maximum|maxi) (?=\d)/, ' sous '));
    if (words.length && !matchIntent(tokens(goal[1]))) return { kind: 'goal', name: words.join(' '), max };
  }
  const search = SEARCH.exec(q);
  if (search) {
    const inside = matchIntent(tokens(search[1]));
    if (inside) return { kind: 'command', command: inside };
    return { kind: 'search', query: search[1] };
  }
  const words = tokens(q);
  const intent = matchIntent(words);
  if (intent) return { kind: 'command', command: intent };
  if (words.length >= 2 && words.some((w) => SENTENCE_WORDS.has(w))) return { kind: 'unknown', text: q, suggestions: suggest(words) };
  return null;
}
