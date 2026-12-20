import type { AccountMode, AutoTradeConfig, AutoTradeStatus, CatalogPayload, DesktopConfig, DesktopStatePayload, DiscordConfig, KyaraAccount, PhoneConfig, StoredData, TelegramStatus, UpdaterStatus, ViewportBounds } from '../shared/types';
import { buildAccountSnapshot, SNAPSHOT_KEYS, type ViewMeta } from '../shared/snapshot';
import { TRANSFER_BUSY, transferCard, transferChakra } from '../main/chakra-transfer';
import { TelegramRemote } from '../main/telegram';
import type { CardGoal, CardGoalResult } from '../../../src/lib/analytics/card-goal';
import type { CardPrices, SaleQuote } from '../../../src/types/messages';
import cardBackUrl from '../../resources/card-back.jpg';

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
  autoTradeEnabled(): boolean;
  setAutoTrade(enabled: boolean): void;
  resumeAll(): void;
  /** Loads a Kyara page in the account's site. */
  navigate(id: string, url: string): void;
  /** Where the site and its tools go, as [left, top, width, height] in pixels. 'null' hides them. */
  setSiteBounds(boundsJson: string): void;
  setToolsBounds(id: string, boundsJson: string): void;
  reload(id: string): void;
  openExternal(url: string): void;
  updateConfig(patchJson: string): void;
  /** Replies { ok, message }. */
  testDiscord(reqId: string, configJson: string): void;
  /** Replies with the AutoTradeStatus once the run is over. */
  runTrades(reqId: string): void;
  recordGift(fromId: string, toId: string, amount: number): void;
  checkUpdates(): void;
  installUpdate(): void;
  scanTransfer(): void;
  /** A transfer code from the PC, or the text exported by the extension. Returns { ok, message }. */
  importConfig(id: string, text: string): string;
  copyConfig(id: string): void;
  /** Android's own pages: 'battery' or 'app'. */
  openSystemSettings(page: string): void;
  /** The app's private files the shell may keep (only telegram.json). Empty text removes it. */
  loadText(name: string): string;
  saveText(name: string, text: string): void;
  /** Android Keystore; empty when it fails. */
  encrypt(text: string): string;
  decrypt(data: string): string;
  priceHistory(characterId: number, days: number): string;
  setPriceAlert(alertJson: string): string;
  /** Replies with the card as base64 JPEG, empty when there is no picture. */
  drawCard(reqId: string, characterId: number, step: number): void;
  /** POST to api.telegram.org, out of the reach of this page's CSP and CORS. Replies { status, body }. */
  telegramPost(reqId: string, url: string, contentType: string, bodyBase64: string): void;
}

interface HostState {
  appVersion: string;
  selectedAccountId: string | null;
  theme: 'dark' | 'light';
  accounts: Array<{ account: KyaraAccount; raw: StoredData; meta: ViewMeta; busy: boolean }>;
  discord: DiscordConfig;
  autoTrade: AutoTradeConfig;
  autoTradeStatus: AutoTradeStatus;
  updater: UpdaterStatus;
  phone: PhoneConfig;
}

declare global {
  interface Window {
    KyaraPalHost?: AndroidHost;
    /** Called by the app when stored data or a page changed. */
    __kpPush?: () => void;
    __kpReply?: (reqId: string, resultJson: string, error: string) => void;
    /** A price alert crossed: sent to Telegram too. */
    __kpAlert?: (text: string) => void;
    /** A page or a notification asks for an account's site. */
    __kpOpenSite?: (accountId: string) => void;
    /** The phone's back button. False when there is nothing left to close. */
    __kpBack?: () => boolean;
  }
}

const parse = <T>(json: string): T => JSON.parse(json || 'null') as T;
const unavailable = { ok: false, message: "Disponible seulement dans l'appli PC." };

/** The site is shown while the shell says so: a mode kept from another device must not open it by itself. */
const withSite = (account: KyaraAccount, openSiteId: string | null): KyaraAccount =>
  account.id === openSiteId ? { ...account, mode: 'hybrid' } : account.mode === 'hybrid' ? { ...account, mode: 'silent' } : account;

