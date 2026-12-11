import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initDevPreviewIfNeeded } from '../src/sidepanel/dev-preview';
import type { TestStorage } from './chrome';

describe('dev-preview harness', () => {
  const originalChrome = (globalThis as unknown as Record<string, unknown>).chrome;

  beforeEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).chrome;
  });

  afterEach(() => {
    (globalThis as unknown as Record<string, unknown>).chrome = originalChrome;
  });

  it('installs mock chrome when chrome is undefined', async () => {
    expect((globalThis as unknown as Record<string, unknown>).chrome).toBeUndefined();
    initDevPreviewIfNeeded();
    expect((globalThis as unknown as Record<string, unknown>).chrome).toBeDefined();
    expect((globalThis as unknown as { chrome: typeof globalThis.chrome }).chrome.storage.local).toBeDefined();

    const stored = (await (globalThis as unknown as { chrome: typeof globalThis.chrome }).chrome.storage.local.get(['kmDashboard', 'settings'])) as Pick<TestStorage, 'kmDashboard' | 'settings'>;
    expect(stored.kmDashboard).toBeDefined();
    expect(stored.kmDashboard?.me?.pseudo).toBe('KyaraMaster');
    expect(stored.kmDashboard?.me?.chakra).toBe(4850);
    expect(stored.kmDashboard?.duplicates?.length).toBe(8);
    expect(stored.kmDashboard?.activeListings?.length).toBe(6);
    expect(stored.settings?.autoSellMode).toBe('adaptive');
  });

  it('handles runtime.sendMessage interactively', async () => {
    initDevPreviewIfNeeded();
    const chrome = (globalThis as unknown as { chrome: typeof globalThis.chrome }).chrome;

    const resRefresh = await chrome.runtime.sendMessage({ type: 'km:cmd:refresh' });
    expect(resRefresh.ok).toBe(true);
    expect(resRefresh.dashboard.me.pseudo).toBe('KyaraMaster');

    const resCycle = await chrome.runtime.sendMessage({ type: 'km:cmd:run-cycle' });
    expect(resCycle.ok).toBe(true);
    expect(resCycle.summary.listed).toBe(3);

    const storedJournal = (await chrome.storage.local.get('kmJournal')) as Pick<TestStorage, 'kmJournal'>;
    expect(storedJournal.kmJournal?.[0].message).toContain('Lot Vente Rapide');

    const resSell = await chrome.runtime.sendMessage({ type: 'km:sell-duplicates-live' });
    expect(resSell.ok).toBe(true);
    expect(resSell.data.listedCount).toBe(4);
  });

  it('does nothing if native chrome.storage.local already exists', () => {
    const nativeMock = { storage: { local: { get: () => {} } } };
    (globalThis as unknown as Record<string, unknown>).chrome = nativeMock;

    initDevPreviewIfNeeded();
    expect((globalThis as unknown as Record<string, unknown>).chrome).toBe(nativeMock);
  });
});
