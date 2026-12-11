import fs from 'node:fs';
import updaterPkg from 'electron-updater';
import {
  compareSemver,
  DESKTOP_RELEASES_URL,
  downloadAndStageMacUpdate,
  fetchMacManifest,
  launchMacSwapAndRelaunch,
  resolveMacAppBundlePath,
  validateMacInstallTarget,
  type StagedMacUpdate
} from './mac-updater';
import type { UpdaterStatus } from '../shared/types';

const { autoUpdater } = updaterPkg;
const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const INITIAL_CHECK_DELAY_MS = 5 * 1000;
const BUSY_RETRY_MS = 10 * 1000;
const INSTALL_ANIM_DELAY_MS = 900;

export interface MacUpdaterOps {
  fetchManifest: typeof fetchMacManifest;
  downloadAndStage: typeof downloadAndStageMacUpdate;
  resolveAppPath: typeof resolveMacAppBundlePath;
  validateTarget: typeof validateMacInstallTarget;
  launchSwapAndRelaunch: typeof launchMacSwapAndRelaunch;
}

const DEFAULT_MAC_OPS: MacUpdaterOps = {
  fetchManifest: fetchMacManifest,
  downloadAndStage: downloadAndStageMacUpdate,
  resolveAppPath: resolveMacAppBundlePath,
  validateTarget: validateMacInstallTarget,
  launchSwapAndRelaunch: launchMacSwapAndRelaunch
};

export interface UpdaterDeps {
  currentVersion: string;
  isPackaged: boolean;
  platform?: NodeJS.Platform;
  arch?: string;
  execPath?: string;
  areAccountsBusy: () => Promise<boolean>;
  shouldAutoInstall: () => boolean;
  onBeforeInstallQuit?: () => void;
  quitApp?: () => void;
  onStatus: (status: UpdaterStatus) => void;
  initialDelayMs?: number;
  installDelayMs?: number;
  macOps?: Partial<MacUpdaterOps>;
}

/** Background GitHub Releases updater supporting both Windows (`electron-updater`) and unsigned macOS self-replacement. */
export class DesktopUpdater {
  private status: UpdaterStatus;
  private initialTimer: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;
  private installRetryTimer: NodeJS.Timeout | null = null;
  private checkPromise: Promise<UpdaterStatus> | null = null;
  private stagedMac: StagedMacUpdate | null = null;
  private installing = false;
  private listenersReady = false;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly macOps: MacUpdaterOps;

  constructor(private readonly deps: UpdaterDeps) {
    this.platform = deps.platform ?? process.platform;
    this.arch = deps.arch ?? process.arch;
    this.macOps = { ...DEFAULT_MAC_OPS, ...(deps.macOps || {}) };
    this.status = { status: 'idle', currentVersion: deps.currentVersion };
  }

  getStatus(): UpdaterStatus {
    return { ...this.status };
  }

  private setStatus(next: Partial<UpdaterStatus>): void {
    this.status = { ...this.status, ...next, currentVersion: this.deps.currentVersion };
    this.deps.onStatus(this.getStatus());
  }

