import { parseCardCriteria, simplify } from '../renderer/card-report';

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
  | { kind: 'pause-unclear' };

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

/** Null when the text is no order: it is then a search. Nothing here spends chakra, each order is confirmed first. */
export function parsePhrase(raw: string, now = Date.now()): Phrase | null {
  const q = simplify(raw).replace(/’/g, "'").replace(/\s+/g, ' ').replace(/(?: ?(?:[.!?]|s'il te plait|stp))+$/, '');
  if (/^(?:arrete|annule|abandonne|oublie|supprime) (?:l'|mon |cet )?objectif$/.test(q)) return { kind: 'stop-goal' };
  if (/^(?:ou en est )?(?:mon |l')?objectif$|^(?:resume|bilan)$|^combien j'ai gagne$/.test(q)) return { kind: 'home' };
  if (/^(?:reprends?|relance|redemarre|lance)(?: (?:le|les|mes) pilotes?)?$/.test(q)) return { kind: 'resume' };
  const pause = /^(?:mets?(?: toi)?(?: (?:le|les|mes) pilotes?)? en )?pause(?: (.+))?$/.exec(q);
  if (pause) {
    if (!pause[1]) return { kind: 'pause', until: null };
    const until = parseEnd(pause[1], now);
    return until ? { kind: 'pause', until } : { kind: 'pause-unclear' };
  }
  const goal = /^(?:obtiens|obtenir|trouve|achete|procure|je veux|j'aimerais)(?:[- ]moi)?(?: (?:avoir|obtenir|drop))? (.+)$/.exec(q);
  if (goal) {
    const { words, max } = parseCardCriteria(goal[1].replace(/ (?:pour|a) (?=\d)/, ' sous '));
    return words.length ? { kind: 'goal', name: words.join(' '), max } : null;
  }
  const sell = /^(?:vends?|vendre)(?:[- ]moi)? (.+)$/.exec(q);
  if (sell) {
    const { words, rarities } = parseCardCriteria(sell[1]);
    if (words.some((w) => /^doublons?$/.test(w))) return { kind: 'sell-spares', rarities };
    return words.length ? { kind: 'sell', name: words.join(' ') } : null;
  }
  return null;
}
