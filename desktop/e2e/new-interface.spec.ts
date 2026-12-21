import { expect, test } from '@playwright/test';
import { desktopState, fakeUser, isShell, startLoggedIn, type KyaraPalRun } from './harness';

test.describe.configure({ mode: 'serial' });

let run: KyaraPalRun;
test.afterAll(async () => { await run?.stop(); });

test("la nouvelle interface se choisit, pilote le même compte et laisse revenir à l'ancienne", async () => {
  const started = await startLoggedIn({ users: [fakeUser('tok-ui', 'Nova', [], 500)] });
  run = started.run;
  const { shell } = started;
  const mode = async () => (await desktopState(shell)).accounts[0].account.mode;
  const nav = shell.locator('.nx-side');

  // Classic stays until the player chooses.
  await expect(shell.locator('.rail')).toBeVisible();
  await shell.getByRole('button', { name: 'Essayer', exact: true }).click();
  await expect(shell.locator('.rail')).toHaveCount(0);
  await expect(shell.locator('.hs--vitrine')).toBeVisible();
  await shell.getByRole('button', { name: 'Accueil Épuré' }).click();
  await expect(shell.locator('.hs--epure')).toBeVisible();
  await shell.getByRole('button', { name: 'Accueil Vitrine' }).click();
  await expect(shell.locator('.hs--vitrine')).toBeVisible();

  for (const name of ['Collection', 'Marché', 'Journal', 'Réglages']) {
    await nav.getByRole('button', { name }).first().click();
    await expect(shell.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  // The home screen comes in three versions, chosen in Réglages.
  await shell.getByRole('combobox', { name: "Version préférée de l'accueil" }).selectOption('calme');

  // A switch of the new screens reaches the real pilot settings.
  await nav.getByRole('button', { name: 'Comptes', exact: true }).click();
  const recycle = shell.getByRole('switch', { name: 'Recyclage automatique' });
  const before = (await recycle.getAttribute('aria-checked')) === 'true';
  await recycle.click();
  await expect.poll(async () => Boolean((await desktopState(shell)).accounts[0].settings.autoRecycleEnabled)).toBe(!before);

  // The menu leaves the embedded site, as tabs do in the classic interface.
  await shell.getByRole('button', { name: 'Ouvrir Kyara' }).click();
  await expect.poll(mode).not.toBe('silent');
  await nav.getByRole('button', { name: 'Journal', exact: true }).click();
  await expect.poll(mode).toBe('silent');
  await expect(shell.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible();

  // The choice survives a restart of the window, and so does the way back.
  await shell.reload();
  await expect(shell.locator('.hs--calme')).toBeVisible();
  await nav.getByRole('button', { name: 'Réglages' }).click();
  await shell.getByRole('button', { name: 'Classique', exact: true }).click();
  await expect(shell.locator('.rail')).toBeVisible();
  await expect(shell.locator('.offer')).toHaveCount(0);
  await shell.reload();
  await expect(shell.locator('.rail')).toBeVisible();
  await expect(shell.locator('.offer')).toHaveCount(0);
});

test("les nouveautés s'ouvrent une fois après une mise à jour, jamais à la première installation", async () => {
  const shell = await run.pageWhere(isShell);
  const news = shell.getByRole('dialog', { name: /^Nouveautés de KyaraPal/ });
  await expect(news).toHaveCount(0);

  // A player who comes from a version that had no notes.
  await shell.evaluate(() => {
    localStorage.removeItem('kyarapal-news-seen');
    localStorage.setItem('kyarapal-last-visit', JSON.stringify({ at: Date.now(), accounts: {} }));
  });
  await shell.reload();
  await expect(news).toContainText('Ce que ça change');
  await news.getByRole('button', { name: "J'ai compris" }).click();
  await expect(news).toHaveCount(0);
  await shell.reload();
  await expect(shell.locator('.rail')).toBeVisible();
  await expect(news).toHaveCount(0);
});