  start(): void {
    if (this.platform !== 'darwin' && !this.listenersReady) {
      this.listenersReady = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;

      autoUpdater.on('checking-for-update', () => {
        this.setStatus({
          status: 'checking',
          message: 'Vérification des mises à jour GitHub…',
          lastCheckedAt: Date.now()
        });
      });
      autoUpdater.on('update-available', (info) => {
        this.setStatus({
          status: 'available',
          availableVersion: info?.version,
          progressPct: 0,
          message: `Nouvelle version v${info?.version || ''} détectée — téléchargement…`
        });
      });
      autoUpdater.on('download-progress', (p: any) => {
        const pct = Math.round(Number(p?.percent || 0));
        this.setStatus({
          status: 'downloading',
          progressPct: pct,
          bytesPerSec: typeof p?.bytesPerSecond === 'number' ? p.bytesPerSecond : undefined,
          downloadedBytes: typeof p?.transferred === 'number' ? p.transferred : undefined,
          totalBytes: typeof p?.total === 'number' ? p.total : undefined,
          message: `Téléchargement : ${pct}%`
        });
      });
      autoUpdater.on('update-not-available', () => {
        this.setStatus({
          status: 'idle',
          availableVersion: undefined,
          progressPct: undefined,
          bytesPerSec: undefined,
          downloadedBytes: undefined,
          totalBytes: undefined,
          releaseUrl: undefined,
          message: 'Application à jour.',
          lastCheckedAt: Date.now()
        });
      });
      autoUpdater.on('update-downloaded', (info) => {
        this.setStatus({
          status: 'downloaded',
          availableVersion: info?.version || this.status.availableVersion,
          progressPct: 100,
          bytesPerSec: undefined,
          message: `Mise à jour v${info?.version || ''} prête à installer.`
        });
        if (this.deps.shouldAutoInstall()) {
          void this.tryInstallWhenIdle({ force: false });
        }
      });
      autoUpdater.on('error', (err) => {
        this.setStatus({
          status: 'error',
          releaseUrl: DESKTOP_RELEASES_URL,
          message: err?.message ? String(err.message) : 'Erreur lors de la vérification de mise à jour'
        });
      });
    }

    if (this.deps.isPackaged) {
      const delay = this.deps.initialDelayMs ?? INITIAL_CHECK_DELAY_MS;
      if (!this.initialTimer) {
        this.initialTimer = setTimeout(() => {
          this.initialTimer = null;
          void this.checkNow();
        }, delay);
      }
      if (!this.timer) {
        this.timer = setInterval(() => void this.checkNow(), CHECK_INTERVAL_MS);
      }
    }
  }

  async checkNow(): Promise<UpdaterStatus> {
    if (!this.deps.isPackaged) {
      this.setStatus({
        status: 'idle',
        message: 'Mode développement local (auto-update actif sur build packagé GitHub Releases).',
        lastCheckedAt: Date.now()
      });
      return this.getStatus();
    }
    if (this.checkPromise) return this.checkPromise;

    this.checkPromise = (this.platform === 'darwin' ? this.checkMac() : this.checkElectronUpdater()).finally(
      () => {
        this.checkPromise = null;
      }
    );
    return this.checkPromise;
  }

