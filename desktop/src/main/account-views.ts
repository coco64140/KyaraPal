import fs from 'node:fs';
import path from 'node:path';
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron';
import type { AccountMode, CockpitDrawerBounds, ViewportBounds } from '../shared/types';
import { isExtensionBundleUrl, isKyaraHttpsUrl } from './ipc-guard';

export const BG_FREEZE_CSS = `
*, *::before, *::after {
  animation: none !important;
  animation-play-state: paused !important;
  transition: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
`;

export function buildMainWorldFreezeScript(frozen: boolean, throttleRaf = true): string {
  const flag = Boolean(frozen);
  const rafEnabled = Boolean(throttleRaf);
  const cssLiteral = JSON.stringify(BG_FREEZE_CSS);
  return `(() => {
  try {
    const frozen = ${flag};
    window.__kmBgFrozen = frozen;
    const styleId = 'km-desktop-bg-freeze';
    const root = document.head || document.documentElement;
    let st = document.getElementById(styleId);
    if (frozen) {
      if (!st && root) {
        st = document.createElement('style');
        st.id = styleId;
        st.textContent = ${cssLiteral};
        root.appendChild(st);
      }
      document.querySelectorAll('video').forEach((v) => { try { if (!v.paused) v.pause(); } catch {} });
    } else if (st && st.parentNode) {
      st.parentNode.removeChild(st);
    }
    if (${rafEnabled} && !window.__kmRafPatched && typeof window.requestAnimationFrame === 'function') {
      window.__kmRafPatched = true;
      const origRaf = window.requestAnimationFrame.bind(window);
      const origCancel = typeof window.cancelAnimationFrame === 'function' ? window.cancelAnimationFrame.bind(window) : () => {};
      window.__kmOrigRaf = origRaf;
      const timerById = new Map();
      let synthId = 1000000;
      window.requestAnimationFrame = function(cb) {
        if (!window.__kmBgFrozen) return origRaf(cb);
        const id = ++synthId;
        const t = window.setTimeout(() => {
          timerById.delete(id);
          origRaf(cb);
        }, 1000);
        timerById.set(id, t);
        return id;
      };
      window.cancelAnimationFrame = function(id) {
        const t = timerById.get(id);
        if (t !== undefined) {
          timerById.delete(id);
          window.clearTimeout(t);
          return;
        }
        return origCancel(id);
      };
    }
  } catch {}
})();`;
}

export interface ViewContextInfo {
  accountId: string;
  role: 'kyara' | 'games' | 'cockpit';
}

interface AccountViewBundle {
  accountId: string;
  mainView: WebContentsView;
  gamesView: WebContentsView | null;
  url: string;
  loading: boolean;
  lastError: string | null;
  mainVisible: boolean;
  bgFrozen: boolean | null;
  /** The main view holds the light background host instead of the kyara.games app. */
  light: boolean;
  lightTimer: ReturnType<typeof setTimeout> | null;
}

const KYARA_HOME = 'https://kyara.games/';
const KYARA_GAMES = 'https://kyara.games/jouer';

/**
 * Light background host: an empty document with the kyara.games origin (data: URL + base URL),
 * so the engine keeps its same-origin session (localStorage token, cookies, /api) without loading
 * the site's app, images and animations. Games keep their own real view (ensureGamesWebContents).
 */
export const LIGHT_HOST_URL =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent('<!doctype html><html><head><meta charset="utf-8"><title>KyaraPal</title></head><body></body></html>');
/** A view the user just left stays on the real site for a while, so switching back is instant. */
export const LIGHT_RETURN_DELAY_MS = 2 * 60_000;

const isLightUrl = (url: string) => url.startsWith('data:');
/** URL shown to the user and the shell: the light host stands for the kyara.games home page. */
const displayUrl = (url: string) => (isLightUrl(url) ? KYARA_HOME : url);
const COCKPIT_WIDTH = 390;

export class AccountViewsManager {
  private bundles = new Map<string, AccountViewBundle>();
  private contextByWcId = new Map<number, ViewContextInfo>();
  private cockpitView: WebContentsView | null = null;
  private cockpitAccountId: string | null = null;
  private cockpitTab: string | null = null;
  private cockpitTheme: string | null = null;
  private win: BrowserWindow | null = null;
  private windowVisible = true;
  private cachedAssets: { pageHook: string; contentCss: string; inPageCss: string } | null = null;

