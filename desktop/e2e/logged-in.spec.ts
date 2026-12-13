import { expect, test, type Page } from '@playwright/test';
import { CATALOG, E2E_TOKEN, E2E_USER } from './fake-kyara';
import { desktopState, isKyara, isShell, launchKyaraPal, loginView, type KyaraPalRun } from './harness';

let run: KyaraPalRun;
let shell: Page;
let accountId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  run = await launchKyaraPal();
  shell = await run.pageWhere(isShell);
  await loginView(await run.pageWhere(isKyara), E2E_TOKEN);
  accountId = (await desktopState(shell)).accounts[0].account.id;
});
test.afterAll(async () => { await run?.stop(); });

const dashboard = async () => (await desktopState(shell)).accounts[0].dashboard;

test('synchronise le compte connecté jusqu\'au shell', async () => {
  await expect.poll(async () => (await dashboard())?.authenticated, { timeout: 20_000 }).toBe(true);
  const dash = await dashboard();
  expect(dash?.me).toMatchObject({ id: E2E_USER.me.id, pseudo: E2E_USER.me.pseudo });
  expect(dash?.collectionStats).toMatchObject({ uniqueOwned: 2, catalogSize: CATALOG.length });
  await expect(shell.getByText(`@${E2E_USER.me.pseudo}`).first()).toBeVisible();
});

test("n'envoie aucune action tant que le pilote est en pause", async () => {
  expect((await desktopState(shell)).accounts[0].settings.masterEnabled).toBe(false);
  await shell.waitForTimeout(5_000);
  expect(run.fake.writes).toEqual([]);
});

test('pilote actif avec 0 ◆ : aucun achat, vente ni échange', async () => {
  await shell.evaluate(([id]) => window.kyaraDesktop.patchAccountSettings(id, { masterEnabled: true }), [accountId]);
  // The cycle reads the market (prices, listings) before deciding: wait until it has.
  await expect
    .poll(() => run.fake.requests.some((r) => r.startsWith('GET /api/market/listings?')), { timeout: 30_000 })
    .toBe(true);
  await shell.waitForTimeout(3_000);
  const spending = run.fake.writes.filter((w) => /\/buy|^\/api\/market\/listings$|^\/api\/trades|^\/api\/packs\//.test(w.path));
  expect(spending).toEqual([]);
  // Only free actions are allowed: claiming rewards and recycling spare copies for chakra.
  const other = run.fake.writes.filter((w) => w.path !== '/api/me/progress/claim' && !/^\/api\/me\/collection\/\d+\/recycle$/.test(w.path));
  expect(other).toEqual([]);
  for (const w of run.fake.writes.filter((x) => x.path.endsWith('/recycle'))) {
    const owned = E2E_USER.collection.find((c) => w.path === `/api/me/collection/${c.characterId}/recycle`)?.qty ?? 0;
    expect(Number((w.body as { qty?: number } | null)?.qty ?? 1)).toBeLessThan(owned); // always keeps at least one copy
  }
});

test('les réglages complets suivent le thème de la fenêtre', async () => {
  const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme ?? 'dark');
  await shell.getByRole('button', { name: 'Tous les réglages' }).click();
  expect(await theme(await run.pageWhere((url) => url.includes('/sidepanel/') && url.includes('theme=dark')))).toBe('dark');
  await shell.evaluate(() => window.kyaraDesktop.updateConfig({ theme: 'light' }));
  await expect.poll(() => theme(shell)).toBe('light');
  const panel = await run.pageWhere((url) => url.includes('/sidepanel/') && url.includes('theme=light'));
  await expect.poll(() => theme(panel)).toBe('light');
});
