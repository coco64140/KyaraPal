import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome } from './chrome';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  journal: vi.fn(),
  notify: vi.fn()
}));

vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/journal', () => ({ appendJournal: mocks.journal }));
vi.mock('../src/content/utils', () => ({ notifyDesktop: mocks.notify }));

describe('advent calendar automation', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockChrome();
  });

  it('formats all Kyara Advent reward types clearly', async () => {
    const { formatAdventGift } = await import('../src/content/automation/advent');
    expect(formatAdventGift({ tickets: 30, bonusPacks: 5, grant: { pack: 'golden', count: 1 } }))
      .toBe('Boosters bonus ×5, 1× Booster doré, 30 tickets arcade');
    expect(formatAdventGift({ regen: { pct: 25, hours: 12 }, stock: { plus: 5, hours: 12 }, replays: 2, noDup: 1 }))
      .toBe('Régén. +25% (12h), Stock +5 (12h), Relance gratuite ×2, Anti-doublon ×1');
  });

  it('never opens a door by default, announces the newest one once, and forgets it when the player has opened it', async () => {
    const { chrome } = mockChrome();
    const nextAt = new Date(Date.now() + 3600_000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 86400_000).toISOString();
    const answer = (doors: object[]) => mocks.api.mockResolvedValue({ advent: { id: 'avent-2026', nextAt, endsAt, blocked: null, doors } });
    const { handleAdventDoors } = await import('../src/content/automation/advent');

    answer([{ day: 6, state: 'open', gift: { tickets: 30 } }, { day: 7, state: 'claimed' }, { day: 8, state: 'open', choice: [{ tickets: 30 }] }]);
    await handleAdventDoors();
    await handleAdventDoors();
    expect(mocks.api.mock.calls).toEqual([['/me/advent'], ['/me/advent']]);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({
      kmAdventCache: { adventId: 'avent-2026', endsAt: Date.parse(endsAt), notifiedChoiceKey: 'avent-2026:8' }
    });

    answer([{ day: 8, state: 'claimed' }]);
    await handleAdventDoors();
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({
      kmAdventCache: { adventId: 'avent-2026', endsAt: Date.parse(endsAt), nextAt: Date.parse(nextAt) }
    });
  });

  it('opens the doors once the player asked for it, but leaves a bonus to choose', async () => {
    const { chrome } = mockChrome();
    const { state } = await import('../src/content/state');
    state.currentSettings.autoOpenAdventEnabled = true;
    const nextAt = new Date(Date.now() + 3600_000).toISOString();
    let doors: object[] = [{ day: 6, state: 'open', gift: { tickets: 30 } }, { day: 8, state: 'open', choice: [{ tickets: 30 }] }];
    mocks.api.mockImplementation(async (path: string) => path === '/me/advent' ? { advent: { id: 'avent-2026', nextAt, doors } } : { gift: { tickets: 30 } });
    const { handleAdventDoors } = await import('../src/content/automation/advent');

    expect(await handleAdventDoors()).toBe(true);
    expect(mocks.api.mock.calls.filter(([path]) => path === '/me/advent/claim')).toEqual([['/me/advent/claim', expect.objectContaining({ method: 'POST', body: { day: 6 } })]]);
    expect(mocks.journal).toHaveBeenCalledWith('claim', expect.stringContaining('30 tickets arcade'));
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({ kmAdventCache: { adventId: 'avent-2026', notifiedChoiceKey: 'avent-2026:8' } });

    // A refused door waits before the next try instead of being asked on every pass.
    doors = [{ day: 9, state: 'open', gift: { tickets: 30 } }];
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/me/advent') return { advent: { id: 'avent-2026', nextAt, doors } };
      throw new Error('refus');
    });
    expect(await handleAdventDoors()).toBe(false);
    mocks.api.mockClear();
    expect(await handleAdventDoors()).toBe(false);
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it('skips HTTP requests when cached nextAt is in the future or event has ended', async () => {
    mockChrome({
      kmAdventCache: { endsAt: Date.now() - 1000 }
    });
    const { handleAdventDoors } = await import('../src/content/automation/advent');
    await handleAdventDoors();
    expect(mocks.api).not.toHaveBeenCalled();

    vi.resetModules();
    mockChrome({
      kmAdventCache: { nextAt: Date.now() + 60_000, endsAt: Date.now() + 86400_000 }
    });
    const mod2 = await import('../src/content/automation/advent');
    await mod2.handleAdventDoors();
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
