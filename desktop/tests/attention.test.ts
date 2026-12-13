import { describe, expect, it } from 'vitest';
import type { AccountSnapshot } from '../src/shared/types';
import { attentionItems } from '../src/renderer/attention';

const snap = (id: string, over: { needsLogin?: boolean; masterEnabled?: boolean; freePacks?: number; pilotIssue?: AccountSnapshot['pilotIssue'] }) =>
  ({
    account: { id, name: id, mode: 'silent', createdAt: 1 },
    settings: { masterEnabled: over.masterEnabled ?? true },
    needsLogin: over.needsLogin ?? false,
    pilotIssue: over.pilotIssue,
    dashboard: { authenticated: true, me: { id: 1, freePacks: over.freePacks ?? 3, freePacksMax: 10 } }
  }) as unknown as AccountSnapshot;

describe('attentionItems', () => {
  it('stays empty while every pilot can work', () => {
    expect(attentionItems([snap('a', {}), snap('b', { masterEnabled: false }), snap('c', { freePacks: 10 })])).toEqual([]);
  });

  it('reports a stuck pilot, but not one that is paused', () => {
    const issue = { since: Date.now(), message: 'Kyara est injoignable.' };
    const items = attentionItems([
      snap('down', { pilotIssue: { ...issue, isDown: true } }),
      snap('task', { pilotIssue: { ...issue, isDown: false } }),
      snap('paused', { masterEnabled: false, pilotIssue: { ...issue, isDown: true } })
    ]);
    expect(items.map((i) => [i.accountId, i.action])).toEqual([['down', 'retry'], ['task', 'journal']]);
    expect(items[0].detail).toContain('Kyara est injoignable.');
  });

  it('puts logins first, then full reserves of paused accounts', () => {
    const items = attentionItems([snap('full', { masterEnabled: false, freePacks: 10 }), snap('out', { needsLogin: true, masterEnabled: false, freePacks: 10 })]);
    expect(items.map((i) => [i.accountId, i.action])).toEqual([['out', 'connect'], ['full', 'resume']]);
  });
});
