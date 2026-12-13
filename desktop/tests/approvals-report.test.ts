import { describe, expect, it } from 'vitest';
import type { Approval } from '../../src/lib/approvals';
import type { AccountSnapshot } from '../src/shared/types';
import { alwaysAccept, listApprovals, requestLabel, spentToday } from '../src/renderer/approvals-report';

const now = Date.now();
const HOUR = 3_600_000;
const ask = (over: Partial<Approval>): Approval => ({ kind: 'sell', characterId: 1, name: 'A', rarity: 'L', qty: 1, amount: 500, at: now, status: 'pending', ...over });
const snap = (id: string, approvals: Approval[]) => ({ account: { id, name: id }, approvals }) as unknown as AccountSnapshot;

describe('approvals report', () => {
  it('merges the accounts and leaves out what is out of date', () => {
    const { pending, decided } = listApprovals([
      snap('a', [ask({ at: now - HOUR }), ask({ kind: 'buy', characterId: 2, at: now - 3 * HOUR })]),
      snap('b', [ask({ characterId: 3 }), ask({ characterId: 4, status: 'refused', at: now - 48 * HOUR })])
    ], now);
    expect(pending.map((r) => [r.accountId, r.characterId])).toEqual([['b', 3], ['a', 1]]);
    expect(decided.map((r) => r.characterId)).toEqual([4]);
  });

  it('relaxes only the rule behind the request', () => {
    expect(alwaysAccept(ask({}), { askBeforeSellRarities: ['E', 'L'] })).toEqual({ label: 'Accepter et toujours vendre les légendaires', patch: { askBeforeSellRarities: ['E'] } });
    expect(alwaysAccept(ask({ kind: 'buy', amount: 900 }), { askBeforeBuyAbove: 100 }).patch).toEqual({ askBeforeBuyAbove: 900 });
    expect(requestLabel(ask({ kind: 'recycle', qty: 2, amount: 24 }))).toMatch(/^Recycler 2 exemplaires pour 24\s◆$/);
  });

  it("counts only today's purchases", () => {
    const today = new Date(now);
    expect(spentToday({ buySpent: { day: today.toDateString(), amount: 30 } } as AccountSnapshot, today)).toBe(30);
    expect(spentToday({ buySpent: { day: 'Mon Jan 01 2024', amount: 30 } } as AccountSnapshot, today)).toBe(0);
  });
});
