import { vi } from 'vitest';
import type { AutopilotPullRecord, DashboardState, WishlistItem } from '../src/types/kyara';
import type { BuyHistoryItem, CumulativeStats, JournalItem } from '../src/types/journal';
import type { KyaraSettings } from '../src/types/settings';
import type { UpdateState } from '../src/types/updates';

type Loose<T> = T & Record<string, unknown>;

/** The tab fields the extension reads; the real chrome.tabs.Tab has many more. */
export interface FakeTab {
  id: number;
  url?: string;
  status?: string;
  active?: boolean;
  pinned?: boolean;
  discarded?: boolean;
}

/** Storage keys the tests read back; every other key stays unknown. */
export interface TestStorage {
  settings?: Loose<KyaraSettings>;
  kmDashboard?: Loose<DashboardState>;
  kmJournal?: Loose<JournalItem>[];
  kmBuyHistory?: Loose<BuyHistoryItem>[];
  kmCumulativeStats?: Loose<CumulativeStats>;
  kmBestPulls?: Loose<AutopilotPullRecord>[];
  kmWishlist?: Loose<WishlistItem>[];
  kmUpdate?: Loose<UpdateState>;
  kmPriceCache?: { at?: number; entries?: Record<string, Record<string, unknown>> };
  [key: string]: unknown;
}

export function eventMock() {
  // Listeners take whatever the real event passes; emit forwards the test's arguments unchecked.
  type Listener = (...args: never[]) => unknown;
  const listeners = new Set<Listener>();
  return {
    addListener: vi.fn((listener: Listener) => listeners.add(listener)),
    removeListener: vi.fn((listener: Listener) => listeners.delete(listener)),
    emit: (...args: unknown[]) => [...listeners].map((listener) => (listener as (...a: unknown[]) => unknown)(...args)),
    listeners
  };
}

export function mockChrome(initial: Record<string, unknown> = {}) {
  const data: TestStorage = structuredClone(initial);
  const sessionData: Record<string, unknown> = {};
  const onChanged = eventMock();
  const chromeMock = {
    runtime: {
      id: 'test-extension',
      getManifest: vi.fn((): { version: string; update_url?: string; content_scripts: unknown[]; side_panel?: { default_path: string } } => ({ version: '2.3.2', content_scripts: [], side_panel: { default_path: 'sidepanel/index.html' } })),
      getURL: vi.fn((path = '') => `chrome-extension://test-extension/${path}`),
      reload: vi.fn(),
      requestUpdateCheck: vi.fn(async () => ({ status: 'no_update' })),
      onMessage: eventMock(), onInstalled: eventMock(), onStartup: eventMock(), onUpdateAvailable: eventMock(),
      sendMessage: vi.fn(async () => ({ ok: true }))
    },
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, data[key]]))),
        set: vi.fn(async (items: Record<string, unknown>) => {
          const changes = Object.fromEntries(Object.entries(items).map(([key, newValue]) => [key, { oldValue: data[key], newValue }]));
          Object.assign(data, structuredClone(items));
          onChanged.emit(changes, 'local');
        })
      },
      session: {
        get: vi.fn(async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, sessionData[key]]))),
        set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(sessionData, structuredClone(items)); }),
        remove: vi.fn(async (keys: string | string[]) => { (Array.isArray(keys) ? keys : [keys]).forEach((key) => { delete sessionData[key]; }); })
      },
      onChanged
    },
    tabs: {
      query: vi.fn(async (_query?: unknown): Promise<FakeTab[]> => []),
      get: vi.fn(async (id: number): Promise<FakeTab> => ({ id, url: 'https://kyara.games/jouer', status: 'complete' })),
      sendMessage: vi.fn(async (_id: number, _payload: { type?: string; [key: string]: unknown }): Promise<unknown> => ({ ok: true, busy: false })),
      update: vi.fn(async (id: number, props: Partial<FakeTab>): Promise<FakeTab> => ({ id, ...props })),
      reload: vi.fn(),
      create: vi.fn(async (opts: { url?: string; active?: boolean; pinned?: boolean }): Promise<FakeTab> => ({ id: 99, url: opts?.url, status: 'complete', active: Boolean(opts?.active), pinned: Boolean(opts?.pinned) })),
      remove: vi.fn(async () => {}),
      onUpdated: eventMock(),
      onRemoved: eventMock()
    },
    sidePanel: { setPanelBehavior: vi.fn(async () => {}), open: vi.fn(async () => {}) },
    alarms: { get: vi.fn(async () => null), create: vi.fn(async () => {}), onAlarm: eventMock() },
    action: { setBadgeText: vi.fn(async () => {}), setBadgeBackgroundColor: vi.fn(async () => {}) },
    scripting: { executeScript: vi.fn(async () => [{ result: false }]), insertCSS: vi.fn(async () => {}) },
    notifications: { create: vi.fn(async () => {}) }
  };
  vi.stubGlobal('chrome', chromeMock);
  return { chrome: chromeMock, data };
}

export function mockLocks() {
  const held = new Set<string>();
  const waiters = new Map<string, Array<() => void>>();
  type LockCallback = (lock: { name: string } | null) => unknown;
  const request = vi.fn(async (name: string, optionsOrCallback: { ifAvailable?: boolean } | LockCallback, maybeCallback?: LockCallback) => {
    const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
    const callback = (typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback)!;
    if (held.has(name) && options.ifAvailable) return callback(null);
    while (held.has(name)) await new Promise<void>((resolve) => {
      waiters.set(name, [...(waiters.get(name) || []), resolve]);
    });
    held.add(name);
    try { return await callback({ name }); } finally {
      held.delete(name);
      const pending = waiters.get(name) || [];
      waiters.delete(name);
      pending.forEach((resolve) => resolve());
    }
  });
  vi.stubGlobal('navigator', { locks: { request }, language: 'fr' });
  return { request, held };
}
