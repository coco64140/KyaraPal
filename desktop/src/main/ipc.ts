import fs from 'node:fs';
import { BrowserWindow, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import type { AccountStore } from './accounts';
import type { AccountViewsManager, ViewContextInfo } from './account-views';
import type { ChromeBridge } from './chrome-bridge';
import type { SharedMarketHub } from './shared-market-hub';
import type { DiscordDropNotifier } from './discord-webhook';
import type { TelegramRemote } from './telegram';
import type { AutoTraderService } from './auto-trader';
import type { DesktopUpdater } from './updater';
import { parseExtensionMigrationJson } from './migration';
import type { PriceHistory } from './price-history';
import { applyBackup, buildBackup, decryptBackup, encryptBackup } from './backup';
import { buildMobileTransferQr } from './mobile-transfer';
import {
  asOptionalString,
  asRecord,
  asRect,
  asStorageArea,
  asStorageKeys,
  asString,
  isKyaraTopDocument,
  isTrustedShellFrame,
  isTrustedViewFrame,
  type SenderFrameInfo
} from './ipc-guard';
import type {
  AccountMode,
  AccountSnapshot,
  CatalogPayload,
  CockpitDrawerBounds,
  DesktopConfig,
  DesktopStatePayload,
  ViewportBounds
} from '../shared/types';

const ACCOUNT_MODES: readonly AccountMode[] = ['silent', 'hybrid', 'manual'];
const PROJECT_URL_PREFIX = 'https://github.com/coco64140/KyaraPal';
/** Pages the Telegram tutorial opens: exact addresses only. */
const TUTORIAL_URLS = new Set(['https://telegram.org/apps', 'https://t.me/BotFather']);

export interface IpcDeps {
  store: AccountStore;
  views: AccountViewsManager;
  bridge: ChromeBridge;
  sharedHub: SharedMarketHub;
  discordNotifier: DiscordDropNotifier;
  telegram: TelegramRemote;
  autoTrader: AutoTraderService;
  updater: DesktopUpdater;
  extensionDir: string;
  rendererUrl: string;
  appVersion: string;
  getShellWebContents: () => WebContents | null;
  /** Content script source handed to sandboxed kyara preloads (they cannot read files themselves). */
  readContentScript: () => string;
  buildPayload: () => DesktopStatePayload;
  buildSnapshot: (accountId: string) => AccountSnapshot | null;
  readCachedCatalog: () => CatalogPayload;
  pushStateNow: () => void;
  syncLayout: () => void;
  patchSettings: (accountId: string, patch: Record<string, unknown>) => void;
  applyMiniMode: (enabled: boolean) => boolean;
  setViewportBounds: (bounds: ViewportBounds | null) => void;
  setCockpitDrawer: (drawer: CockpitDrawerBounds | null) => void;
  onAccountDeleted: (accountId: string) => void;
  onConfigUpdated: (cfg: DesktopConfig) => void;
  getPriceHistory: () => PriceHistory | null;
}

function frameInfo(e: IpcMainEvent | IpcMainInvokeEvent): SenderFrameInfo | null {
  const frame = e.senderFrame;
  if (!frame) return null;
  return { url: frame.url, isTopFrame: frame.parent === null, origin: frame.origin };
}

function asAccountMode(value: unknown): AccountMode | undefined {
  if (value === undefined || value === null) return undefined;
  if (ACCOUNT_MODES.includes(value as AccountMode)) return value as AccountMode;
  throw new TypeError('invalid account mode');
}

export function registerIpc(d: IpcDeps): void {
  const { store, views, bridge, sharedHub } = d;

  /** Identity comes from the sending WebContents, never from the renderer payload. */
  const viewContext = (e: IpcMainEvent | IpcMainInvokeEvent): ViewContextInfo | null => {
    const ctx = views.getContextByWebContentsId(e.sender.id);
    if (!ctx || !store.getAccount(ctx.accountId)) return null;
    return isTrustedViewFrame(ctx.role, frameInfo(e)) ? ctx : null;
  };

  const viewHandle = <T>(channel: string, fn: (ctx: ViewContextInfo, p: Record<string, unknown>) => T) => {
    ipcMain.handle(channel, (e, p) => {
      const ctx = viewContext(e);
      if (!ctx) throw new Error(`Forbidden IPC sender for ${channel}`);
      return fn(ctx, asRecord(p));
    });
  };

  const shellHandle = <T>(channel: string, fn: (p: unknown) => T) => {
    ipcMain.handle(channel, (e, p) => {
      const shellWc = d.getShellWebContents();
      if (!shellWc || e.sender !== shellWc || !isTrustedShellFrame(frameInfo(e), d.rendererUrl)) {
        throw new Error(`Forbidden IPC sender for ${channel}`);
      }
      return fn(p);
    });
  };

  /** Shell actions may target any account, but only one that exists. */
  const existingAccountId = (value: unknown): string => {
    const id = asString(value, 128);
    if (!store.getAccount(id)) throw new Error('Unknown account');
    return id;
  };

  // Preload & Chrome shim IPC
  ipcMain.on('km:preload:get-context', (e) => {
    const ctx = views.getContextByWebContentsId(e.sender.id);
    const frame = frameInfo(e);
    if (!ctx || !isTrustedViewFrame(ctx.role, frame)) {
      e.returnValue = null;
      return;
    }
    const wantsContentScript = ctx.role !== 'cockpit' && isKyaraTopDocument(frame!);
    e.returnValue = {
      ...ctx,
      version: d.appVersion,
      contentScript: wantsContentScript ? d.readContentScript() : ''
    };
  });
  viewHandle('km:chrome:storage-get', (ctx, p) =>
    bridge.handleStorageGet(ctx.accountId, asStorageArea(p.area), asStorageKeys(p.keys))
  );
  viewHandle('km:chrome:storage-set', (ctx, p) =>
    bridge.handleStorageSet(ctx.accountId, asStorageArea(p.area), asRecord(p.items))
  );
  viewHandle('km:chrome:storage-remove', (ctx, p) => {
    const keys = Array.isArray(p.keys) ? p.keys.map((k) => asString(k, 256)) : asString(p.keys, 256);
    return bridge.handleStorageRemove(ctx.accountId, asStorageArea(p.area), keys);
  });
  viewHandle('km:chrome:runtime-send-message', (ctx, p) => bridge.handleRuntimeMessage(ctx.accountId, ctx.role, p.message));
  ipcMain.on('km:chrome:runtime-reply', (e, p) => {
    if (!viewContext(e)) return;
    const r = asRecord(p);
    bridge.resolveReply(asString(r.reqId, 128), r.response, asOptionalString(r.error));
  });
  viewHandle('km:chrome:tabs-create', (ctx, p) => bridge.handleTabsCreate(ctx.accountId, asOptionalString(p.url)));
  viewHandle('km:hub:get-cache', (ctx, p) => sharedHub.get(ctx.accountId, asString(p.path)));
  viewHandle('km:hub:put-cache', (ctx, p) => sharedHub.put(ctx.accountId, asString(p.path), p.data));

  // Desktop shell IPC
  shellHandle('km:desktop:get-state', () => d.buildPayload());
  shellHandle('km:desktop:create-account', (raw) => {
    const p = asRecord(raw);
    const acc = store.createAccount(asString(p.name ?? '', 80), asAccountMode(p.mode));
    views.ensureAccountView(acc.id);
    d.pushStateNow();
    return acc;
  });
  shellHandle('km:desktop:update-account', (raw) => {
    const p = asRecord(raw);
    const id = existingAccountId(p.id);
    const patchIn = asRecord(p.patch);
    const patch: { name?: string; mode?: AccountMode } = {};
    if (patchIn.name !== undefined) patch.name = asString(patchIn.name, 80);
    const mode = asAccountMode(patchIn.mode);
    if (mode) patch.mode = mode;

    const prev = store.getAccount(id);
    const updated = store.updateAccount(id, patch);
    if (updated && prev && patch.mode && patch.mode !== prev.mode) {
      if (patch.mode === 'manual') {
        const curMaster = Boolean(store.storageGet(id, 'local', 'settings').settings?.masterEnabled);
        store.storageSet(id, 'session', { kmPrevMasterEnabled: curMaster });
        d.patchSettings(id, { masterEnabled: false });
      } else if (prev.mode === 'manual') {
        const prevMaster = store.storageGet(id, 'session', 'kmPrevMasterEnabled').kmPrevMasterEnabled;
        if (typeof prevMaster === 'boolean') d.patchSettings(id, { masterEnabled: prevMaster });
      }
    }
    d.pushStateNow();
    return updated;
  });
  shellHandle('km:desktop:delete-account', (raw) => {
    const targetId = asString(asRecord(raw).id, 128);
    const ok = store.deleteAccount(targetId);
    if (ok) {
      views.removeAccountViews(targetId);
      d.onAccountDeleted(targetId);
    }
    d.pushStateNow();
    return ok;
  });
  shellHandle('km:desktop:select-account', (raw) => {
    store.updateConfig({ selectedAccountId: existingAccountId(asRecord(raw).id) });
    d.pushStateNow();
  });
  const shellWindow = () => {
    const wc = d.getShellWebContents();
    return wc ? BrowserWindow.fromWebContents(wc) : null;
  };
  const backupFilters = [{ name: 'Sauvegarde KyaraPal', extensions: ['kyarapal'] }];
  shellHandle('km:desktop:backup-export', async (raw) => {
    const password = asString(asRecord(raw).password, 256);
    const content = encryptBackup(buildBackup(store), password);
    const win = shellWindow();
    const opts = { defaultPath: `KyaraPal-${new Date().toISOString().slice(0, 10)}.kyarapal`, filters: backupFilters };
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return { ok: false, message: 'Export annulé.' };
    await fs.promises.writeFile(res.filePath, content, 'utf8');
    return { ok: true, message: `Sauvegarde chiffrée enregistrée (${store.getAccounts().length} compte(s)).` };
  });
  shellHandle('km:desktop:backup-import', async (raw) => {
    const password = asString(asRecord(raw).password, 256);
    const win = shellWindow();
    const opts = { properties: ['openFile' as const], filters: backupFilters };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const file = res.filePaths[0];
    if (res.canceled || !file) return { ok: false, message: 'Import annulé.' };
    const stat = await fs.promises.stat(file);
    if (stat.size > 20 * 1024 * 1024) return { ok: false, message: 'Fichier trop volumineux.' };
    try {
      const { updated, created } = applyBackup(store, decryptBackup(await fs.promises.readFile(file, 'utf8'), password));
      for (const acc of store.getAccounts()) views.ensureAccountView(acc.id);
      d.onConfigUpdated(store.getConfig());
      d.pushStateNow();
      return { ok: true, message: `Sauvegarde restaurée : ${updated} compte(s) mis à jour, ${created} créé(s). Le pilote reste en pause.` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Import impossible.' };
    }
  });
  const asPositiveCharacterId = (value: unknown): number => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0 || id > 1e9) throw new TypeError('invalid character id');
    return id;
  };
  const asThreshold = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) throw new TypeError('invalid price threshold');
    return n;
  };
  shellHandle('km:desktop:price-history', (raw) => {
    const p = asRecord(raw);
    const characterId = asPositiveCharacterId(p.characterId);
    const days = Math.min(180, Math.max(1, Math.round(Number(p.days) || 30)));
    const history = d.getPriceHistory();
    return {
      available: Boolean(history),
      points: history ? history.series(characterId, Date.now() - days * 86_400_000) : [],
      alert: (store.getConfig().priceAlerts || []).find((a) => a.characterId === characterId) || null
    };
  });
  shellHandle('km:desktop:set-price-alert', (raw) => {
    const p = asRecord(raw);
    const characterId = asPositiveCharacterId(p.characterId);
    const below = asThreshold(p.below);
    const above = asThreshold(p.above);
    const others = (store.getConfig().priceAlerts || []).filter((a) => a.characterId !== characterId);
    const next = below === null && above === null
      ? others
      : [...others, { characterId, name: asString(p.name ?? '', 120) || `#${characterId}`, below, above }].slice(-200);
    store.updateConfig({ priceAlerts: next });
    d.pushStateNow();
    return next.find((a) => a.characterId === characterId) || null;
  });
  shellHandle('km:desktop:update-config', (raw) => {
    const cfg = store.updateConfig(asRecord(asRecord(raw).patch) as Partial<DesktopConfig>);
    d.onConfigUpdated(cfg);
    d.pushStateNow();
    return cfg;
  });
  shellHandle('km:desktop:patch-settings', (raw) => {
    const p = asRecord(raw);
    d.patchSettings(existingAccountId(p.accountId), asRecord(p.patch));
    d.pushStateNow();
  });
  shellHandle('km:desktop:account-command', (raw) => {
    const p = asRecord(raw);
    return bridge.handleRuntimeMessage(existingAccountId(p.accountId), 'shell', asRecord(p.command));
  });
  shellHandle('km:desktop:navigate-account', (raw) => {
    const p = asRecord(raw);
    views.navigateAccount(existingAccountId(p.accountId), asString(p.url));
  });
  shellHandle('km:desktop:reload-account', (raw) => views.reloadAccount(existingAccountId(asRecord(raw).accountId)));
  shellHandle('km:desktop:pause-all', () => {
    for (const a of store.getAccounts()) d.patchSettings(a.id, { masterEnabled: false });
    d.pushStateNow();
  });
  shellHandle('km:desktop:resume-all', () => {
    for (const a of store.getAccounts()) {
      if (a.mode !== 'manual') d.patchSettings(a.id, { masterEnabled: true });
    }
    d.pushStateNow();
  });
  shellHandle('km:desktop:set-viewport-bounds', (raw) => {
    d.setViewportBounds(raw === null || raw === undefined ? null : asRect(raw));
    d.syncLayout();
  });
  shellHandle('km:desktop:set-cockpit-drawer', (raw) => {
    if (raw === null || raw === undefined) {
      d.setCockpitDrawer(null);
    } else {
      const p = asRecord(raw);
      d.setCockpitDrawer({
        accountId: asString(p.accountId, 128),
        bounds: asRect(p.bounds)
      });
    }
    d.syncLayout();
  });
  shellHandle('km:desktop:get-catalog', () => d.readCachedCatalog());
  shellHandle('km:desktop:run-auto-trades', () => d.autoTrader.runCycle({ manual: true }));
  shellHandle('km:desktop:send-chakra', (raw) => {
    const p = asRecord(raw);
    return d.autoTrader.transferChakra(asString(p.fromId, 128), asString(p.toId, 128), Number(p.amount));
  });
  shellHandle('km:desktop:check-updates', () => d.updater.checkNow());
  shellHandle('km:desktop:install-update', (raw) => {
    const force = asRecord(raw).force;
    return d.updater.tryInstallWhenIdle({ force: typeof force === 'boolean' ? force : true });
  });
  shellHandle('km:desktop:open-external', (raw) => {
    const url = asString(raw);
    if (url === PROJECT_URL_PREFIX || url.startsWith(`${PROJECT_URL_PREFIX}/`) || TUTORIAL_URLS.has(url)) {
      void shell.openExternal(url);
    }
  });
  shellHandle('km:desktop:test-discord', (raw) =>
    d.discordNotifier.sendTestDrop(raw === undefined || raw === null ? undefined : asRecord(raw))
  );
  shellHandle('km:desktop:telegram-connect', (raw) => d.telegram.connect(asString(asRecord(raw).token, 256)));
  shellHandle('km:desktop:telegram-disconnect', () => d.telegram.disconnect());
  shellHandle('km:desktop:set-mini-mode', (raw) => d.applyMiniMode(asRecord(raw).enabled === true));
  shellHandle('km:desktop:build-mobile-transfer-qr', (raw) =>
    buildMobileTransferQr(store, { includeDiscord: asRecord(raw).includeDiscord !== false })
  );
  shellHandle('km:desktop:import-extension-config', (raw) => {
    const p = asRecord(raw);
    const targetId = String(asOptionalString(p.accountId, 128) || store.getConfig().selectedAccountId || '');
    const acc = store.getAccount(targetId);
    if (!acc) return { ok: false, message: 'Compte cible introuvable.' };
    const parsed = parseExtensionMigrationJson(asString(p.rawJson ?? '', 2_000_000));
    if (!parsed.ok) return { ok: false, message: 'error' in parsed ? parsed.error : 'JSON invalide.' };
    const snap = d.buildSnapshot(acc.id);
    const curSettings = store.storageGet(acc.id, 'local', 'settings').settings || {};
    const nextSettings = {
      ...curSettings,
      ...parsed.settings,
      masterEnabled: snap?.needsLogin ? false : Boolean(curSettings.masterEnabled)
    };
    const items: Record<string, unknown> = { settings: nextSettings };
    if (parsed.pinnedCards.length > 0) items.kmPinnedCards = parsed.pinnedCards;
    if (parsed.wishlist.length > 0) items.kmWishlist = parsed.wishlist;
    store.storageSet(acc.id, 'local', items);
    d.pushStateNow();
    return {
      ok: true,
      message: `Importé sur ${acc.name} (${parsed.pinnedCards.length} carte(s) protégée(s), ${parsed.wishlist.length} envie(s)).`
    };
  });
}
