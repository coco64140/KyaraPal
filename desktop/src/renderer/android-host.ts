import type { AccountMode, CatalogPayload, DesktopConfig, DesktopStatePayload, KyaraAccount, StoredData } from '../shared/types';
import { buildAccountSnapshot, SNAPSHOT_KEYS, type ViewMeta } from '../shared/snapshot';

/** What the Android app exposes to this page (mobile/.../webview/ShellBridge.kt). Every call returns JSON. */
export interface AndroidHost {
  state(keysJson: string): string;
  catalog(): string;
  command(reqId: string, accountId: string, commandJson: string): void;
  select(id: string): void;
  create(name: string): string;
  update(id: string, patchJson: string): string;
  remove(id: string): void;
  patch(id: string, patchJson: string): void;
  pauseAll(): void;
  resumeAll(): void;
  openSite(id: string, url: string): void;
  reload(id: string): void;
  openExternal(url: string): void;
  setTheme(theme: string): void;
  /** Phone-only screens: 'settings' or 'trades'. */
  openNative(screen: string): void;
}

interface HostState {
  appVersion: string;
  selectedAccountId: string | null;
  theme: 'dark' | 'light';
  accounts: Array<{ account: KyaraAccount; raw: StoredData; meta: ViewMeta; busy: boolean }>;
}

declare global {
  interface Window {
    KyaraPalHost?: AndroidHost;
    /** Called by the app when stored data or a page changed. */
    __kpPush?: () => void;
    __kpReply?: (reqId: string, resultJson: string, error: string) => void;
  }
}

const parse = <T>(json: string): T => JSON.parse(json || 'null') as T;
const unavailable = { ok: false, message: "Disponible seulement dans l'appli PC." };

/** Builds the state the shell expects from what the app stored for each account. */
export function toDesktopState(host: HostState, now = Date.now()): DesktopStatePayload {
  const config: DesktopConfig = {
    preventSleep: false,
    minimizeToTray: false,
    autoInstallUpdates: false,
    selectedAccountId: host.selectedAccountId,
    theme: host.theme
  };
  return {
    appVersion: host.appVersion,
    accounts: host.accounts.map((a) => buildAccountSnapshot(a.account, a.raw || {}, a.meta, { busy: a.busy, pilotIssue: null }, now)),
    config,
    updater: { status: 'idle', currentVersion: host.appVersion },
    sharedHub: { hits: 0, misses: 0, entries: 0, sisterListingsTracked: 0, selfUndercutPrevented: 0 },
    telegram: { state: 'off', botName: null, link: null, qrSvg: null, error: null }
  };
}

/** On Android, stands in for the Electron preload so the same screens run on the phone. */
export function installAndroidHost(host: AndroidHost): void {
  document.documentElement.dataset.platform = 'android';
  const keys = JSON.stringify(SNAPSHOT_KEYS);
  const read = (): DesktopStatePayload => toDesktopState(parse<HostState>(host.state(keys)));
  document.documentElement.dataset.theme = read().config.theme === 'light' ? 'light' : 'dark';
  const listeners = new Set<(payload: DesktopStatePayload) => void>();
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let timer = 0;
  // Several changes arrive together while a cycle runs: one read for all of them.
  window.__kpPush = () => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      const state = read();
      listeners.forEach((cb) => cb(state));
    }, 150);
  };
  window.__kpReply = (reqId, resultJson, error) => {
    const p = pending.get(reqId);
    if (!p) return;
    pending.delete(reqId);
    if (error) p.reject(new Error(error));
    else p.resolve(parse(resultJson));
  };
  const changed = () => window.__kpPush?.();
  const done = <T>(value: T): Promise<T> => {
    changed();
    return Promise.resolve(value);
  };

  window.kyaraDesktop = {
    getState: () => Promise.resolve(read()),
    getCatalog: () => Promise.resolve(parse<CatalogPayload>(host.catalog()) || { updatedAt: 0, items: [] }),
    runAutoTrades: () => Promise.resolve({
      running: false, lastRunAt: null, lastMessage: unavailable.message, quotaUsed48h: 0, quotaLimit48h: 0,
      pendingSwaps: 0, pendingGifts: 0, deferredByQuota: 0, completedTotal: 0
    }),
    createAccount: (name: string) => done(parse<KyaraAccount>(host.create(name))),
    updateAccount: (id: string, patch: { name?: string; mode?: AccountMode }) => {
      // The site has its own screen on the phone: "show the site" opens it instead of changing the account.
      if (patch.mode === 'hybrid') {
        host.openSite(id, '');
        return Promise.resolve(null);
      }
      return done(parse<KyaraAccount | null>(host.update(id, JSON.stringify(patch))));
    },
    deleteAccount: (id: string) => {
      host.remove(id);
      return done(true);
    },
    selectAccount: (id: string) => {
      host.select(id);
      return done(undefined);
    },
    updateConfig: (patch) => {
      if (patch.theme) {
        host.setTheme(patch.theme);
        document.documentElement.dataset.theme = patch.theme;
      }
      changed();
      return Promise.resolve(read().config);
    },
    patchAccountSettings: (accountId: string, patch: Record<string, unknown>) => {
      host.patch(accountId, JSON.stringify(patch));
      return done(undefined);
    },
    sendAccountCommand: (accountId: string, command: Record<string, unknown>) =>
      new Promise((resolve, reject) => {
        const reqId = `kp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        pending.set(reqId, { resolve, reject });
        host.command(reqId, accountId, JSON.stringify(command));
      }),
    navigateAccount: (accountId: string, url: string) => {
      host.openSite(accountId, url);
      return Promise.resolve();
    },
    reloadAccount: (accountId: string) => {
      host.reload(accountId);
      return Promise.resolve();
    },
    pauseAllAccounts: () => {
      host.pauseAll();
      return done(undefined);
    },
    resumeAllAccounts: () => {
      host.resumeAll();
      return done(undefined);
    },
    setViewportBounds: () => Promise.resolve(),
    setCockpitDrawer: () => Promise.resolve(),
    checkUpdates: () => Promise.resolve(read().updater),
    installUpdateNow: () => Promise.resolve(false),
    openExternal: (url: string) => {
      host.openExternal(url);
      return Promise.resolve();
    },
    testDiscordWebhook: () => Promise.resolve(unavailable),
    connectTelegram: () => Promise.resolve(unavailable),
    disconnectTelegram: () => Promise.resolve(),
    setMiniMode: () => Promise.resolve(false),
    importExtensionConfig: () => Promise.resolve(unavailable),
    exportBackup: () => Promise.resolve(unavailable),
    importBackup: () => Promise.resolve(unavailable),
    getPriceHistory: () => Promise.resolve({ available: false, points: [], alert: null }),
    setPriceAlert: () => Promise.resolve(null),
    buildMobileTransferQr: () => Promise.reject(new Error(unavailable.message)),
    onStateChanged: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onUpdaterChanged: () => () => {}
  };
}

export const isAndroid = (): boolean => document.documentElement.dataset.platform === 'android';
