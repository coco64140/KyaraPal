import { describe, expect, it } from 'vitest';
import { journalLines } from '../src/renderer/next/journal-lines';
import type { AccountSnapshot } from '../src/shared/types';

const MIN = 60_000;
const T = 1_800_000_000_000;
const account = (name: string, journal: Array<{ ts: number; message: string; type?: string }>) =>
  ({ account: { id: name, name }, journal }) as unknown as AccountSnapshot;

describe('journalLines', () => {
  it('merges the same message of several accounts and adds up what they earned', () => {
    const recycled = 'Recyclage : 3 cartes (+20 ◆)';
    const lines = journalLines([
      account('A', [{ ts: T, message: recycled, type: 'recycle' }, { ts: T - MIN, message: 'Booster ouvert', type: 'open' }]),
      account('B', [{ ts: T - 2 * MIN, message: recycled, type: 'recycle' }])
    ], 10);
    expect(lines.map((l) => [l.message, l.accounts, l.count, l.gain])).toEqual([
      [recycled, ['A', 'B'], 2, 40],
      ['Booster ouvert', ['A'], 1, 0]
    ]);
  });

  it('keeps apart the same message ten minutes later', () => {
    const lines = journalLines([account('A', [{ ts: T, message: 'x' }, { ts: T - 11 * MIN, message: 'x' }])], 10);
    expect(lines).toHaveLength(2);
  });

  it('still counts repeats once the limit is reached', () => {
    const lines = journalLines([account('A', [{ ts: T, message: 'x' }, { ts: T - MIN, message: 'y' }, { ts: T - 2 * MIN, message: 'x' }])], 1);
    expect(lines).toEqual([expect.objectContaining({ message: 'x', count: 2 })]);
  });
});