  private async checkElectronUpdater(): Promise<UpdaterStatus> {
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      this.setStatus({
        status: 'error',
        releaseUrl: DESKTOP_RELEASES_URL,
        message: (err instanceof Error ? err.message : String(err)) || 'Impossible de contacter GitHub Releases.'
      });
    }
    return this.getStatus();
  }

  private async checkMac(): Promise<UpdaterStatus> {
    this.setStatus({
      status: 'checking',
      releaseUrl: undefined,
      message: 'Vérification des mises à jour GitHub…',
      lastCheckedAt: Date.now()
    });
    try {
      const manifest = await this.macOps.fetchManifest(this.arch);
      if (!manifest || compareSemver(manifest.version, this.deps.currentVersion) <= 0) {
        this.setStatus({
          status: 'idle',
          availableVersion: undefined,
          progressPct: undefined,
          bytesPerSec: undefined,
          downloadedBytes: undefined,
          totalBytes: undefined,
          releaseUrl: undefined,
          message: 'Application à jour.',
          lastCheckedAt: Date.now()
        });
        return this.getStatus();
      }

      if (this.stagedMac?.version === manifest.version && fs.existsSync(this.stagedMac.stagedAppPath)) {
        this.setStatus({
          status: 'downloaded',
          availableVersion: manifest.version,
          progressPct: 100,
          message: `Mise à jour v${manifest.version} prête à installer.`
        });
        if (this.deps.shouldAutoInstall()) {
          void this.tryInstallWhenIdle({ force: false });
        }
        return this.getStatus();
      }

      this.setStatus({
        status: 'available',
        availableVersion: manifest.version,
        progressPct: 0,
        totalBytes: manifest.size,
        releaseUrl: DESKTOP_RELEASES_URL,
        message: `Nouvelle version v${manifest.version} détectée — téléchargement…`
      });

      const staged = await this.macOps.downloadAndStage({
        manifest,
        onProgress: (p) => {
          this.setStatus({
            status: 'downloading',
            availableVersion: manifest.version,
            progressPct: p.progressPct,
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes,
            bytesPerSec: p.bytesPerSec,
            message: `Téléchargement v${manifest.version} : ${p.progressPct}%`
          });
        },
        onVerifying: () => {
          this.setStatus({
            status: 'verifying',
            availableVersion: manifest.version,
            progressPct: 100,
            bytesPerSec: undefined,
            message: 'Vérification de la signature SHA-512…'
          });
        }
      });

      this.stagedMac = staged;
      this.setStatus({
        status: 'downloaded',
        availableVersion: manifest.version,
        progressPct: 100,
        bytesPerSec: undefined,
        releaseUrl: DESKTOP_RELEASES_URL,
        message: `Mise à jour v${manifest.version} prête à installer.`
      });

      if (this.deps.shouldAutoInstall()) {
        void this.tryInstallWhenIdle({ force: false });
      }
    } catch (err) {
      this.setStatus({
        status: 'error',
        releaseUrl: DESKTOP_RELEASES_URL,
        bytesPerSec: undefined,
        message: (err instanceof Error ? err.message : String(err)) || 'Erreur lors de la mise à jour macOS.'
      });
    }
    return this.getStatus();
  }

  async tryInstallWhenIdle(opts?: { force?: boolean }): Promise<boolean> {
    const force = Boolean(opts?.force);
    if (this.installing) return true;
    if (this.installRetryTimer) {
      clearTimeout(this.installRetryTimer);
      this.installRetryTimer = null;
    }

    if (this.checkPromise && force && (this.status.status === 'available' || this.status.status === 'downloading' || this.status.status === 'verifying')) {
      await this.checkPromise;
    }

    if (this.status.status !== 'downloaded' && this.status.status !== 'waiting') return false;

    if (!force) {
      const busy = await this.deps.areAccountsBusy().catch(() => true);
      if (busy) {
        this.setStatus({
          status: 'waiting',
          message: `Mise à jour v${this.status.availableVersion || ''} prête — attente fin d'opération…`
        });
        this.installRetryTimer = setTimeout(() => void this.tryInstallWhenIdle({ force: false }), BUSY_RETRY_MS);
        return false;
      }
    }

    if (!this.deps.isPackaged) return true;

    if (this.platform === 'darwin') {
      const appPath = this.macOps.resolveAppPath(this.deps.execPath ?? process.execPath);
      const check = await this.macOps.validateTarget(appPath);
      if (!check.ok || !this.stagedMac) {
        const msg = check.ok === false ? check.reason : 'Mise à jour macOS introuvable.';
        this.setStatus({
          status: 'error',
          releaseUrl: DESKTOP_RELEASES_URL,
          message: msg
        });
        return false;
      }

      this.installing = true;
      this.setStatus({
        status: 'installing',
        progressPct: 100,
        message: `Installation de v${this.stagedMac.version} et redémarrage…`
      });
      const delay = this.deps.installDelayMs ?? INSTALL_ANIM_DELAY_MS;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));

      await this.macOps.launchSwapAndRelaunch({
        pid: process.pid,
        targetAppPath: check.appPath,
        stagedAppPath: this.stagedMac.stagedAppPath,
        tempRoot: this.stagedMac.tempRoot
      });
      this.deps.onBeforeInstallQuit?.();
      this.deps.quitApp?.();
      return true;
    }

    this.installing = true;
    this.setStatus({
      status: 'installing',
      progressPct: 100,
      message: `Installation de v${this.status.availableVersion || ''} et redémarrage…`
    });
    const delay = this.deps.installDelayMs ?? INSTALL_ANIM_DELAY_MS;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));

    this.deps.onBeforeInstallQuit?.();
    autoUpdater.quitAndInstall(true, true);
    return true;
  }

  dispose(): void {
    if (this.initialTimer) clearTimeout(this.initialTimer);
    if (this.timer) clearInterval(this.timer);
    if (this.installRetryTimer) clearTimeout(this.installRetryTimer);
    this.initialTimer = null;
    this.timer = null;
    this.installRetryTimer = null;
  }
}
