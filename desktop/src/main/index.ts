import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, net, protocol, safeStorage, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import { AccountStore, atomicWriteJson, safeReadJson } from './accounts';
import { AccountViewsManager } from './account-views';
import { ChromeBridge } from './chrome-bridge';
import { PowerAndTrayManager } from './power-and-tray';
import { SharedMarketHub } from './shared-market-hub';
import { drawCard } from './card-reveal';
import { filmOpening } from './opening-film';
import { DiscordDropNotifier, resolveCardImageUrl } from './discord-webhook';
import { AutoTraderService } from './auto-trader';
import { TelegramRemote } from './telegram';
import { DesktopUpdater } from './updater';
import { registerIpc } from './ipc';
import { PriceHistory } from './price-history';
import { isKyaraHttpsUrl } from './ipc-guard';
import { importLegacyUserData, LEGACY_DIR_NAME } from './legacy-import';
import { e2eDir, setupE2eMode } from './e2e-mode';
import { buildAccountSnapshot, SNAPSHOT_KEYS } from '../shared/snapshot';
import type { CommandResponse } from '../../../src/types/messages';
import type { CardGoal, CardGoalResult } from '../../../src/lib/analytics/card-goal';
import type { AccountSnapshot, AutoTradeConfig, CatalogCard, CatalogPayload, CockpitDrawerBounds, DesktopStatePayload, ViewportBounds } from '../shared/types';

setupE2eMode();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'km-ext',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, allowServiceWorkers: false }
  }
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function resolvePaths() {
  const desktopRoot = path.resolve(import.meta.dirname, '..', '..');
  const extensionDir = app.isPackaged
    ? path.join(process.resourcesPath, 'extension')
    : path.join(desktopRoot, 'resources', 'extension');
  const preloadDir = path.join(desktopRoot, 'dist', 'preload');
  const rendererHtml = path.join(desktopRoot, 'dist', 'renderer', 'index.html');
  return { desktopRoot, extensionDir, preloadDir, rendererHtml };
}

function registerExtensionProtocol(extensionDir: string): void {
  protocol.handle('km-ext', async (req) => {
    const parsed = new URL(req.url);
    const rel = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    const target = path.resolve(extensionDir, rel);
    if (!target.startsWith(extensionDir) || !fs.existsSync(target)) {
      return new Response('Not found', { status: 404 });
    }
    const resp = await net.fetch(pathToFileURL(target).href);
    const ext = path.extname(target).toLowerCase();
    const headers = new Headers(resp.headers);
    if (MIME_TYPES[ext]) headers.set('content-type', MIME_TYPES[ext]);
    return new Response(resp.body, { status: resp.status, headers });
  });
}

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
let currentBounds: ViewportBounds | null = null;
let currentCockpitDrawer: CockpitDrawerBounds | null = null;
let miniMode = false;
let savedNormalBounds: Electron.Rectangle | null = null;