  constructor(
    private readonly extensionDir: string,
    private readonly kyaraPreloadPath: string,
    private readonly cockpitPreloadPath: string,
    private readonly onOpenExternal: (url: string) => void,
    private readonly onViewUpdated: () => void,
    private readonly isLightBackground: () => boolean = () => false,
    private readonly getTheme: () => 'dark' | 'light' = () => 'dark'
  ) {}

  attachWindow(win: BrowserWindow): void {
    this.win = win;
    for (const bundle of this.bundles.values()) {
      this.ensureAttachedHidden(bundle.mainView);
      if (bundle.gamesView) this.ensureAttachedHidden(bundle.gamesView);
    }
    if (this.cockpitView) this.ensureAttachedHidden(this.cockpitView);
  }

  private ensureAttachedHidden(view: WebContentsView): void {
    if (!this.win || this.win.isDestroyed()) return;
    const children = this.win.contentView.children;
    if (!children.includes(view)) {
      this.win.contentView.addChildView(view);
      view.setBounds({ x: 0, y: 0, width: 1280, height: 800 });
      view.setVisible(false);
    }
  }

  private readAssets() {
    if (this.cachedAssets) return this.cachedAssets;
    const readOrEmpty = (rel: string) => {
      const p = path.join(this.extensionDir, rel);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    };
    this.cachedAssets = {
      pageHook: readOrEmpty('content/page-hook.js'),
      contentCss: readOrEmpty('content/content.css'),
      inPageCss: readOrEmpty('content/in-page.css')
    };
    return this.cachedAssets;
  }

  getContextByWebContentsId(wcId: number): ViewContextInfo | undefined {
    return this.contextByWcId.get(wcId);
  }

  ensureAccountView(accountId: string): AccountViewBundle {
    const existing = this.bundles.get(accountId);
    if (existing && !existing.mainView.webContents.isDestroyed()) return existing;

    const view = new WebContentsView({
      webPreferences: {
        partition: `persist:kyara-acc-${accountId}`,
        preload: this.kyaraPreloadPath,
        contextIsolation: true,
        sandbox: true,
        // Runs the (sandboxed) preload in km-ext:// overlay iframes; main-side IPC checks reject other frames.
        nodeIntegrationInSubFrames: true,
        backgroundThrottling: false
      }
    });

    const bundle: AccountViewBundle = {
      accountId,
      mainView: view,
      gamesView: null,
      url: KYARA_HOME,
      loading: true,
      lastError: null,
      mainVisible: false,
      bgFrozen: null,
      light: false,
      lightTimer: null
    };
    this.bundles.set(accountId, bundle);
    this.registerKyaraWebContents(accountId, 'kyara', view.webContents, (patch) => {
      Object.assign(bundle, patch);
      this.onViewUpdated();
    });
    this.ensureAttachedHidden(view);
    this.loadMain(bundle, this.isLightBackground() ? null : KYARA_HOME);
    return bundle;
  }

  /** Loads a kyara.games URL, or the light background host when url is null, in the main view. */
  private loadMain(bundle: AccountViewBundle, url: string | null): void {
    if (bundle.lightTimer) clearTimeout(bundle.lightTimer);
    bundle.lightTimer = null;
    const wc = bundle.mainView.webContents;
    if (wc.isDestroyed()) return;
    bundle.light = url === null;
    const load = url === null ? wc.loadURL(LIGHT_HOST_URL, { baseURLForDataURL: KYARA_HOME }) : wc.loadURL(url);
    void load.catch(() => {});
  }

  /** Hidden views go back to the light host after a delay; visible ones always show the real site. */
  private syncLightState(bundle: AccountViewBundle): void {
    const wantLight = this.isLightBackground() && !(this.windowVisible && bundle.mainVisible);
    if (!wantLight) {
      if (bundle.lightTimer) clearTimeout(bundle.lightTimer);
      bundle.lightTimer = null;
      if (bundle.light) this.loadMain(bundle, KYARA_HOME);
      return;
    }
    if (bundle.light || bundle.lightTimer) return;
    bundle.lightTimer = setTimeout(() => {
      bundle.lightTimer = null;
      if (this.isLightBackground() && !(this.windowVisible && bundle.mainVisible)) this.loadMain(bundle, null);
    }, LIGHT_RETURN_DELAY_MS);
  }

