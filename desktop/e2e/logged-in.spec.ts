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

test("un réglage changé dans la page d'un thème est enregistré aussitôt", async () => {
  const settings = async () => (await desktopState(shell)).accounts[0].settings;
  await shell.getByRole('button', { name: 'Régler : Vente' }).click();
  await shell.getByRole('switch', { name: 'Vendre les doublons automatiquement' }).click();
  await expect.poll(async () => (await settings()).autoSellEnabled).toBe(false);
  await shell.getByRole('navigation').getByRole('button', { name: 'Boosters' }).click();
  await shell.getByRole('combobox', { name: 'Choisir le booster' }).selectOption('Au hasard');
  await expect.poll(async () => (await settings()).autoOpenMode).toBe('random');
  await shell.getByRole('navigation').getByRole('button', { name: 'Achats' }).click();
  const reserve = shell.getByRole('spinbutton', { name: 'Chakra à ne jamais dépenser' });
  await reserve.fill('999999');
  await reserve.press('Enter');
  await expect(reserve).toHaveValue('50000');
  await expect.poll(async () => (await settings()).autoMarketReserveChakra).toBe(50_000);
  await shell.getByRole('button', { name: 'Retour aux comptes' }).click();
  await expect(shell.getByRole('switch', { name: 'Vente automatique' })).not.toBeChecked();
});

test('le site prend toute la largeur à droite du rail et les outils se placent à côté, au thème de la fenêtre', async () => {
  const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme ?? 'dark');
  const views = () =>
    run.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children
        .filter((v) => v.getVisible())
        .map((v) => ({ ...v.getBounds(), url: (v as Electron.WebContentsView).webContents?.getURL() ?? '' }))
    );
  const site = async () => (await views()).find((v) => v.url.includes('kyara.games'));
  const width = await shell.evaluate(() => window.innerWidth - document.querySelector('.rail')!.getBoundingClientRect().width);

  await shell.getByRole('button', { name: 'Ouvrir Kyara' }).click();
  await expect.poll(async () => (await site())?.width).toBe(width);
  await shell.getByRole('button', { name: 'Outils' }).click();
  expect(await theme(await run.pageWhere((url) => url.includes('/sidepanel/') && url.includes('theme=dark')))).toBe('dark');
  await expect.poll(async () => (await site())?.width).toBeLessThan(width - 400);
  await shell.evaluate(() => window.kyaraDesktop.updateConfig({ theme: 'light' }));
  await expect.poll(() => theme(shell)).toBe('light');
  const panel = await run.pageWhere((url) => url.includes('/sidepanel/') && url.includes('theme=light'));
  await expect.poll(() => theme(panel)).toBe('light');
  await expect(panel.getByRole('tab', { name: 'Doublons' })).toBeVisible();
  await expect(panel.getByRole('tab', { name: 'Réglages' })).toHaveCount(0);
  // These two live in the Objectifs screen.
  await panel.getByRole('tab', { name: 'Marché' }).click();
  await expect(panel.getByRole('tab', { name: 'Achat groupé' })).toBeVisible();
  await expect(panel.getByRole('tab', { name: /Renaissance|Finir une série/ })).toHaveCount(0);

  await shell.getByRole('switch', { name: /^Pilote de/ }).click();
  await expect.poll(async () => (await desktopState(shell)).accounts[0].settings.masterEnabled).toBe(false);
  await shell.getByRole('button', { name: 'Outils' }).click();
  await expect.poll(async () => (await site())?.width).toBe(width);
  await shell.getByRole('button', { name: 'Retour aux comptes' }).click();
  await expect.poll(async () => (await views()).some((v) => v.url.includes('kyara.games'))).toBe(false);
});
