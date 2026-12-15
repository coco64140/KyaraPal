import { describe, expect, it } from 'vitest';
import { toDesktopState } from '../src/renderer/android-host';

describe('android host', () => {
  it('builds the shell state from what the app stored, like the desktop does', () => {
    const now = 1_000_000_000;
    const state = toDesktopState({
      appVersion: '1.2.1',
      selectedAccountId: 'acc-1',
      theme: 'light',
      accounts: [{
        account: { id: 'acc-1', name: 'Principal', mode: 'silent', createdAt: 1 },
        raw: {
          settings: { masterEnabled: true },
          kmDashboard: { authenticated: true, me: { chakra: 120 } },
          kmDeals: [{ id: 'd', characterId: 5, name: 'E', paid: 10, target: 30, at: now }],
          kmRepriceHints: { 5: { evictedUntil: now + 1 }, 6: { evictedUntil: now - 1 } }
        } as never,
        meta: { url: 'https://kyara.games/', loading: false, gamesTabOpen: false, lastError: null },
        busy: false
      }, {
        account: { id: 'acc-2', name: 'Deux', mode: 'silent', createdAt: 2 },
        raw: {} as never,
        meta: { url: 'https://kyara.games/login', loading: false, gamesTabOpen: false, lastError: null },
        busy: true
      }]
    }, now);
    expect(state.config).toMatchObject({ selectedAccountId: 'acc-1', theme: 'light' });
    expect(state.accounts[0]).toMatchObject({ needsLogin: false, settings: { masterEnabled: true }, restUntil: { 5: now + 1 }, busy: false });
    expect(state.accounts[0].deals).toHaveLength(1);
    expect(state.accounts[1]).toMatchObject({ needsLogin: true, dashboard: null, deals: [], busy: true });
    expect(state.telegram.state).toBe('off');
  });
});
