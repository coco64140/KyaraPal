import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    listeners,
    autoUpdater: {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      checkForUpdates: vi.fn(async () => ({})),
      quitAndInstall: vi.fn(),
      on: vi.fn((ev: string, fn: (...args: unknown[]) => void) => {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      })
    }
  };
});

vi.mock('electron-updater', () => ({ default: { autoUpdater: mocks.autoUpdater } }));

describe('DesktopUpdater', () => {
  beforeEach(() => {
    mocks.listeners.clear();
    vi.clearAllMocks();
  });

  it('defers auto-install when busy, calls onBeforeInstallQuit before quitAndInstall, and force-installs on user click (win32)', async () => {
    const { DesktopUpdater } = await import('../src/main/updater');
    let busy = true;
    const callOrder: string[] = [];
    mocks.autoUpdater.quitAndInstall.mockImplementation(() => {
      callOrder.push('quitAndInstall');
    });

    const updater = new DesktopUpdater({
      currentVersion: '1.0.1',
      isPackaged: true,
      platform: 'win32',
      initialDelayMs: 60_000,
      installDelayMs: 0,
      areAccountsBusy: async () => busy,
      shouldAutoInstall: () => true,
      onBeforeInstallQuit: () => callOrder.push('onBeforeInstallQuit'),
      onStatus: () => {}
    });

    updater.start();
    const handlers = mocks.listeners.get('update-downloaded') || [];
    expect(handlers.length).toBeGreaterThan(0);

    handlers[0]({ version: '1.0.2' });
    await new Promise((r) => setTimeout(r, 15));

    expect(updater.getStatus().status).toBe('waiting');
    expect(mocks.autoUpdater.quitAndInstall).not.toHaveBeenCalled();

    // User clicks "Installer maintenant" even though an account is still busy -> force: true bypasses wait
    const installed = await updater.tryInstallWhenIdle({ force: true });
    expect(installed).toBe(true);
    expect(callOrder).toEqual(['onBeforeInstallQuit', 'quitAndInstall']);
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledWith(true, true);
    updater.dispose();
  });

  it('runs native macOS download, verify, swap-relaunch, and quit cleanly (darwin)', async () => {
    const { DesktopUpdater } = await import('../src/main/updater');
    const tmpApp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'km-upd-mac-'));
    const stagedApp = path.join(tmpApp, 'KyaraPal.app');
    await fs.promises.mkdir(stagedApp, { recursive: true });

    const events: string[] = [];
    const launchSwap = vi.fn(async () => { events.push('launchSwap'); });
    const onBeforeQuit = vi.fn(() => { events.push('onBeforeQuit'); });
    const quitApp = vi.fn(() => { events.push('quitApp'); });

    const updater = new DesktopUpdater({
      currentVersion: '1.0.1',
      isPackaged: true,
      platform: 'darwin',
      arch: 'arm64',
      execPath: '/Applications/KyaraPal.app/Contents/MacOS/KyaraPal',
      initialDelayMs: 60_000,
      installDelayMs: 0,
      areAccountsBusy: async () => false,
      shouldAutoInstall: () => false,
      onBeforeInstallQuit: onBeforeQuit,
      quitApp,
      onStatus: (s) => events.push(`status:${s.status}`),
      macOps: {
        fetchManifest: async () => ({
          version: '1.0.2',
          url: 'KyaraPal-1.0.2-mac-arm64.zip',
          sha512: 'ABC==',
          size: 100
        }),
        downloadAndStage: async (p) => {
          p.onProgress?.({ progressPct: 50, downloadedBytes: 50, totalBytes: 100, bytesPerSec: 500 });
          p.onVerifying?.();
          return { version: '1.0.2', stagedAppPath: stagedApp, tempRoot: tmpApp };
        },
        validateTarget: async () => ({ ok: true, appPath: '/Applications/KyaraPal.app' }),
        launchSwapAndRelaunch: launchSwap
      }
    });

    const st = await updater.checkNow();
    expect(st.status).toBe('downloaded');
    expect(st.availableVersion).toBe('1.0.2');
    expect(events).toContain('status:checking');
    expect(events).toContain('status:downloading');
    expect(events).toContain('status:verifying');
    expect(events).toContain('status:downloaded');

    const installed = await updater.tryInstallWhenIdle({ force: true });
    expect(installed).toBe(true);
    expect(updater.getStatus().status).toBe('installing');
    expect(launchSwap).toHaveBeenCalledTimes(1);
    expect(onBeforeQuit).toHaveBeenCalledTimes(1);
    expect(quitApp).toHaveBeenCalledTimes(1);
    expect(events.indexOf('launchSwap')).toBeLessThan(events.indexOf('quitApp'));

    await fs.promises.rm(tmpApp, { recursive: true, force: true });
    updater.dispose();
  });
});
