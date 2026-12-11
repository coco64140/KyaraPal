import { app, Notification, powerSaveBlocker, Tray, Menu, nativeImage, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { AccountSnapshot } from '../shared/types';

export interface TraySetupOptions {
  iconPath: string;
  getWindow: () => BrowserWindow | null;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onQuit: () => void;
}

export class PowerAndTrayManager {
  private blockerId: number | null = null;
  private tray: Tray | null = null;
  private preventSleep = true;
  private setupOpts: TraySetupOptions | null = null;
  private lastSignature = '';

  setPreventSleep(enabled: boolean): boolean {
    this.preventSleep = Boolean(enabled);
    if (this.preventSleep) {
      if (this.blockerId === null || !powerSaveBlocker.isStarted(this.blockerId)) {
        this.blockerId = powerSaveBlocker.start('prevent-app-suspension');
      }
    } else if (this.blockerId !== null) {
      if (powerSaveBlocker.isStarted(this.blockerId)) {
        powerSaveBlocker.stop(this.blockerId);
      }
      this.blockerId = null;
    }
    return this.isPreventSleepActive();
  }

  setLaunchAtLogin(enabled: boolean): void {
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled), openAsHidden: true });
    } catch {}
  }

  isPreventSleepActive(): boolean {
    return this.blockerId !== null && powerSaveBlocker.isStarted(this.blockerId);
  }

  private showMainWindow(): void {
    const win = this.setupOpts?.getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  private buildMenu(
    summaryItems: MenuItemConstructorOptions[],
    miniMode: boolean,
    onToggleMiniMode?: () => void
  ): Menu {
    const opts = this.setupOpts!;
    const template: MenuItemConstructorOptions[] = [
      ...summaryItems,
      ...(summaryItems.length > 0 ? [{ type: 'separator' as const }] : []),
      { label: 'Afficher KyaraPal', click: () => this.showMainWindow() },
      ...(onToggleMiniMode
        ? [{ label: 'Mode Mini (toujours visible)', type: 'checkbox' as const, checked: miniMode, click: () => onToggleMiniMode() }]
        : []),
      { type: 'separator' },
      { label: 'Reprendre tous les comptes', click: () => opts.onResumeAll() },
      { label: 'Mettre tous les comptes en pause', click: () => opts.onPauseAll() },
      { type: 'separator' },
      { label: 'Quitter complètement', click: () => opts.onQuit() }
    ];
    return Menu.buildFromTemplate(template);
  }

  setupTray(opts: TraySetupOptions): void {
    this.setupOpts = opts;
    if (this.tray) return;
    let icon = nativeImage.createFromPath(opts.iconPath);
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 18, height: 18 });
    }
    this.tray = new Tray(icon);
    this.tray.setToolTip('KyaraPal');
    this.tray.setContextMenu(this.buildMenu([], false));
    this.tray.on('double-click', () => this.showMainWindow());
  }

  updateTraySummary(
    accounts: AccountSnapshot[],
    opts: { miniMode: boolean; onToggleMiniMode: () => void }
  ): void {
    if (!this.tray || !this.setupOpts) return;
    const rows = accounts.map((s) => {
      const me = s.dashboard?.me;
      const synced = Boolean(s.dashboard?.authenticated && me && !s.isGuest);
      if (s.needsLogin || !synced || !me) {
        return { label: `○ ${s.account.name} — Connexion requise`, chakra: 0, packs: 0, packsMax: 0, maxPity: 0 };
      }
      const chakra = Number(me.chakra ?? 0);
      const packs = Number(me.freePacks ?? 0);
      const packsMax = Number(me.freePacksMax ?? 10);
      const pity = Number(me.pity ?? 0);
      const dot = s.settings?.masterEnabled ? '●' : '⏸';
      return {
        label: `${dot} ${s.account.name} — ${chakra.toLocaleString('fr-FR')} ◆ · ${packs}/${packsMax} packs · Pitié ${pity}/250`,
        chakra,
        packs,
        packsMax,
        maxPity: pity
      };
    });

    const sig = `${opts.miniMode}|${rows.map((r) => r.label).join(';')}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const totChakra = rows.reduce((a, r) => a + r.chakra, 0);
    const totPacks = rows.reduce((a, r) => a + r.packs, 0);
    const totPacksMax = rows.reduce((a, r) => a + r.packsMax, 0);
    const maxPity = rows.reduce((a, r) => Math.max(a, r.maxPity), 0);
    const tip = rows.some((r) => r.packsMax > 0)
      ? `KyaraPal · ${totChakra.toLocaleString('fr-FR')} ◆ · ${totPacks}/${totPacksMax} packs · Pitié ${maxPity}/250`
      : 'KyaraPal';
    this.tray.setToolTip(tip);

    const summaryItems: MenuItemConstructorOptions[] = rows.map((r) => ({ label: r.label, enabled: false }));
    this.tray.setContextMenu(this.buildMenu(summaryItems, opts.miniMode, opts.onToggleMiniMode));
  }

  showNotification(title: string, body: string): void {
    try {
      if (Notification.isSupported()) {
        new Notification({ title, body, silent: true }).show();
      }
    } catch {}
  }

  dispose(): void {
    this.setPreventSleep(false);
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