  /** Applies a change of the light background setting to every account view. */
  refreshLightMode(): void {
    for (const bundle of this.bundles.values()) {
      if (!this.isLightBackground()) {
        if (bundle.lightTimer) clearTimeout(bundle.lightTimer);
        bundle.lightTimer = null;
        if (bundle.light) this.loadMain(bundle, KYARA_HOME);
      } else if (!(this.windowVisible && bundle.mainVisible) && !bundle.light) {
        this.loadMain(bundle, null);
      }
    }
  }

  private registerKyaraWebContents(
    accountId: string,
    role: 'kyara' | 'games',
    wc: WebContents,
    onPatch: (patch: Partial<AccountViewBundle>) => void
  ): void {
    const wcId = wc.id;
    this.contextByWcId.set(wcId, { accountId, role });
    wc.setAudioMuted(role === 'games');
    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://kyara.games/')) {
        void wc.loadURL(url).catch(() => {});
      } else if (/^https?:/i.test(url)) {
        this.onOpenExternal(url);
      }
      return { action: 'deny' };
    });
    // Kyara views may follow https redirects (e.g. third-party login) but never load local or custom schemes.
    wc.on('will-navigate', (ev, url) => {
      if (!/^https:/i.test(url)) ev.preventDefault();
    });

    wc.on('did-start-loading', () => onPatch({ loading: true, lastError: null }));
    wc.on('did-stop-loading', () => onPatch({ loading: false, url: displayUrl(wc.getURL() || KYARA_HOME) }));
    wc.on('did-navigate', (_e, url) => {
      // A page may leave the light host on its own (e.g. a location change): track what is really loaded.
      if (role === 'kyara') onPatch({ url: displayUrl(url), light: isLightUrl(url) });
      else onPatch({ url: displayUrl(url) });
    });
    wc.on('did-navigate-in-page', (_e, url) => onPatch({ url: displayUrl(url) }));
    wc.on('did-fail-load', (_e, errorCode, errorDesc, validatedUrl) => {
      if (errorCode === -3) return;
      onPatch({ loading: false, lastError: `${validatedUrl || 'Kyara'}: ${errorDesc || errorCode}` });
    });
    wc.on('dom-ready', () => {
      const url = wc.getURL() || '';
      const isKyaraDoc = isKyaraHttpsUrl(url) || (isLightUrl(url) && isKyaraHttpsUrl(`${wc.mainFrame.origin}/`));
      if (!isKyaraDoc) return;
      const assets = this.readAssets();
      if (assets.contentCss) void wc.insertCSS(assets.contentCss).catch(() => {});
      if (assets.inPageCss) void wc.insertCSS(assets.inPageCss).catch(() => {});
      if (assets.pageHook) void wc.executeJavaScript(assets.pageHook).catch(() => {});
      if (role === 'kyara') {
        const bundle = this.bundles.get(accountId);
        const freeze = !(this.windowVisible && Boolean(bundle?.mainVisible));
        if (bundle) bundle.bgFrozen = freeze;
        this.applyFreezeState(wc, freeze, true);
      } else {
        this.applyFreezeState(wc, true, false);
      }
    });
    wc.on('destroyed', () => {
      this.contextByWcId.delete(wcId);
    });
  }

  async ensureGamesWebContents(accountId: string): Promise<WebContents> {
    const bundle = this.ensureAccountView(accountId);
    if (bundle.gamesView && !bundle.gamesView.webContents.isDestroyed()) {
      return bundle.gamesView.webContents;
    }
    const gv = new WebContentsView({
      webPreferences: {
        partition: `persist:kyara-acc-${accountId}`,
        preload: this.kyaraPreloadPath,
        contextIsolation: true,
        sandbox: true,
        // Runs the (sandboxed) preload in km-ext:// overlay iframes; main-side IPC checks reject other frames.
        nodeIntegrationInSubFrames: true,
        backgroundThrottling: false
      }
    });
    bundle.gamesView = gv;
    this.registerKyaraWebContents(accountId, 'games', gv.webContents, () => this.onViewUpdated());
    this.ensureAttachedHidden(gv);
    await gv.webContents.loadURL(KYARA_GAMES);
    this.onViewUpdated();
    return gv.webContents;
  }

  closeGamesView(accountId: string): void {
    const bundle = this.bundles.get(accountId);
    if (!bundle?.gamesView) return;
    const gv = bundle.gamesView;
    bundle.gamesView = null;
    if (this.win && !this.win.isDestroyed()) {
      try { this.win.contentView.removeChildView(gv); } catch {}
    }
    try { gv.webContents.close(); } catch {}
    this.onViewUpdated();
  }

  hasGamesView(accountId: string): boolean {
    const bundle = this.bundles.get(accountId);
    return Boolean(bundle?.gamesView && !bundle.gamesView.webContents.isDestroyed());
  }

  private buildCockpitUrl(accountId: string, tab?: string): string {
    return `km-ext://bundle/sidepanel/index.html?acc=${encodeURIComponent(accountId)}&theme=${this.getTheme()}${tab ? `&tab=${encodeURIComponent(tab)}` : ''}`;
  }

  private ensureCockpitView(accountId: string, tab?: string): WebContentsView {
    const resolvedTab = tab || null;
    const url = this.buildCockpitUrl(accountId, tab);
    if (this.cockpitView && !this.cockpitView.webContents.isDestroyed()) {
      if (this.cockpitAccountId !== accountId || (resolvedTab && this.cockpitTab !== resolvedTab) || this.cockpitTheme !== this.getTheme()) {
        this.cockpitAccountId = accountId;
        this.cockpitTab = resolvedTab;
        this.cockpitTheme = this.getTheme();
        this.contextByWcId.set(this.cockpitView.webContents.id, { accountId, role: 'cockpit' });
        void this.cockpitView.webContents.loadURL(url).catch(() => {});
      }
      return this.cockpitView;
    }
    const cv = new WebContentsView({
      webPreferences: {
        preload: this.cockpitPreloadPath,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: true
      }
    });
    const wcId = cv.webContents.id;
    this.cockpitView = cv;
    this.cockpitAccountId = accountId;
    this.cockpitTab = resolvedTab;
    this.cockpitTheme = this.getTheme();
    this.contextByWcId.set(wcId, { accountId, role: 'cockpit' });
    cv.webContents.setWindowOpenHandler(({ url: openUrl }) => {
      if (/^https?:/i.test(openUrl)) this.onOpenExternal(openUrl);
      return { action: 'deny' };
    });
    cv.webContents.on('will-navigate', (ev, navUrl) => {
      if (!isExtensionBundleUrl(navUrl)) ev.preventDefault();
    });
    cv.webContents.on('destroyed', () => this.contextByWcId.delete(wcId));
    this.ensureAttachedHidden(cv);
    void cv.webContents.loadURL(url).catch(() => {});
    return cv;
  }

  setWindowVisible(visible: boolean): void {
    const next = Boolean(visible);
    if (this.windowVisible === next) return;
    this.windowVisible = next;
    this.syncFreezeStates();
    for (const bundle of this.bundles.values()) this.syncLightState(bundle);
  }

  private applyFreezeState(wc: WebContents, freeze: boolean, throttleRaf: boolean): void {
    if (wc.isDestroyed()) return;
    void wc.executeJavaScript(buildMainWorldFreezeScript(freeze, throttleRaf)).catch(() => {});
  }

  private syncFreezeStates(): void {
    for (const bundle of this.bundles.values()) {
      const wc = bundle.mainView.webContents;
      if (wc.isDestroyed()) continue;
      const shouldFreeze = !(this.windowVisible && bundle.mainVisible);
      if (bundle.bgFrozen !== shouldFreeze) {
        bundle.bgFrozen = shouldFreeze;
        this.applyFreezeState(wc, shouldFreeze, true);
      }
    }
  }

  layoutViewport(
    selectedAccountId: string | null,
    mode: AccountMode,
    bounds: ViewportBounds | null,
    drawer?: CockpitDrawerBounds | null
  ): void {
    const showLive = Boolean(bounds && bounds.width > 120 && bounds.height > 120 && selectedAccountId && mode !== 'silent');
    for (const [accId, bundle] of this.bundles.entries()) {
      const isSelected = showLive && accId === selectedAccountId;
      bundle.mainVisible = isSelected;
      if (!isSelected) {
        bundle.mainView.setVisible(false);
        continue;
      }
      const cockpitW = mode === 'hybrid' && bounds!.width >= 820 ? COCKPIT_WIDTH : 0;
      const kyaraW = Math.max(300, Math.round(bounds!.width - cockpitW));
      bundle.mainView.setBounds({
        x: Math.round(bounds!.x),
        y: Math.round(bounds!.y),
        width: kyaraW,
        height: Math.round(bounds!.height)
      });
      bundle.mainView.setVisible(true);
    }
    this.syncFreezeStates();
    for (const bundle of this.bundles.values()) this.syncLightState(bundle);

    if (showLive && mode === 'hybrid' && selectedAccountId && bounds!.width >= 820) {
      const cv = this.ensureCockpitView(selectedAccountId);
      const kyaraW = Math.max(300, Math.round(bounds!.width - COCKPIT_WIDTH));
      cv.setBounds({
        x: Math.round(bounds!.x + kyaraW),
        y: Math.round(bounds!.y),
        width: Math.round(bounds!.width - kyaraW),
        height: Math.round(bounds!.height)
      });
      cv.setVisible(true);
    } else if (
      mode === 'silent' &&
      drawer &&
      drawer.bounds.width > 120 &&
      drawer.bounds.height > 120 &&
      this.bundles.has(drawer.accountId)
    ) {
      const cv = this.ensureCockpitView(drawer.accountId, drawer.tab || 'settings');
      cv.setBounds({
        x: Math.round(drawer.bounds.x),
        y: Math.round(drawer.bounds.y),
        width: Math.round(drawer.bounds.width),
        height: Math.round(drawer.bounds.height)
      });
      cv.setVisible(true);
    } else if (this.cockpitView && !this.cockpitView.webContents.isDestroyed()) {
      this.cockpitView.setVisible(false);
    }
  }

  getTargetWebContents(accountId: string, role: 'kyara' | 'games'): WebContents | undefined {
    const bundle = this.ensureAccountView(accountId);
    if (role === 'games') return bundle.gamesView?.webContents;
    return bundle.mainView.webContents;
  }

  getAllAccountWebContents(accountId: string): WebContents[] {
    const list: WebContents[] = [];
    const bundle = this.bundles.get(accountId);
    if (bundle?.mainView && !bundle.mainView.webContents.isDestroyed()) list.push(bundle.mainView.webContents);
    if (bundle?.gamesView && !bundle.gamesView.webContents.isDestroyed()) list.push(bundle.gamesView.webContents);
    if (this.cockpitView && !this.cockpitView.webContents.isDestroyed() && this.cockpitAccountId === accountId) {
      list.push(this.cockpitView.webContents);
    }
    return list;
  }

  getViewMeta(accountId: string): { url: string; loading: boolean; gamesTabOpen: boolean; lastError: string | null } {
    const b = this.bundles.get(accountId);
    return {
      url: b?.url || KYARA_HOME,
      loading: b?.loading ?? true,
      gamesTabOpen: Boolean(b?.gamesView && !b.gamesView.webContents.isDestroyed()),
      lastError: b?.lastError ?? null
    };
  }

  navigateAccount(accountId: string, url: string): void {
    const bundle = this.ensureAccountView(accountId);
    const target = url.startsWith('https://kyara.games/') ? url : KYARA_HOME;
    this.loadMain(bundle, target);
    this.syncLightState(bundle);
  }

  reloadAccount(accountId: string): void {
    const bundle = this.ensureAccountView(accountId);
    // A plain reload of the light host could drop its base URL (and so its kyara.games origin).
    if (bundle.light) this.loadMain(bundle, null);
    else bundle.mainView.webContents.reload();
  }

  removeAccountViews(accountId: string): void {
    this.closeGamesView(accountId);
    const bundle = this.bundles.get(accountId);
    if (!bundle) return;
    if (bundle.lightTimer) clearTimeout(bundle.lightTimer);
    this.bundles.delete(accountId);
    if (this.win && !this.win.isDestroyed()) {
      try { this.win.contentView.removeChildView(bundle.mainView); } catch {}
    }
    try { bundle.mainView.webContents.close(); } catch {}
  }

  disposeAll(): void {
    for (const accId of Array.from(this.bundles.keys())) {
      this.removeAccountViews(accId);
    }
    if (this.cockpitView) {
      try { this.cockpitView.webContents.close(); } catch {}
      this.cockpitView = null;
    }
  }
}
