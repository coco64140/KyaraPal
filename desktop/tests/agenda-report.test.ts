import { describe, expect, it } from 'vitest';
import type { AccountSnapshot } from '../src/shared/types';
import { groupAgenda, listAgenda, nextTicketReset } from '../src/renderer/agenda-report';

const HOUR = 3_600_000;
const now = new Date(2026, 11, 13, 14, 0).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const snap = (id: string, dashboard: object | null, over: object = {}) =>
  ({
    account: { id, name: id, mode: 'silent' }, settings: { masterEnabled: true, autoBoosterEnabled: true }, needsLogin: false,
    dashboard: dashboard && { authenticated: true, me: { freePacks: 4, freePacksMax: 10 }, ...dashboard }, ...over
  }) as unknown as AccountSnapshot;

describe('listAgenda', () => {
  it('merges every account, soonest first, and leaves out what is over or unknown', () => {
    const events = listAgenda([
      snap('a', {
        me: { freePacks: 4, freePacksMax: 10, nextFreeAt: iso(now + 2 * HOUR) },
        activeListings: [
          { id: 'l1', characterId: 5, name: 'Epsilon', rarity: 'E', price: 480, endsAt: iso(now + HOUR) },
          { id: 'l2', characterId: 5, price: 1, endsAt: iso(now - 1) },
          { id: 'l3', characterId: 5, price: 1 }
        ]
      }),
      snap('b', { me: { nextFreeAt: iso(now - HOUR) } }, { settings: { masterEnabled: false } }),
      snap('c', { me: { nextFreeAt: iso(now + 1) } }, { needsLogin: true }),
      snap('d', null)
    ], now);
    expect(events.map((e) => [e.accountId, e.kind])).toEqual([['b', 'booster'], ['a', 'listing'], ['a', 'booster']]);
    expect(events[0].detail).toContain('À ouvrir toi-même');
    expect(events[1].card).toEqual({ characterId: 5, name: 'Epsilon', rarity: 'E' });
    expect(events[2].detail).toContain("Le pilote s'en charge");
  });

  it('announces the ticket reset only where the arcade is open', () => {
    const [event, ...rest] = listAgenda([snap('a', { arcade: { today: 24, dayCap: 60 } }), snap('b', { arcade: { blocked: 'age' } }), snap('c', { arcade: { enabled: false } })], now);
    expect(rest).toEqual([]);
    expect(event).toMatchObject({ accountId: 'a', at: nextTicketReset(now), detail: 'Encore 36 à gagner avant, sur 60. Heure estimée' });
    expect(nextTicketReset(Date.UTC(2026, 11, 31, 23, 30))).toBe(Date.UTC(2027, 0, 1));
  });

  it('gives the next Advent door, or the one waiting for a choice', () => {
    const advent = (value: object) => listAgenda([snap('a', {}, { advent: value })], now);
    const endsAt = now + 100 * HOUR;
    expect(advent({ nextAt: now + HOUR, endsAt, notifiedChoiceKey: 'avent:8' })).toMatchObject([{ at: now + HOUR, title: "Nouvelle case de l'Avent" }]);
    expect(advent({ endsAt, notifiedChoiceKey: 'avent-2026:13' })).toMatchObject([{ at: now, needsPlayer: true, title: "Case 13 de l'Avent" }]);
    expect(advent({ endsAt: now - 1, notifiedChoiceKey: 'avent-2026:13' })).toEqual([]);
    expect(advent({ nextAt: now - 1, endsAt })).toEqual([]);
  });
});

it('groupAgenda separates now, the hour, today, tomorrow and later days', () => {
  const at = (ms: number) => ({ key: String(ms), accountId: 'a', accountName: 'a', kind: 'listing' as const, at: ms, title: '', detail: '' });
  const groups = groupAgenda([now, now + HOUR - 1, now + HOUR, now + 2 * HOUR, now + 12 * HOUR, now + 40 * HOUR].map(at), now);
  expect(groups.map((g) => [g.label, g.events.length])).toEqual([['Maintenant', 1], ["Dans l'heure", 1], ["Aujourd'hui", 2], ['Demain', 1], ['Mardi 15 décembre', 1]]);
});
