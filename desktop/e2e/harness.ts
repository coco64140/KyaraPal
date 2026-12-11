import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { startFakeKyara, type FakeKyara, type FakeScenario, type FakeUser } from './fake-kyara';
import type { CommandResponse } from '../../src/types/messages';

export interface KyaraPalRun {
  app: ElectronApplication;
  fake: FakeKyara;
  profileDir: string;
  pageWhere: (pred: (url: string) => boolean) => Promise<Page>;
  stop: () => Promise<void>;
}

export const isShell = (u: string) => u.startsWith('file:');
export const isKyara = (u: string) => u.startsWith('https://kyara.games/');
export const desktopState = (shell: Page) => shell.evaluate(() => window.kyaraDesktop.getState());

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

export const fakeUser = (token: string, pseudo: string, collection: FakeUser['collection'], chakra = 0): FakeUser => ({
  token,
  me: { id: `u-${token}`, pseudo, discord: { id: token, username: pseudo }, chakra },
  collection
});

/** Launches on the scenario and logs its first user into the first account. */
export async function startLoggedIn(scenario: FakeScenario): Promise<{ run: KyaraPalRun; shell: Page; accountId: string }> {
  const run = await launchKyaraPal(scenario);
  const shell = await run.pageWhere(isShell);
  await loginView(await run.pageWhere(isKyara), scenario.users[0].token);
  await expect.poll(async () => (await desktopState(shell)).accounts[0].dashboard?.authenticated, { timeout: 20_000 }).toBe(true);
  return { run, shell, accountId: (await desktopState(shell)).accounts[0].account.id };
}

export const patchSettings = (shell: Page, accountId: string, patch: Record<string, unknown>) =>
  shell.evaluate(([id, p]) => window.kyaraDesktop.patchAccountSettings(id, p), [accountId, patch] as const);

export const accountCommand = <T = CommandResponse>(shell: Page, accountId: string, command: Record<string, unknown>) =>
  shell.evaluate(([id, c]) => window.kyaraDesktop.sendAccountCommand(id, c), [accountId, command] as const) as Promise<T>;
