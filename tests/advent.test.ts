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

  it('claims open doors without choice, notifies once on choice doors, and respects nextAt cache', async () => {
    const { chrome } = mockChrome();
    const { state } = await import('../src/content/state');
    state.currentSettings.autoClaimAdventEnabled = true;

    const futureReset = new Date(Date.now() + 3600_000).toISOString();
    const endsAt = new Date(Date.now() + 10 * 86400_000).toISOString();

    mocks.api.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown; auth?: boolean }) => {
      if (path === '/me/advent') {
        return {
          advent: {
            id: 'avent-2026',
            today: 8,
            nextAt: futureReset,
            endsAt,
            blocked: null,
            doors: [
              { day: 7, state: 'claimed' },
              { day: 8, state: 'open', choice: [{ tickets: 30 }, { bonusPacks: 5 }] },
              { day: 6, state: 'open', offered: true, gift: { tickets: 30 } }
            ]
          }
        };
      }
      if (path === '/me/advent/claim' && opts?.method === 'POST') {
        expect(opts.body).toEqual({ day: 6 });
        return { gift: { tickets: 30 }, steps: [], advent: { nextAt: futureReset, endsAt } };
      }
      return null;
    });

    const { executeAutoClaimAdvent } = await import('../src/content/automation/advent');
    const res = await executeAutoClaimAdvent();
    expect(res).toEqual({ claimedCount: 1, choicePendingDays: [8] });
    expect(mocks.journal).toHaveBeenCalledWith('claim', expect.stringContaining('30 tickets arcade'));
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      kmAdventCache: expect.objectContaining({ adventId: 'avent-2026', notifiedChoiceKey: 'avent-2026:8' })
    });
  });

  it('skips HTTP requests when cached nextAt is in the future or event has ended', async () => {
    mockChrome({
      kmAdventCache: { endsAt: Date.now() - 1000 }
    });
    const { executeAutoClaimAdvent } = await import('../src/content/automation/advent');
    expect(await executeAutoClaimAdvent()).toEqual({ claimedCount: 0, choicePendingDays: [] });
    expect(mocks.api).not.toHaveBeenCalled();

    vi.resetModules();
    mockChrome({
      kmAdventCache: { nextAt: Date.now() + 60_000, endsAt: Date.now() + 86400_000 }
    });
    const mod2 = await import('../src/content/automation/advent');
    expect(await mod2.executeAutoClaimAdvent()).toEqual({ claimedCount: 0, choicePendingDays: [] });
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
