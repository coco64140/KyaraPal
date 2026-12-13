import { describe, expect, it } from 'vitest';
import type { AccountSnapshot } from '../src/shared/types';
import { attentionItems } from '../src/renderer/attention';

const snap = (id: string, over: { needsLogin?: boolean; masterEnabled?: boolean; freePacks?: number }) =>
  ({
    account: { id, name: id, mode: 'silent', createdAt: 1 },
    settings: { masterEnabled: over.masterEnabled ?? true },
    needsLogin: over.needsLogin ?? false,
    dashboard: { authenticated: true, me: { id: 1, freePacks: over.freePacks ?? 3, freePacksMax: 10 } }
  }) as unknown as AccountSnapshot;

describe('attentionItems', () => {
  it('stays empty while every pilot can work', () => {
    expect(attentionItems([snap('a', {}), snap('b', { masterEnabled: false }), snap('c', { freePacks: 10 })])).toEqual([]);
  });

  it('puts logins first, then full reserves of paused accounts', () => {
    const items = attentionItems([snap('full', { masterEnabled: false, freePacks: 10 }), snap('out', { needsLogin: true, masterEnabled: false, freePacks: 10 })]);
    expect(items.map((i) => [i.accountId, i.action])).toEqual([['out', 'connect'], ['full', 'resume']]);
  });
});
