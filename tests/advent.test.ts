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

  it('never opens a door, announces the newest one once, and forgets it when the player has opened it', async () => {
    const { chrome } = mockChrome();
    const nextAt = new Date(Date.now() + 3600_000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 86400_000).toISOString();
    const answer = (doors: object[]) => mocks.api.mockResolvedValue({ advent: { id: 'avent-2026', nextAt, endsAt, blocked: null, doors } });
    const { remindAdventDoor } = await import('../src/content/automation/advent');

    answer([{ day: 6, state: 'open', gift: { tickets: 30 } }, { day: 7, state: 'claimed' }, { day: 8, state: 'open', choice: [{ tickets: 30 }] }]);
    await remindAdventDoor();
    await remindAdventDoor();
    expect(mocks.api.mock.calls).toEqual([['/me/advent'], ['/me/advent']]);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({
      kmAdventCache: { adventId: 'avent-2026', endsAt: Date.parse(endsAt), notifiedChoiceKey: 'avent-2026:8' }
    });

    answer([{ day: 8, state: 'claimed' }]);
    await remindAdventDoor();
    expect(chrome.storage.local.set).toHaveBeenLastCalledWith({
      kmAdventCache: { adventId: 'avent-2026', endsAt: Date.parse(endsAt), nextAt: Date.parse(nextAt) }
    });
  });

  it('skips HTTP requests when cached nextAt is in the future or event has ended', async () => {
    mockChrome({
      kmAdventCache: { endsAt: Date.now() - 1000 }
    });
    const { remindAdventDoor } = await import('../src/content/automation/advent');
    await remindAdventDoor();
    expect(mocks.api).not.toHaveBeenCalled();

    vi.resetModules();
    mockChrome({
      kmAdventCache: { nextAt: Date.now() + 60_000, endsAt: Date.now() + 86400_000 }
    });
    const mod2 = await import('../src/content/automation/advent');
    await mod2.remindAdventDoor();
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
