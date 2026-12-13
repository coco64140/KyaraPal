import { describe, expect, it } from 'vitest';
import { describeResult } from '../src/renderer/account-actions';

// plural() and chakra() use no-break spaces.
const text = (...args: Parameters<typeof describeResult>) => describeResult(...args).replace(/\u00a0/g, ' ');

describe('describeResult', () => {
  it('lists only what changed', () => {
    expect(text('cycle', { ok: true, summary: { opened: 2, recycledCopies: 0, listed: 1, bought: 0 } }))
      .toBe('2 boosters ouverts, 1 carte mise en vente');
    expect(text('recycle', { ok: true, recRes: { recycledCopies: 3, chakraGained: 12 } })).toBe('3 cartes recyclées, 12 ◆ gagnés');
  });

  it('says when nothing changed or the action failed', () => {
    expect(text('sell', { ok: true, sellRes: { listedCount: 0 } })).toBe('Rien de nouveau en vente. Les cartes qui attendent ton accord sont dans À valider.');
    expect(text('boosters', { ok: false, error: 'Kyara est déconnecté' })).toBe('Kyara est déconnecté');
    expect(text('buy', null)).toBe("L'action n'a pas abouti.");
  });
});