async function boot(): Promise<void> {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  const { desktopRoot, extensionDir, preloadDir, rendererHtml } = resolvePaths();
  registerExtensionProtocol(extensionDir);

  // Never pull the real Kyara Manager profile into an E2E test profile.
  if (!e2eDir) try {
    const imported = importLegacyUserData(app.getPath('userData'), path.join(app.getPath('appData'), LEGACY_DIR_NAME));
    if (imported !== 'already-initialized') console.info('[KyaraPal] Import Kyara Manager :', imported);
  } catch (err) {
    console.warn('[KyaraPal] Import Kyara Manager impossible :', err);
  }

  const store = new AccountStore(app.getPath('userData'), { asyncLocalPersist: true, changeBatchMs: 50 });
  const bridge = new ChromeBridge(store);
  const sharedHub = new SharedMarketHub(store);
  const discordNotifier = new DiscordDropNotifier(store);
  const powerTray = new PowerAndTrayManager();

  let priceHistory: PriceHistory | null = null;
  try {
    priceHistory = new PriceHistory(path.join(app.getPath('userData'), 'price-history.sqlite'));
  } catch (err) {
    console.warn('[KyaraPal] Historique des prix indisponible :', err);
  }

  const lastPity = new Map<string, number>();
  store.onStorageChanged((accountId, area, changes) => {
    const seen = area === 'local' ? changes.kmDashboard?.newValue?.me : null;
    // A payload without pity reads 0: skipping it keeps one alert per real pass at 249.
    const pity = seen && seen.pityKnown !== false ? Number(seen.pity) : NaN;
    if (Number.isFinite(pity)) {
      const before = lastPity.get(accountId);
      lastPity.set(accountId, pity);
      // 249 means the next opening is the guaranteed Mythic: the pilot stops opening, so say it once.
      if (pity >= 249 && (before === undefined || before < 249)) {
        const name = store.getAccount(accountId)?.name || accountId;
        const text = `Pity atteinte sur ${name} : le prochain booster donne une Mythique garantie. J'arrête d'ouvrir, ouvre-le toi-même.`;
        powerTray.showNotification('Pity atteinte', text);
        void telegram.alert(text);
        void discordNotifier.sendText(text);
      }
    }
    if (area === 'local' && Array.isArray(changes.kmBestPulls?.newValue)) {
      void discordNotifier.handleBestPullsChange(accountId, changes.kmBestPulls.newValue);
    }
    const priceEntries = area === 'local' ? changes.kmPriceCache?.newValue?.entries : null;
    if (priceHistory && priceEntries && typeof priceEntries === 'object') {
      try {
        priceHistory.record(priceEntries);
        for (const hit of priceHistory.checkAlerts(store.getConfig().priceAlerts || [], priceEntries)) {
          const title = `Alerte prix : ${hit.alert.name}`;
          const detail = hit.kind === 'below'
            ? `${hit.price} ◆, sous ton seuil de ${hit.alert.below} ◆.`
            : `${hit.price} ◆, au-dessus de ton seuil de ${hit.alert.above} ◆.`;
          powerTray.showNotification(title, detail);
          void telegram.alert(`${title}\n${detail}`);
        }
      } catch {}
    }
  });

  let stateTimer: NodeJS.Timeout | null = null;
  let schedulePushState = () => {};
  const views = new AccountViewsManager(
    extensionDir,
    path.join(preloadDir, 'kyara-preload.cjs'),
    path.join(preloadDir, 'cockpit-preload.cjs'),
    (url) => void shell.openExternal(url),
    () => schedulePushState(),
    () => store.getConfig().lightBackgroundViews !== false,
    () => (store.getConfig().theme === 'light' ? 'light' : 'dark')
  );

  const buildSnapshot = (accountId: string): AccountSnapshot | null => {
    const acc = store.getAccount(accountId);
    if (!acc) return null;
    return buildAccountSnapshot(acc, store.storageGet(accountId, 'local', [...SNAPSHOT_KEYS]), views.getViewMeta(accountId), {
      busy: bridge.isGamesRunActive(accountId),
      pilotIssue: bridge.getPilotIssue(accountId)
    });
  };

  const readCachedCatalog = (): CatalogPayload => {
    let best: { at: number; list: CatalogCard[] } | null = null;
    for (const acc of store.getAccounts()) {
      const cached = store.storageGet(acc.id, 'local', 'kmCatalogCache').kmCatalogCache;
      if (cached && Array.isArray(cached.list) && cached.list.length > 0) {
        const at = Number(cached.at || 0);
        if (!best || at > best.at) {
          best = { at, list: cached.list };
        }
      }
    }
    return best ? { updatedAt: best.at, items: best.list } : { updatedAt: 0, items: [] };
  };

  const autoTrader = new AutoTraderService({
    baseDir: app.getPath('userData'),
    getConfig: () => store.getConfig().autoTrade!,
    getSnapshots: () => store.getAccounts().map((a) => buildSnapshot(a.id)).filter((s): s is AccountSnapshot => Boolean(s)),
    getCatalog: () => readCachedCatalog().items,
    sendCommand: (accountId, command) => bridge.handleRuntimeMessage(accountId, 'shell', command),
    setSisterShieldIds: (accountId, ids) => {
      const prev = store.storageGet(accountId, 'local', 'kmSisterNeededIds').kmSisterNeededIds;
      if (JSON.stringify(Array.isArray(prev) ? prev : []) !== JSON.stringify(ids)) {
        store.storageSet(accountId, 'local', { kmSisterNeededIds: ids });
      }
    },
    onStateChanged: () => schedulePushState()
  });

  const updater = new DesktopUpdater({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    areAccountsBusy: () => bridge.areAccountsBusy(),
    shouldAutoInstall: () => store.getConfig().autoInstallUpdates,
    onBeforeInstallQuit: () => {
      isQuitting = true;
      mainWindow?.removeAllListeners('close');
      store.flushPendingWrites();
      updater.dispose();
      autoTrader.dispose();
      telegram.dispose();
      bridge.dispose();
      powerTray.dispose();
      views.disposeAll();
    },
    quitApp: () => app.exit(0),
    onStatus: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('km:desktop:updater', status);
      }
    }
  });

  const buildPayload = (): DesktopStatePayload => ({
    appVersion: app.getVersion(),
    accounts: store.getAccounts().map((a) => buildSnapshot(a.id)).filter((s): s is AccountSnapshot => Boolean(s)),
    config: store.getConfig(),
    updater: updater.getStatus(),
    sharedHub: sharedHub.getStats(),
    autoTradeStatus: autoTrader.getStatus(),
    telegram: telegram.getStatus(),
    miniMode
  });

  const syncLayout = () => {
    const cfg = store.getConfig();
    const sel = cfg.selectedAccountId ? store.getAccount(cfg.selectedAccountId) : store.getAccounts()[0];
    views.layoutViewport(sel?.id || null, miniMode ? 'silent' : sel?.mode || 'silent', currentBounds, miniMode ? null : currentCockpitDrawer);
  };

  let applyMiniMode = (_enabled: boolean) => false;

  const pushStateNow = () => {
    const payload = buildPayload();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('km:desktop:state', payload);
    }
    powerTray.updateTraySummary(payload.accounts, {
      miniMode,
      onToggleMiniMode: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
        applyMiniMode(!miniMode);
      }
    });
    syncLayout();
    void telegram.sync();
  };

  schedulePushState = () => {
    if (stateTimer) return;
    stateTimer = setTimeout(() => {
      stateTimer = null;
      pushStateNow();
    }, 120);
  };

  bridge.attachHooks({
    getTargetWebContents: (accId, role) => views.getTargetWebContents(accId, role),
    ensureGamesWebContents: (accId) => views.ensureGamesWebContents(accId),
    closeGamesView: (accId) => views.closeGamesView(accId),
    getAllAccountWebContents: (accId) => views.getAllAccountWebContents(accId),
    openKyaraUrlForAccount: (accId, url) => {
      const acc = store.getAccount(accId);
      if (acc && acc.mode === 'silent') store.updateAccount(accId, { mode: 'hybrid' });
      store.updateConfig({ selectedAccountId: accId });
      if (url) views.navigateAccount(accId, url);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
      pushStateNow();
    },
    openExternalUrl: (url) => { if (/^https?:/i.test(url)) void shell.openExternal(url); },
    notify: (title, msg) => powerTray.showNotification(title, msg),
    recoverView: (accId) => {
      if (!views.getViewMeta(accId).lastError) return false;
      views.reloadAccount(accId);
      return true;
    },
    onStateDirty: () => schedulePushState()
  });

  const patchSettings = (accId: string, patch: Record<string, unknown>) => {
    const cur = store.storageGet(accId, 'local', 'settings').settings || {};
    store.storageSet(accId, 'local', { settings: { ...cur, ...patch } });
  };

  const pauseAll = () => {
    for (const a of store.getAccounts()) patchSettings(a.id, { masterEnabled: false });
    pushStateNow();
  };
  const resumeAll = () => {
    for (const a of store.getAccounts()) if (a.mode !== 'manual') patchSettings(a.id, { masterEnabled: true });
    pushStateNow();
  };

  const cardImageUrls = new Map<number, string>();
  const telegramFile = path.join(app.getPath('userData'), 'telegram.json');
  const telegram = new TelegramRemote({
    readSaved: () => safeReadJson(telegramFile, {}),
    writeSaved: (data) => atomicWriteJson(telegramFile, data),
    removeSaved: () => fs.rmSync(telegramFile, { force: true }),
    readClip: async (file) => new Uint8Array(await fs.promises.readFile(file)),
    dropClipFolder: (file) => fs.rmSync(path.dirname(file), { recursive: true, force: true }),
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Ce PC ne peut pas chiffrer la clé du bot.');
      return safeStorage.encryptString(text).toString('base64');
    },
    decrypt: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
    fetchImpl: (url, init) => net.fetch(url, init),
    getAccounts: () => store.getAccounts().map((a) => buildSnapshot(a.id)).filter((s): s is AccountSnapshot => Boolean(s)),
    getCatalog: () => readCachedCatalog().items,
    getPrice: (characterId) => {
      const last = priceHistory?.series(characterId, Date.now() - 30 * 86_400_000).at(-1);
      return last ? { median: last.median7d, lowest: last.lowestFixed } : null;
    },
    drawCard: (characterId, step) => drawCard(characterId, step, () => resolveCardImageUrl(characterId, null, store, fetch, cardImageUrls)),
    filmOpening: async (accountId, characterId, revealId) => {
      const { kmMythicOpenings } = store.storageGet(accountId, 'local', ['kmMythicOpenings']);
      const opening = kmMythicOpenings?.find((o) => o.result.cards?.some((c) => Number(c.id ?? c.characterId) === characterId));
      return opening ? filmOpening(`persist:kyara-acc-${accountId}`, opening, path.join(app.getPath('userData'), 'openings', revealId)) : null;
    },
    sendCommand: async (accountId, command) => {
      const res = (await bridge.handleRuntimeMessage(accountId, 'shell', command)) as CommandResponse | null;
      return res?.ok ? null : res?.error || "l'action n'a pas abouti.";
    },
    cardPrices: async (accountId, characterIds) => {
      const res = (await bridge.handleRuntimeMessage(accountId, 'shell', { type: 'km:cmd:card-prices', characterIds })) as CommandResponse | null;
      return res?.ok ? res.prices || {} : {};
    },
    quoteSale: async (accountId, characterId) => {
      const res = (await bridge.handleRuntimeMessage(accountId, 'shell', { type: 'km:cmd:quote-sale', characterId })) as CommandResponse | null;
      if (!res?.ok || !res.quote) throw new Error(res?.error || "Le prix n'a pas pu être calculé.");
      return res.quote;
    },
    cardGoal: {
      read: async (accountId, characterId, budget) => {
        const res = (await bridge.handleRuntimeMessage(accountId, 'shell', { type: 'km:cmd:card-goal', characterId, budget })) as (CommandResponse & { goal?: CardGoal }) | null;
        if (!res?.ok || !res.goal) throw new Error(res?.error || "Kyara n'a pas répondu.");
        return res.goal;
      },
      run: async (accountId, characterId, budget, route, packId) => {
        const res = (await bridge.handleRuntimeMessage(accountId, 'shell', { type: 'km:cmd:card-goal-run', characterId, budget, route, packId })) as (Omit<CommandResponse, 'result'> & { result?: CardGoalResult }) | null;
        if (!res?.ok || !res.result) throw new Error(res?.error || "l'action n'a pas abouti.");
        return res.result;
      }
    },
    findBargains: async (accountId) => {
      const res = (await bridge.handleRuntimeMessage(accountId, 'shell', { type: 'km:cmd:find-bargains' })) as CommandResponse | null;
      if (!res?.ok) throw new Error(res?.error || "La recherche n'a pas abouti.");
      return { rows: res.bargains || [], scanned: res.scannedListings || 0 };
    },
    patchSettings,
    pauseAll,
    resumeAll,
    chakraTransfer: {
      quotaLeft: () => autoTrader.chakraQuotaLeft(),
      cardFor: (toAccountId) => autoTrader.transferCard(toAccountId),
      send: (from, to, amount) => autoTrader.transferChakra(from, to, amount)
    },
    isAutoTradeOn: () => Boolean(store.getConfig().autoTrade?.enabled),
    setAutoTrade: (isOn) => {
      store.updateConfig({ autoTrade: { ...store.getConfig().autoTrade, enabled: isOn } as AutoTradeConfig });
      pushStateNow();
    },
    onStatus: () => schedulePushState()
  });

  let contentScriptCache: string | null = null;
  registerIpc({
    store,
    views,
    bridge,
    sharedHub,
    discordNotifier,
    telegram,
    autoTrader,
    updater,
    extensionDir,
    rendererUrl: pathToFileURL(rendererHtml).href,
    appVersion: app.getVersion(),
    getShellWebContents: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null),
    readContentScript: () => {
      if (contentScriptCache === null) {
        const p = path.join(extensionDir, 'content', 'content.js');
        contentScriptCache = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
      }
      return contentScriptCache;
    },
    buildPayload,
    buildSnapshot,
    readCachedCatalog,
    pushStateNow,
    syncLayout,
    patchSettings,
    applyMiniMode: (enabled) => applyMiniMode(enabled),
    setViewportBounds: (bounds) => { currentBounds = bounds; },
    setCockpitDrawer: (drawer) => { currentCockpitDrawer = drawer; },
    getPriceHistory: () => priceHistory,
    onAccountDeleted: (accountId) => {
      if (currentCockpitDrawer?.accountId === accountId) currentCockpitDrawer = null;
    },
    onConfigUpdated: (cfg) => {
      powerTray.setPreventSleep(cfg.preventSleep);
      powerTray.setLaunchAtLogin(Boolean(cfg.launchAtLogin));
      views.refreshLightMode();
    }
  });

  const iconFile = fs.existsSync(path.join(desktopRoot, 'resources', 'icon.png'))
    ? path.join(desktopRoot, 'resources', 'icon.png')
    : path.join(extensionDir, 'icons', 'icon-128.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1020,
    minHeight: 680,
    title: 'KyaraPal',
    backgroundColor: store.getConfig().theme === 'light' ? '#fcfafa' : '#191516',
    autoHideMenuBar: true,
    icon: iconFile,
    webPreferences: {
      preload: path.join(preloadDir, 'shell-preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: true
    }
  });

  // The shell only ever shows our bundled renderer: block navigation and new windows.
  const rendererUrl = pathToFileURL(rendererHtml).href;
  mainWindow.webContents.on('will-navigate', (ev, url) => {
    if (url.split('#')[0] !== rendererUrl) ev.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isKyaraHttpsUrl(url) || url.startsWith('https://github.com/coco64140/KyaraPal')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('hide', () => views.setWindowVisible(false));
  mainWindow.on('minimize', () => views.setWindowVisible(false));
  mainWindow.on('show', () => views.setWindowVisible(true));
  mainWindow.on('restore', () => views.setWindowVisible(true));

  applyMiniMode = (enabled: boolean) => {
    miniMode = Boolean(enabled);
    if (!mainWindow || mainWindow.isDestroyed()) return miniMode;
    if (miniMode) {
      savedNormalBounds = mainWindow.getBounds();
      currentCockpitDrawer = null;
      for (const a of store.getAccounts()) {
        if (a.mode !== 'silent') store.updateAccount(a.id, { mode: 'silent' });
      }
      mainWindow.setMinimumSize(320, 420);
      mainWindow.setSize(368, 560);
      mainWindow.setAlwaysOnTop(true, 'floating');
    } else {
      mainWindow.setAlwaysOnTop(false);
      mainWindow.setMinimumSize(1020, 680);
      if (savedNormalBounds) {
        mainWindow.setBounds(savedNormalBounds);
        savedNormalBounds = null;
      } else {
        mainWindow.setSize(1440, 920);
      }
    }
    pushStateNow();
    return miniMode;
  };

  views.attachWindow(mainWindow);
  for (const acc of store.getAccounts()) {
    views.ensureAccountView(acc.id);
  }
  powerTray.setPreventSleep(store.getConfig().preventSleep);
  powerTray.setLaunchAtLogin(Boolean(store.getConfig().launchAtLogin));
  powerTray.setupTray({
    iconPath: iconFile,
    getWindow: () => mainWindow,
    onPauseAll: pauseAll,
    onResumeAll: resumeAll,
    onQuit: () => { isQuitting = true; app.quit(); }
  });

  if (store.recoveredFiles.length) {
    powerTray.showNotification('Données récupérées', 'Un fichier était abîmé : KyaraPal a repris sa dernière copie. Vérifie tes comptes et tes réglages.');
  }
  store.backupFiles();
  setInterval(() => store.backupFiles(), 12 * 3_600_000).unref();

  mainWindow.on('close', (ev) => {
    if (!isQuitting && store.getConfig().minimizeToTray) {
      ev.preventDefault();
      mainWindow?.hide();
    }
  });

  await mainWindow.loadFile(rendererHtml, { hash: store.getConfig().theme });
  bridge.startScheduler();
  autoTrader.start();
  void telegram.start();
  updater.start();
  pushStateNow();

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.on('before-quit', () => {
    isQuitting = true;
    store.flushPendingWrites();
    updater.dispose();
    autoTrader.dispose();
    telegram.dispose();
    bridge.dispose();
    powerTray.dispose();
    views.disposeAll();
    priceHistory?.close();
  });
}

void app.whenReady().then(boot);
app.on('window-all-closed', () => {
  if (isQuitting || process.platform !== 'darwin') app.quit();
});
