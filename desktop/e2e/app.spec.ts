import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { startFakeKyara, type FakeKyara } from './fake-kyara';

let app: ElectronApplication;
let fake: FakeKyara;
let profileDir: string;

test.beforeAll(async () => {
  fake = await startFakeKyara();
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyarapal-e2e-'));
  app = await electron.launch({
    args: ['.'],
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, KYARAPAL_E2E_DIR: profileDir, KYARAPAL_E2E_KYARA_ORIGIN: fake.origin }
  });
});

test.afterAll(async () => {
  // The app may keep running in the tray: give it a few seconds to quit, then kill it.
  const proc = app?.process();
  // app.exit skips quit handlers (tray, persistence flush) that can stall under xvfb.
  await app?.evaluate(({ app: electronApp }) => { setTimeout(() => electronApp.exit(0), 50); }).catch(() => {});
  await Promise.race([app?.close(), new Promise((r) => setTimeout(r, 10_000))]).catch(() => {});
  if (proc && proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  // On Linux, Electron helpers (crashpad) outlive the main process and hold its stdio open;
  // Playwright starts the app in its own process group, so kill the whole group.
  if (proc?.pid && process.platform !== 'win32') {
    try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* group already gone */ }
  }
  await fake?.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
});

async function pageWhere(pred: (url: string) => boolean): Promise<Page> {
  await expect.poll(() => app.windows().some((p) => pred(p.url())), { timeout: 20_000 }).toBe(true);
  return app.windows().find((p) => pred(p.url()))!;
}

test.describe.configure({ mode: 'serial' });

const isShell = (u: string) => u.startsWith('file:');
const isKyara = (u: string) => u.startsWith('https://kyara.games/');
const desktopState = (shell: Page) => shell.evaluate(() => (window as any).kyaraDesktop.getState());

test('démarre sur un profil isolé avec un compte par défaut', async () => {
  const shell = await pageWhere(isShell);
  await expect(shell).toHaveTitle('KyaraPal');
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(path.join(profileDir, 'userData'));
  const state = await desktopState(shell);
  expect(state.accounts).toHaveLength(1);
  expect(await shell.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(1);
});

test("remonte l'état non connecté de kyara.games jusqu'au shell", async () => {
  const shell = await pageWhere(isShell);
  await expect
    .poll(async () => (await desktopState(shell)).accounts[0].dashboard?.error ?? '', { timeout: 20_000 })
    .toContain('non connectée');
  expect(fake.requests).toContain('GET /api/me/bootstrap');
});

test("n'expose ni Node ni les API internes à la page kyara", async () => {
  const kyara = await pageWhere(isKyara);
  const leaks = await kyara.evaluate(() => ({
    require: typeof (window as any).require,
    process: typeof (window as any).process,
    kyaraDesktop: typeof (window as any).kyaraDesktop,
    chromeStorage: typeof (window as any).chrome?.storage
  }));
  expect(leaks).toEqual({ require: 'undefined', process: 'undefined', kyaraDesktop: 'undefined', chromeStorage: 'undefined' });
});

test('crée un second compte qui charge sa propre vue kyara', async () => {
  const shell = await pageWhere(isShell);
  const before = fake.requests.filter((r) => r === 'GET /').length;
  await shell.evaluate(() => (window as any).kyaraDesktop.createAccount('Compte E2E'));
  await expect.poll(async () => (await desktopState(shell)).accounts.length).toBe(2);
  await expect.poll(() => fake.requests.filter((r) => r === 'GET /').length, { timeout: 20_000 }).toBeGreaterThan(before);
  await expect.poll(() => app.windows().filter((p) => isKyara(p.url())).length, { timeout: 20_000 }).toBe(2);
});

test('bloque popups et navigation hors https dans la vue kyara', async () => {
  const kyara = await pageWhere(isKyara);
  const windowsBefore = app.windows().length;
  await kyara.evaluate(() => {
    window.open('https://evil.example/');
    location.href = 'http://evil.example/';
  });
  await kyara.waitForTimeout(1500);
  expect(app.windows().length).toBe(windowsBefore);
  expect(kyara.url()).toMatch(/^https:\/\/kyara\.games\//);
});

test("empêche la fenêtre principale de quitter l'interface", async () => {
  const shell = await pageWhere(isShell);
  const url = shell.url();
  await shell.evaluate(() => { location.href = 'https://kyara.games/'; });
  await shell.waitForTimeout(1500);
  expect(shell.url()).toBe(url);
});
