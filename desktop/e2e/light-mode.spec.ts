import { expect, test, type Page } from '@playwright/test';
import { desktopState, isShell, launchKyaraPal, type KyaraPalRun } from './harness';

let run: KyaraPalRun;
let shell: Page;
let accountId: string;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  run = await launchKyaraPal();
  shell = await run.pageWhere(isShell);
  accountId = (await desktopState(shell)).accounts[0].account.id;
});
test.afterAll(async () => { await run?.stop(); });

/** What the account's main view really holds, read from the main process. */
const mainViewUrl = () =>
  run.app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .map((w) => w.getURL())
      .find((u) => u.startsWith('data:') || u.startsWith('https://kyara.games/'))
  );
const desktop = <T>(fn: string, ...args: unknown[]) =>
  shell.evaluate(([f, a]) => (window.kyaraDesktop as unknown as Record<string, (...args: unknown[]) => unknown>)[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>;

test("un compte caché tourne sur l'hôte léger, sans charger le site", async () => {
  await expect.poll(mainViewUrl).toMatch(/^data:/);
  expect(run.fake.requests).not.toContain('GET /');
  // The engine still runs: it reached the API and reported the logged-out state.
  await expect
    .poll(async () => (await desktopState(shell)).accounts[0].dashboard?.error ?? '', { timeout: 20_000 })
    .toContain('non connectée');
  expect((await desktopState(shell)).accounts[0].url).toBe('https://kyara.games/');
});

test('afficher le compte charge le vrai site', async () => {
  await desktop('updateAccount', accountId, { mode: 'hybrid' });
  await desktop('selectAccount', accountId);
  await desktop('setViewportBounds', { x: 0, y: 60, width: 1000, height: 700 });
  await expect.poll(mainViewUrl, { timeout: 20_000 }).toBe('https://kyara.games/');
  expect(run.fake.requests).toContain('GET /');
});

test("désactiver le mode léger garde le vrai site pour un compte caché, le réactiver revient à l'hôte léger", async () => {
  await desktop('updateConfig', { lightBackgroundViews: false });
  // Silent mode hides the account; the shell keeps pushing its own viewport bounds, so null alone is not enough.
  await desktop('updateAccount', accountId, { mode: 'silent' });
  await desktop('setViewportBounds', null);
  await shell.waitForTimeout(1_500);
  expect(await mainViewUrl()).toBe('https://kyara.games/');
  await desktop('updateConfig', { lightBackgroundViews: true });
  await expect.poll(mainViewUrl, { timeout: 20_000 }).toMatch(/^data:/);
});