/** CSS pixels to the app's. */
const toPixels = (b: ViewportBounds | null): string =>
  JSON.stringify(b && [b.x, b.y, b.width, b.height].map((n) => Math.round(n * window.devicePixelRatio)));

/** Builds the state the shell expects from what the app stored for each account. */
export function toDesktopState(
  host: HostState,
  now = Date.now(),
  telegram: TelegramStatus = { state: 'off', botName: null, link: null, qrSvg: null, error: null },
  openSiteId: string | null = null
): DesktopStatePayload {
  const config: DesktopConfig = {
    preventSleep: false,
    minimizeToTray: false,
    autoInstallUpdates: false,
    selectedAccountId: host.selectedAccountId,
    theme: host.theme,
    discord: host.discord,
    autoTrade: host.autoTrade,
    phone: host.phone
  };
  return {
    appVersion: host.appVersion,
    accounts: host.accounts.map((a) => buildAccountSnapshot(withSite(a.account, openSiteId), a.raw || {}, a.meta, { busy: a.busy, pilotIssue: null }, now)),
    config,
    updater: host.updater,
    autoTradeStatus: host.autoTradeStatus,
    sharedHub: { hits: 0, misses: 0, entries: 0, sisterListingsTracked: 0, selfUndercutPrevented: 0 },
    telegram
  };
}

