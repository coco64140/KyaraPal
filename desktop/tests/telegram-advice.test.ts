import { describe, expect, it } from 'vitest';
import type { ApprovalRow } from '../src/renderer/approvals-report';
import { advise, digestReply, noteAnswer, snooze, type Habit } from '../src/main/telegram-advice';
import { parsePhrase } from '../src/main/telegram-phrases';

const row = (over: Partial<ApprovalRow>): ApprovalRow =>
  ({ kind: 'sell', characterId: 1, name: 'A', rarity: 'E', qty: 1, amount: 100, at: 0, status: 'pending', accountId: 'a', accountName: 'P', ...over });
const at = (median: number | null) => ({ median, lowest: null });

describe('advise', () => {
  it('only says yes when the usual price backs it', () => {
    const yes = (over: Partial<ApprovalRow>, median: number | null) => advise(row(over), at(median)).isYes;
    expect([yes({}, 100), yes({}, 111), yes({}, 120), yes({}, null)]).toEqual([true, true, false, false]);
    expect([yes({ rarity: 'M' }, 100), yes({ kind: 'recycle', rarity: 'M' }, 1)]).toEqual([false, false]);
    expect([yes({ kind: 'recycle', amount: 100, qty: 2 }, 60), yes({ kind: 'recycle', amount: 100, qty: 2 }, 50)]).toEqual([false, true]);
    expect([yes({ kind: 'buy' }, 100), yes({ kind: 'buy' }, 99), yes({ kind: 'buy', isRisky: true }, 500)]).toEqual([true, false, false]);
    expect([yes({ kind: 'buy', target: 200 }, 150), yes({ kind: 'buy', target: 101 }, 150)]).toEqual([true, false]);
  });

  it('stays within what Telegram accepts for a hundred requests', () => {
    const rows = Array.from({ length: 100 }, (_, i) => row({ characterId: i, name: 'Un nom de carte vraiment très long '.repeat(2), accountName: 'Compte' }));
    const { text } = digestReply('x', rows.map((r, i) => ({ row: r, advice: advise(r, at(i % 2 ? 100 : 500)) })), true);
    expect(text.length).toBeLessThan(4_000);
    expect(text).toContain('et 42');
  });
});

describe('noteAnswer', () => {
  it('speaks at the third yes in a row, never for a mythic, and waits after a no', () => {
    const habits: Record<string, Habit> = {};
    const say = (isYes: boolean, over: Partial<ApprovalRow> = {}) => noteAnswer(habits, row(over), isYes);
    expect([say(true), say(true), say(false), say(true), say(true), say(true, { amount: 300 })]).toEqual([false, false, false, false, false, true]);
    expect(habits['a:sell:E'].max).toBe(300);
    expect(Array.from({ length: 5 }, () => say(true, { rarity: 'M' }))).not.toContain(true);
    snooze(habits['a:sell:E']);
    expect(Array.from({ length: 10 }, () => say(true)).indexOf(true)).toBe(9);
  });
});

describe('parsePhrase', () => {
  // A Wednesday at 14:00.
  const now = new Date(2026, 11, 16, 14).getTime();
  const when = (text: string) => { const p = parsePhrase(text, now); return p?.kind === 'pause' && p.until ? new Date(p.until).toString().slice(8, 21) : p?.kind; };

  it('understands goals and sales', () => {
    expect(parsePhrase('Obtiens Kaneki sous 2000')).toEqual({ kind: 'goal', name: 'kaneki', max: 2_000 });
    expect(parsePhrase('je veux avoir Ken Kaneki pour 1,5k stp')).toEqual({ kind: 'goal', name: 'ken kaneki', max: 1_500 });
    expect(parsePhrase('Trouve-moi la carte Gojo.')).toEqual({ kind: 'goal', name: 'gojo', max: null });
    expect(parsePhrase("arrête l'objectif")).toEqual({ kind: 'stop-goal' });
    expect(parsePhrase('vends mes doublons épiques et rares')).toEqual({ kind: 'sell-spares', rarities: ['R', 'E'] });
    expect(parsePhrase('vends gojo')).toEqual({ kind: 'sell', name: 'gojo' });
  });

  it('understands when a pause ends', () => {
    expect(when('pause')).toBe('pause');
    expect(['pause 2 heures', "pause jusqu'à demain", "Pause jusqu’à 18h30", "pause jusqu'à 9h", "mets les pilotes en pause jusqu'à demain 10h", 'pause cette nuit', 'pause 1 jour'].map(when))
      .toEqual(['16 2026 16:00', '17 2026 08:00', '16 2026 18:30', '17 2026 09:00', '17 2026 10:00', '17 2026 08:00', '17 2026 14:00']);
    expect(["pause jusqu'à 99h", 'pause un peu', 'pause 900 jours'].map(when)).toEqual(['pause-unclear', 'pause-unclear', 'pause-unclear']);
  });

  it('leaves searches alone', () => {
    for (const text of ['gojo', 'mythique au-dessus de 1000', 'Alpha Vendetta', 'une mythique']) expect(parsePhrase(text)).toBeNull();
  });
});
