import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { startFakeKyara, type FakeKyara, type FakeScenario } from './fake-kyara';

export interface KyaraPalRun {
  app: ElectronApplication;
  fake: FakeKyara;
  profileDir: string;
  pageWhere: (pred: (url: string) => boolean) => Promise<Page>;
  stop: () => Promise<void>;
}

export const isShell = (u: string) => u.startsWith('file:');
export const isKyara = (u: string) => u.startsWith('https://kyara.games/');
export const desktopState = (shell: Page) => shell.evaluate(() => (window as any).kyaraDesktop.getState());

/** Logs a kyara view in the way kyara.games does: the session token lives in the page's localStorage. */
export async function loginView(kyara: Page, token: string): Promise<void> {
  await kyara.evaluate((t) => localStorage.setItem('kyara_token', t), token);
  await kyara.reload();
}

/** Launches the built app on a throwaway profile, with kyara.games served by a local fake. */
export async function launchKyaraPal(scenario?: FakeScenario): Promise<KyaraPalRun> {
  const fake = await startFakeKyara(scenario);
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyarapal-e2e-'));
  const app = await electron.launch({
    args: ['.'],
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, KYARAPAL_E2E_DIR: profileDir, KYARAPAL_E2E_KYARA_ORIGIN: fake.origin }
  });

  const pageWhere = async (pred: (url: string) => boolean): Promise<Page> => {
    await expect.poll(() => app.windows().some((p) => pred(p.url())), { timeout: 20_000 }).toBe(true);
    return app.windows().find((p) => pred(p.url()))!;
  };

  const stop = async (): Promise<void> => {
    const proc = app.process();
    // app.exit skips quit handlers (tray, persistence flush) that can stall under xvfb.
    await app.evaluate(({ app: electronApp }) => { setTimeout(() => electronApp.exit(0), 50); }).catch(() => {});
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 10_000))]).catch(() => {});
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    // On Linux, Electron helpers (crashpad) outlive the main process and hold its stdio open;
    // Playwright starts the app in its own process group, so kill the whole group.
    if (proc.pid && process.platform !== 'win32') {
      try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* group already gone */ }
    }
    await fake.close();
    // Windows may keep profile files locked for a moment after exit; a leftover temp dir is harmless.
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* ignore */ }
  };

  return { app, fake, profileDir, pageWhere, stop };
}
