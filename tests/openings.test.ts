import { expect, it, vi } from 'vitest';
import { recordMythicOpenings } from '../src/content/openings';

it('keeps the boosters that held a mythic, as Kyara answered, without the profile', async () => {
  let stored: Record<string, unknown> = {};
  vi.stubGlobal('chrome', { storage: { local: { get: async () => stored, set: async (patch: object) => { stored = { ...stored, ...patch }; } } } });
  const opened = (id: number, rarity: string) => ({ cards: [{ id: 1, rarity: 'C' }, { id, rarity, num: '#1/9' }], golden: true, user: { pseudo: 'moi' } });
  await recordMythicOpenings('std', [opened(2, 'L'), opened(3, 'M')]);
  await recordMythicOpenings('std', [opened(4, 'E')]);
  await recordMythicOpenings(undefined, [opened(5, 'M')]);
  for (const id of [6, 7, 8]) await recordMythicOpenings('std', [opened(id, 'M')]);
  const kept = stored.kmMythicOpenings as Array<{ packId: string; result: ReturnType<typeof opened> }>;
  expect(kept.map((o) => o.result.cards[1].id)).toEqual([8, 7, 6]);
  expect(kept[0]).toMatchObject({ packId: 'std', result: { golden: true, cards: [{}, { num: '#1/9' }] } });
  expect(JSON.stringify(kept)).not.toContain('moi');
});