/** On Android, stands in for the Electron preload so the same screens run on the phone. */
export function installAndroidHost(host: AndroidHost): void {
  document.documentElement.dataset.platform = 'android';
  const keys = JSON.stringify(SNAPSHOT_KEYS);
  let telegram: TelegramRemote | null = null;
  let openSiteId: string | null = null;
  const read = (): DesktopStatePayload => toDesktopState(parse<HostState>(host.state(keys)), Date.now(), telegram?.getStatus(), openSiteId);
  document.documentElement.dataset.theme = read().config.theme === 'light' ? 'light' : 'dark';
  const listeners = new Set<(payload: DesktopStatePayload) => void>();
  const updaterListeners = new Set<(status: UpdaterStatus) => void>();
  let lastUpdater = '';
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let timer = 0;
  // Several changes arrive together while a cycle runs: one read for all of them.
  window.__kpPush = () => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      const state = read();
      listeners.forEach((cb) => cb(state));
      const updater = JSON.stringify(state.updater);
      if (updater !== lastUpdater) updaterListeners.forEach((cb) => cb(state.updater));
      lastUpdater = updater;
      void telegram?.sync();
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
  /** Null closes the site. */
  const showSite = (id: string | null) => {
    openSiteId = id;
    changed();
  };
  window.__kpOpenSite = showSite;
  window.__kpBack = () => {
    if (document.querySelector('.modal-backdrop, .menu')) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else if (openSiteId) showSite(null);
    else return false;
    return true;
  };
  const ask = <T>(send: (reqId: string) => void): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const reqId = `kp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
      send(reqId);
    });
  const sendCommand = (accountId: string, command: Record<string, unknown>) =>
    ask<{ ok?: boolean; error?: string; tradeId?: unknown; goal?: CardGoal; result?: CardGoalResult; bargains?: never[]; scannedListings?: number; quote?: SaleQuote; prices?: Record<number, CardPrices> } | null>((reqId) => host.command(reqId, accountId, JSON.stringify(command)));
  const priceHistory = (characterId: number, days = 30) =>
    parse<{ available: boolean; points: Array<{ at: number; median7d: number | null; lowestFixed: number | null; sales7d: number | null }>; alert: null }>(host.priceHistory(characterId, days));
  const catalogItems = () => parse<CatalogPayload>(host.catalog())?.items || [];
  const quotaLeft = () => {
    const status = read().autoTradeStatus;
    return Math.max(0, (status?.quotaLimit48h ?? 0) - (status?.quotaUsed48h ?? 0));
  };
  let isSending = false;
  const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

  telegram = new TelegramRemote({
    readSaved: () => parse(host.loadText('telegram.json')),
    writeSaved: (data) => host.saveText('telegram.json', JSON.stringify(data)),
    removeSaved: () => host.saveText('telegram.json', ''),
    encrypt: (text) => {
      const out = host.encrypt(text);
      if (!out) throw new Error('Ce téléphone ne peut pas chiffrer la clé du bot.');
      return out;
    },
    decrypt: (data) => {
      const out = host.decrypt(data);
      if (!out) throw new Error('Clé du bot illisible.');
      return out;
    },
    fetchImpl: async (url, init) => {
      // Lets the browser encode the body (JSON or a form with its boundary), then hands the bytes over.
      const req = new Request(url, init);
      const body = new Uint8Array(await req.arrayBuffer());
      let binary = '';
      for (let i = 0; i < body.length; i += 0x8000) binary += String.fromCharCode(...body.subarray(i, i + 0x8000));
      const call = ask<{ status: number; body: string }>((reqId) => host.telegramPost(reqId, url, req.headers.get('content-type') || 'application/json', btoa(binary)));
      const aborted = new Promise<never>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
      const res = await Promise.race([call, aborted]);
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json' } });
    },
    getAccounts: () => read().accounts,
    getCatalog: catalogItems,
    getPrice: (characterId) => {
      const last = priceHistory(characterId).points.at(-1);
      return last ? { median: last.median7d, lowest: last.lowestFixed } : null;
    },
    drawCard: async (characterId, step) => {
      if (step === 0) return new Uint8Array(await (await fetch(cardBackUrl)).arrayBuffer());
      const base64 = await ask<string>((reqId) => host.drawCard(reqId, characterId, step));
      return base64 ? bytesOf(base64) : null;
    },
    // shortcut: no booster film on the phone (desktop records it with a hidden window), the card is turned instead.
    filmOpening: async () => null,
    sendCommand: async (accountId, command) => {
      const res = await sendCommand(accountId, command as unknown as Record<string, unknown>).catch((err: Error) => ({ ok: false, error: err.message }));
      return res?.ok ? null : res?.error || "l'action n'a pas abouti.";
    },
    cardPrices: async (accountId, characterIds) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:card-prices', characterIds }).catch(() => null);
      return res?.ok ? res.prices || {} : {};
    },
    quoteSale: async (accountId, characterId) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:quote-sale', characterId });
      if (!res?.ok || !res.quote) throw new Error(res?.error || "Le prix n'a pas pu être calculé.");
      return res.quote;
    },
    findBargains: async (accountId) => {
      const res = await sendCommand(accountId, { type: 'km:cmd:find-bargains' });
      if (!res?.ok) throw new Error(res?.error || "La recherche n'a pas abouti.");
      return { rows: res.bargains || [], scanned: res.scannedListings || 0 };
    },
    patchSettings: (accountId, patch) => host.patch(accountId, JSON.stringify(patch)),
    pauseAll: () => host.pauseAll(),
    resumeAll: () => host.resumeAll(),
    cardGoal: {
      read: async (accountId, characterId, budget) => {
        const res = await sendCommand(accountId, { type: 'km:cmd:card-goal', characterId, budget });
        if (!res?.ok || !res.goal) throw new Error(res?.error || "Kyara n'a pas répondu.");
        return res.goal;
      },
      run: async (accountId, characterId, budget, route, packId) => {
        const res = await sendCommand(accountId, { type: 'km:cmd:card-goal-run', characterId, budget, route, packId });
        if (!res?.ok || !res.result) throw new Error(res?.error || "l'action n'a pas abouti.");
        return res.result;
      }
    },
    chakraTransfer: {
      quotaLeft,
      cardFor: (toAccountId) => transferCard(read().accounts, catalogItems(), toAccountId),
      send: async (fromId, toId, amount) => {
        if (isSending || read().autoTradeStatus?.running) return { ok: false, error: TRANSFER_BUSY };
        isSending = true;
        try {
          return await transferChakra({
            getSnapshots: () => read().accounts,
            getCatalog: catalogItems,
            quotaLeft,
            sendCommand: (accountId, command) => sendCommand(accountId, command).catch((err: Error) => ({ ok: false, error: err.message })),
            onSent: () => host.recordGift(fromId, toId, amount)
          }, fromId, toId, amount);
        } finally {
          isSending = false;
        }
      }
    },
    isAutoTradeOn: () => host.autoTradeEnabled(),
    setAutoTrade: (isOn) => host.setAutoTrade(isOn),
    onStatus: changed
  });
  window.__kpAlert = (text) => void telegram?.alert(text);
  void telegram.start();

  window.kyaraDesktop = {
    getState: () => Promise.resolve(read()),
    getCatalog: () => Promise.resolve(parse<CatalogPayload>(host.catalog()) || { updatedAt: 0, items: [] }),
    runAutoTrades: () => ask<AutoTradeStatus>((reqId) => host.runTrades(reqId)),
    createAccount: (name: string, mode?: AccountMode) => {
      const account = parse<KyaraAccount>(host.create(name));
      if (mode === 'hybrid') openSiteId = account.id;
      return done(account);
    },
    updateAccount: (id: string, patch: { name?: string; mode?: AccountMode }) => {
      if (patch.mode === 'hybrid') openSiteId = id;
      else if (patch.mode && openSiteId === id) openSiteId = null;
      // The app itself only knows whether the pilot may run.
      const stored = patch.mode === 'hybrid' ? { ...patch, mode: 'silent' } : patch;
      return done(parse<KyaraAccount | null>(host.update(id, JSON.stringify(stored))));
    },
    deleteAccount: (id: string) => {
      if (openSiteId === id) openSiteId = null;
      host.remove(id);
      return done(true);
    },
    selectAccount: (id: string) => {
      host.select(id);
      return done(undefined);
    },
    updateConfig: (patch) => {
      host.updateConfig(JSON.stringify(patch));
      if (patch.theme) document.documentElement.dataset.theme = patch.theme;
      changed();
      return Promise.resolve(read().config);
    },
    patchAccountSettings: (accountId: string, patch: Record<string, unknown>) => {
      host.patch(accountId, JSON.stringify(patch));
      return done(undefined);
    },
    sendAccountCommand: (accountId: string, command: Record<string, unknown>) => sendCommand(accountId, command),
    navigateAccount: (accountId: string, url: string) => {
      host.navigate(accountId, url);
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
    setViewportBounds: (bounds) => {
      host.setSiteBounds(toPixels(bounds));
      return Promise.resolve();
    },
    setCockpitDrawer: (drawer) => {
      host.setToolsBounds(drawer?.accountId ?? '', toPixels(drawer?.bounds ?? null));
      return Promise.resolve();
    },
    checkUpdates: () => {
      host.checkUpdates();
      return done(read().updater);
    },
    installUpdateNow: () => {
      host.installUpdate();
      return done(true);
    },
    openExternal: (url: string) => {
      host.openExternal(url);
      return Promise.resolve();
    },
    testDiscordWebhook: (config) => ask((reqId) => host.testDiscord(reqId, JSON.stringify(config ?? {}))),
    connectTelegram: (token: string) => telegram.connect(token).finally(changed),
    disconnectTelegram: () => {
      telegram.disconnect();
      return done(undefined);
    },
    setMiniMode: () => Promise.resolve(false),
    importExtensionConfig: (accountId, text) => done(parse<{ ok: boolean; message: string }>(host.importConfig(accountId, text))),
    exportBackup: () => Promise.resolve(unavailable),
    importBackup: () => Promise.resolve(unavailable),
    getPriceHistory: (characterId: number, days?: number) => Promise.resolve(priceHistory(characterId, days)),
    setPriceAlert: (alert) => Promise.resolve(parse(host.setPriceAlert(JSON.stringify(alert)))),
    buildMobileTransferQr: () => Promise.reject(new Error(unavailable.message)),
    onStateChanged: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onUpdaterChanged: (cb) => {
      updaterListeners.add(cb);
      return () => updaterListeners.delete(cb);
    }
  };
}

export const isAndroid = (): boolean => document.documentElement.dataset.platform === 'android';
