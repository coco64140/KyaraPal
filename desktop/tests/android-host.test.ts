import { describe, expect, it } from 'vitest';
import { toDesktopState } from '../src/renderer/android-host';

describe('android host', () => {
  it('builds the shell state from what the app stored, like the desktop does', () => {
    const now = 1_000_000_000;
    const host = {
      appVersion: '1.2.1',
      selectedAccountId: 'acc-1',
      theme: 'light' as const,
      discord: { enabled: true } as never,
      autoTrade: { enabled: true } as never,
      autoTradeStatus: { quotaLimit48h: 2800, quotaUsed48h: 300 } as never,
      updater: { status: 'waiting' as const, currentVersion: '1.2.1', availableVersion: '1.5.0' },
      phone: { batteryEcoMode: true } as never,
      accounts: [{
        account: { id: 'acc-1', name: 'Principal', mode: 'hybrid' as const, createdAt: 1 },
        raw: {
          settings: { masterEnabled: true },
          kmDashboard: { authenticated: true, me: { chakra: 120 } },
          kmDeals: [{ id: 'd', characterId: 5, name: 'E', paid: 10, target: 30, at: now }],
          kmRepriceHints: { 5: { evictedUntil: now + 1 }, 6: { evictedUntil: now - 1 } }
        } as never,
        meta: { url: 'https://kyara.games/', loading: false, gamesTabOpen: false, lastError: null },
        busy: false
      }, {
        account: { id: 'acc-2', name: 'Deux', mode: 'silent' as const, createdAt: 2 },
        raw: {} as never,
        meta: { url: 'https://kyara.games/login', loading: false, gamesTabOpen: false, lastError: null },
        busy: true
      }]
    };
    const state = toDesktopState(host, now);
    expect(state.config).toMatchObject({ selectedAccountId: 'acc-1', theme: 'light' });
    expect(state.accounts[0]).toMatchObject({ needsLogin: false, settings: { masterEnabled: true }, restUntil: { 5: now + 1 }, busy: false });
    expect(state.accounts[0].deals).toHaveLength(1);
    expect(state.accounts[1]).toMatchObject({ needsLogin: true, dashboard: null, deals: [], busy: true });
    expect(state.telegram.state).toBe('off');
    expect(state.config).toMatchObject({ discord: { enabled: true }, autoTrade: { enabled: true }, phone: { batteryEcoMode: true } });
    expect(state.updater.availableVersion).toBe('1.5.0');
    // The site opens because the player asked, not because of a mode kept from the PC.
    expect(state.accounts.map((a) => a.account.mode)).toEqual(['silent', 'silent']);
    expect(toDesktopState(host, now, undefined, 'acc-2').accounts.map((a) => a.account.mode)).toEqual(['silent', 'hybrid']);
  });
});
