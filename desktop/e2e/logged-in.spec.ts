import { expect, test, type Page } from '@playwright/test';
import { E2E_TOKEN, E2E_USER } from './fake-kyara';
import { desktopState, isKyara, isShell, launchKyaraPal, type KyaraPalRun } from './harness';

let run: KyaraPalRun;
let shell: Page;
let accountId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  run = await launchKyaraPal();
  shell = await run.pageWhere(isShell);
  const kyara = await run.pageWhere(isKyara);
  // Log in the way kyara.games does: the session token lives in the page's localStorage.
  await kyara.evaluate((t) => localStorage.setItem('kyara_token', t), E2E_TOKEN);
  await kyara.reload();
  accountId = (await desktopState(shell)).accounts[0].account.id;
});
test.afterAll(async () => { await run?.stop(); });

const dashboard = async () => (await desktopState(shell)).accounts[0].dashboard;

test('synchronise le compte connecté jusqu\'au shell', async () => {
  await expect.poll(async () => (await dashboard())?.authenticated, { timeout: 20_000 }).toBe(true);
  const dash = await dashboard();
  expect(dash.me).toMatchObject({ id: E2E_USER.id, pseudo: E2E_USER.pseudo });
  expect(dash.collectionStats).toMatchObject({ uniqueOwned: 2, catalogSize: 3 });
  await expect(shell.getByText(`@${E2E_USER.pseudo}`).first()).toBeVisible();
});

test("n'envoie aucune action tant que le pilote est en pause", async () => {
  expect((await desktopState(shell)).accounts[0].settings.masterEnabled).toBe(false);
  await shell.waitForTimeout(5_000);
  expect(run.fake.writes()).toEqual([]);
});

test('pilote actif avec 0 ◆ : aucun achat ni vente, seulement des récompenses gratuites', async () => {
  await shell.evaluate(([id]) => (window as any).kyaraDesktop.patchAccountSettings(id, { masterEnabled: true }), [accountId]);
  // The cycle reads the market (prices, listings) before deciding: wait until it has.
  await expect
    .poll(() => run.fake.requests.some((r) => r.startsWith('GET /api/market/listings?')), { timeout: 30_000 })
    .toBe(true);
  await shell.waitForTimeout(3_000);
  const spending = run.fake.writes().filter((w) => /\/market\/|\/packs\/|buy|\/trades/.test(w));
  expect(spending).toEqual([]);
  expect(run.fake.writes().every((w) => w === 'POST /api/me/progress/claim')).toBe(true);
});
