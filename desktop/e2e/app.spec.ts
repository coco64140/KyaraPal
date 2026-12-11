import path from 'node:path';
import { expect, test } from '@playwright/test';
import { desktopState, isKyara, isShell, launchKyaraPal, type KyaraPalRun } from './harness';

let run: KyaraPalRun;
test.beforeAll(async () => { run = await launchKyaraPal(); });
test.afterAll(async () => { await run?.stop(); });

test.describe.configure({ mode: 'serial' });


test('démarre sur un profil isolé avec un compte par défaut', async () => {
  const shell = await run.pageWhere(isShell);
  await expect(shell).toHaveTitle('KyaraPal');
  expect(await run.app.evaluate(({ app }) => app.getPath('userData'))).toBe(path.join(run.profileDir, 'userData'));
  const state = await desktopState(shell);
  expect(state.accounts).toHaveLength(1);
  expect(await shell.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(1);
});

test("remonte l'état non connecté de kyara.games jusqu'au shell", async () => {
  const shell = await run.pageWhere(isShell);
  await expect
    .poll(async () => (await desktopState(shell)).accounts[0].dashboard?.error ?? '', { timeout: 20_000 })
    .toContain('non connectée');
  expect(run.fake.requests).toContain('GET /api/me/bootstrap');
});

test("n'expose ni Node ni les API internes à la page kyara", async () => {
  const kyara = await run.pageWhere(isKyara);
  const leaks = await kyara.evaluate(() => {
    const w = window as unknown as { require?: unknown; process?: unknown; kyaraDesktop?: unknown; chrome?: { storage?: unknown } };
    return {
      require: typeof w.require,
      process: typeof w.process,
      kyaraDesktop: typeof w.kyaraDesktop,
      chromeStorage: typeof w.chrome?.storage
    };
  });
  expect(leaks).toEqual({ require: 'undefined', process: 'undefined', kyaraDesktop: 'undefined', chromeStorage: 'undefined' });
});

test('crée un second compte dont le moteur démarre dans sa propre vue', async () => {
  const shell = await run.pageWhere(isShell);
  await shell.evaluate(() => window.kyaraDesktop.createAccount('Compte E2E'));
  await expect.poll(async () => (await desktopState(shell)).accounts.length).toBe(2);
  await expect.poll(() => run.app.windows().filter((p) => isKyara(p.url())).length, { timeout: 20_000 }).toBe(2);
  await expect
    .poll(async () => (await desktopState(shell)).accounts[1].dashboard?.error ?? '', { timeout: 20_000 })
    .toContain('non connectée');
});

test('bloque popups et navigation hors https dans la vue kyara', async () => {
  const kyara = await run.pageWhere(isKyara);
  const windowsBefore = run.app.windows().length;
  await kyara.evaluate(() => {
    window.open('https://evil.example/');
    location.href = 'http://evil.example/';
  });
  await kyara.waitForTimeout(1500);
  expect(run.app.windows().length).toBe(windowsBefore);
  expect(kyara.url()).toMatch(/^https:\/\/kyara\.games\//);
});

test("empêche la fenêtre principale de quitter l'interface", async () => {
  const shell = await run.pageWhere(isShell);
  const url = shell.url();
  await shell.evaluate(() => { location.href = 'https://kyara.games/'; });
  await shell.waitForTimeout(1500);
  expect(shell.url()).toBe(url);
});
