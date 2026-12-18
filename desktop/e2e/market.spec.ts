import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  desktopState,
  fakeUser as user,
  isKyara,
  isShell,
  launchKyaraPal,
  loginView,
  patchSettings,
  startLoggedIn,
  type KyaraPalRun
} from './harness';

test.describe('marché tentant avec 0 ◆', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-poor', 'Fauché', [{ characterId: 1, qty: 1 }], 0)],
      market: {
        prices: { 3: { median7d: 500, median30d: 500, sales7d: 40 }, 4: { median7d: 50, median30d: 50, sales7d: 40 } },
        listings: { 3: [{ id: 'cheap-3', price: 1 }], 4: [{ id: 'cheap-4', price: 1 }] }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test("n'achète rien même avec l'achat auto activé et des offres à 1 ◆", async () => {
    await patchSettings(ctx.shell, ctx.accountId, { masterEnabled: true, autoMarketEnabled: true, autoBuyMissingEnabled: true });
    await ctx.shell.waitForTimeout(20_000);
    expect(ctx.run.fake.writes.filter((w) => w.path.endsWith('/buy'))).toEqual([]);
  });
});

test.describe('vente automatique', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  const market = { median7d: 500, median30d: 500, sales7d: 40 };
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-seller', 'Vendeur', [{ characterId: 3, qty: 3 }, { characterId: 5, qty: 3 }])],
      market: {
        prices: { 3: market, 5: market },
        listings: { 3: [{ id: 'other-3', price: 520 }], 5: [{ id: 'other-5', price: 520 }] }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test('vend les doublons épiques au-dessus du plancher, garde un exemplaire et ne vend jamais de légendaire', async () => {
    await patchSettings(ctx.shell, ctx.accountId, { masterEnabled: true, askBeforeSellRarities: [] });
    const listings = () => ctx.run.fake.writes.filter((w) => w.method === 'POST' && w.path === '/api/market/listings');
    await expect.poll(() => listings().length, { timeout: 40_000 }).toBeGreaterThan(0);
    await ctx.shell.waitForTimeout(3_000);
    for (const l of listings()) {
      expect(l.body).toMatchObject({ characterId: 5, type: 'fixed' }); // never the legendary (id 3)
      expect((l.body as { price: number }).price).toBeGreaterThanOrEqual(350); // autoSellMedianFloorPct: 70 % of the 500 ◆ median
    }
    expect(listings().length).toBeLessThanOrEqual(2); // 3 copies owned, at least one kept
  });

  test("estime le lot d'un joueur avec les prix du moment", async () => {
    const { shell } = ctx;
    await shell.getByRole('tab', { name: 'Trading' }).click();
    await shell.getByRole('button', { name: 'Estimer un lot' }).click();
    const dialog = shell.getByRole('dialog', { name: 'Estimer un lot' });
    await dialog.getByLabel('Cartes du lot, une par ligne').fill('epsilon x2\nInconnue');
    await dialog.getByRole('button', { name: 'Ajouter au lot' }).click();
    await expect(dialog.getByText('1 carte introuvable : Inconnue.')).toBeVisible();
    await expect(dialog.getByText('1 000 ◆')).toBeVisible();
    await dialog.getByLabel('Prix demandé pour tout le lot').fill('700');
    await expect(dialog.getByText('Soit 70 % de la médiane totale.')).toBeVisible();
    await expect(dialog.getByText('Bonne affaire')).toBeVisible();
    if (process.env.KYARAPAL_SHOTS) await shell.screenshot({ path: `${process.env.KYARAPAL_SHOTS}/lot.png` });
    await dialog.getByLabel('Prix demandé pour tout le lot').fill('900');
    await expect(dialog.getByText('Trop cher')).toBeVisible();
    await dialog.getByRole('button', { name: 'Fermer' }).click();
  });
});

test.describe('échange entre deux comptes', () => {
  let run: KyaraPalRun;
  let shell: Page;
  const a = user('t-a', 'Alice', [{ characterId: 1, qty: 3 }]);
  const b = user('t-b', 'Bob', [{ characterId: 4, qty: 3 }]);

  test.beforeAll(async () => {
    run = await launchKyaraPal({
      users: [a, b],
      market: { prices: { 1: { median7d: 50, median30d: 50, sales7d: 40 }, 4: { median7d: 50, median30d: 50, sales7d: 40 } } }
    });
    shell = await run.pageWhere(isShell);
    const first = await run.pageWhere(isKyara);
    await loginView(first, a.token);
    await shell.evaluate(() => window.kyaraDesktop.createAccount('Compte B'));
    await expect.poll(() => run.app.windows().filter((p) => isKyara(p.url())).length, { timeout: 20_000 }).toBe(2);
    await loginView(run.app.windows().find((p) => isKyara(p.url()) && p !== first)!, b.token);
    await expect
      .poll(async () => (await desktopState(shell)).accounts.map((x) => x.dashboard?.me?.pseudo ?? '').sort((p, q) => p.localeCompare(q)), { timeout: 30_000 })
      .toEqual(['Alice', 'Bob']);
  });
  test.afterAll(async () => { await run?.stop(); });

  test('échange un doublon contre une carte manquante, 1 pour 1 et sans chakra', async () => {
    await shell.evaluate(() => window.kyaraDesktop.runAutoTrades());
    await expect.poll(() => run.fake.writes.some((w) => /\/accept$/.test(w.path)), { timeout: 30_000 }).toBe(true);
    const created = run.fake.writes.find((w) => w.path === '/api/trades')!;
    const accepted = run.fake.writes.find((w) => /\/accept$/.test(w.path))!;
    const [giver, taker] = created.by === 'Alice' ? [a, b] : [b, a];
    const trade = created.body as { toUserId: unknown; give: unknown; want: unknown };
    expect(trade.toUserId).toBe(taker.me.id);
    expect(trade.give).toEqual({ cards: [{ characterId: giver.collection[0].characterId, qty: 1 }], chakra: 0 });
    expect(trade.want).toEqual({ cards: [{ characterId: taker.collection[0].characterId, qty: 1 }], chakra: 0 });
    expect(accepted.by).toBe(taker.me.pseudo);
  });
});

test.describe('bonne affaire sur une carte déjà possédée', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  const bought = () => Boolean(ctx?.run.fake.writes.some((w) => w.path.endsWith('/deal-3/buy')));
  test.beforeAll(async () => {
    const seller = user('t-flip', 'Malin', [], 5_000);
    // After the purchase Kyara reports two copies, with the card under resale lock.
    seller.collection.push({
      characterId: 3,
      get qty() { return bought() ? 2 : 1; },
      get resaleLocked() { return bought(); }
    } as (typeof seller.collection)[number]);
    ctx = await startLoggedIn({
      users: [seller],
      market: {
        prices: { 3: { median7d: 300, median30d: 300, sales7d: 40 } },
        listings: { get 3() { return bought() ? [{ id: 'other-3', price: 320 }] : [{ id: 'deal-3', price: 100 }, { id: 'other-3', price: 320 }]; } }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test("met en vente l'exemplaire possédé, puis rachète le moins cher, et ne recycle rien", async () => {
    await patchSettings(ctx.shell, ctx.accountId, { masterEnabled: true, autoMarketEnabled: true });
    const listings = () => ctx.run.fake.writes.filter((w) => w.method === 'POST' && w.path === '/api/market/listings');
    await expect.poll(bought, { timeout: 60_000 }).toBe(true);
    await expect.poll(() => listings().length, { timeout: 20_000 }).toBe(1);
    expect(listings()[0].body).toMatchObject({ characterId: 3, type: 'fixed' });
    const order = ctx.run.fake.writes.map((w) => w.path);
    expect(order.indexOf('/api/market/listings')).toBeLessThan(order.findIndex((p) => p.endsWith('/deal-3/buy')));
    expect((listings()[0].body as { price: number }).price).toBeGreaterThan(200);
    expect(ctx.run.fake.writes.filter((w) => w.path.endsWith('/recycle'))).toEqual([]);

    // The purchase shows up in the Trading screen with what it cost.
    await ctx.shell.evaluate((id) => window.kyaraDesktop.updateAccount(id, { mode: 'silent' }), ctx.accountId);
    await ctx.shell.getByRole('tab', { name: 'Trading' }).click();
    await expect(ctx.shell.getByRole('row', { name: /Gamma/ })).toContainText(/100\s◆/);
    await ctx.shell.getByRole('switch', { name: 'Plusieurs trades risqués par jour' }).click();
    const stake = ctx.shell.getByRole('spinbutton', { name: 'Mise maximum par trade risqué' });
    await stake.fill('150');
    await stake.press('Enter');
    const rate = ctx.shell.getByRole('spinbutton', { name: 'Bénéfice minimum par trade risqué' });
    await expect(rate).toHaveValue('25');
    await rate.fill('30');
    await rate.press('Enter');
    await expect.poll(async () => (await desktopState(ctx.shell)).accounts[0].settings).toMatchObject({ tradingEnabled: true, tradingMaxStake: 150, tradingMinRate: 30 });
    if (process.env.KYARAPAL_SHOTS) await ctx.shell.screenshot({ path: `${process.env.KYARAPAL_SHOTS}/trading.png` });
  });
});

test.describe('carte sous-évaluée choisie sur Telegram', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  let isUnlocked = false;
  let investor: ReturnType<typeof user>;
  const buys = () => (ctx?.run.fake.writes ?? []).filter((w) => w.path.endsWith('/buy')).map((w) => w.path.split('/').at(-2));
  test.beforeAll(async () => {
    investor = user('t-invest', 'Investisseur', [{ characterId: 1, qty: 1 }], 5_000);
    investor.collection.push({
      characterId: 3,
      get qty() { return buys().length ? 1 : 0; },
      get resaleLocked() { return !isUnlocked; }
    } as (typeof investor.collection)[number]);
    ctx = await startLoggedIn({
      users: [investor],
      market: {
        prices: { 3: { median7d: 300, median30d: 300, sales7d: 40 } },
        listings: { get 3() { return [...(buys().length ? [] : [{ id: 'half-3', price: 100 }]), { id: 'other-3', price: 320 }]; } }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test("l'achète, la garde tant que Kyara la bloque, puis la met en vente même si c'est la seule", async () => {
    const { shell, run, accountId } = ctx;
    const last = (method: string) => run.fake.telegram.calls.filter((c) => c.method === method).at(-1)?.body as
      { text: string; reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } };
    const press = (text: RegExp, method = 'editMessageText') => run.fake.telegram.push({ callback_query: {
      id: 'q', from: { id: 77 }, message: { message_id: 1 }, data: last(method).reply_markup.inline_keyboard.flat().find((b) => text.test(b.text))!.callback_data
    } });
    const say = (text: string) => run.fake.telegram.push({ message: { date: Date.now() / 1_000, text, chat: { id: 77, type: 'private' } } });
    await patchSettings(shell, accountId, { masterEnabled: true, tradingEnabled: true });
    await shell.getByRole('tab', { name: 'À valider' }).click();
    await shell.getByRole('button', { name: 'Relier Telegram' }).click();
    const dialog = shell.getByRole('dialog', { name: 'Répondre du téléphone' });
    await dialog.getByLabel('Clé du bot').fill('123456:e2e-fake-token-not-a-real-one');
    await dialog.getByRole('button', { name: 'Continuer' }).click();
    say(`/start ${(await dialog.getByLabel(/ouvre ce lien/).inputValue()).split('start=')[1]}`);
    await expect(dialog).toContainText('Relié à @e2e_bot');

    say('/trading');
    await expect.poll(() => last('sendMessage')?.text).toContain('Trades risqués : allumés');
    press(/^Chercher des bonnes affaires/, 'sendMessage');
    await expect.poll(() => last('editMessageText')?.text, { timeout: 60_000 }).toMatch(/^1\soffre à moitié prix ou moins[^]*1\. Gamma, Légendaire\n100\s◆ au lieu de 300\s◆/);
    press(/Gamma/);
    await expect.poll(() => last('editMessageText').text).toMatch(/^Acheter Gamma/);
    expect(buys()).toEqual([]);
    press(/^Acheter/);
    await expect.poll(() => last('editMessageText').text, { timeout: 60_000 }).toMatch(/^Gamma achetée/);
    expect(buys()).toEqual(['half-3']);

    const listings = () => run.fake.writes.filter((w) => w.method === 'POST' && w.path === '/api/market/listings').map((w) => w.body);
    const cycle = () => shell.evaluate((id) => window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:run-cycle' }), accountId);
    await cycle();
    expect(listings()).toEqual([]);
    isUnlocked = true;
    await expect.poll(async () => { await cycle(); return listings(); }, { timeout: 60_000 }).toMatchObject([{ characterId: 3, type: 'fixed' }]);
    expect((listings()[0] as { price: number }).price).toBeGreaterThan(200);
    (investor.listings ??= []).push({ ...(listings()[0] as object), id: 'mine-3', status: 'active', character: { id: 3, name: 'Gamma', rarity: 'L' } });
    await cycle();
    await expect.poll(() => last('sendMessage').text, { timeout: 20_000 }).toMatch(/Gamma est en vente à/);
    expect(run.fake.writes.filter((w) => w.path.endsWith('/recycle'))).toEqual([]);
  });
});

test.describe('objectif : finir une série', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  const buys = () => (ctx?.run.fake.writes ?? []).filter((w) => w.path.endsWith('/buy')).map((w) => w.path.split('/').at(-2));
  test.beforeAll(async () => {
    const player = user('t-goal', 'Collectionneur', [{ characterId: 1, qty: 1 }, { characterId: 2, qty: 1 }, { characterId: 3, qty: 1 }], 5_000);
    player.collection.push({ characterId: 4, get qty() { return buys().includes('fair-4') ? 1 : 0; } });
    const price = (median: number) => ({ median7d: median, median30d: median, sales7d: 40 });
    ctx = await startLoggedIn({
      users: [player],
      market: {
        prices: { 3: price(500), 4: price(50), 5: price(100) },
        listings: { 3: [{ id: 'flip-3', price: 100 }], 4: [{ id: 'fair-4', price: 52 }], 5: [{ id: 'dear-5', price: 200 }] }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test("n'achète que les cartes de la série à un prix normal et montre l'avancement", async () => {
    await ctx.shell.getByRole('tab', { name: 'Objectifs' }).click();
    await ctx.shell.getByRole('button', { name: 'Choisir : Saga' }).click();
    await expect(ctx.shell.getByText('3 cartes sur 5')).toBeVisible({ timeout: 20_000 });
    await patchSettings(ctx.shell, ctx.accountId, { masterEnabled: true, autoMarketEnabled: true, autoBuyMissingEnabled: true });
    await expect.poll(buys, { timeout: 60_000 }).toEqual(['fair-4']);
    await ctx.shell.waitForTimeout(12_000); // two more market scans: neither the resale nor the overpriced card
    expect(buys()).toEqual(['fair-4']);
    await ctx.shell.evaluate((id) => window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' }), ctx.accountId);
    await expect(ctx.shell.getByText('4 cartes sur 5')).toBeVisible({ timeout: 20_000 });

    await ctx.shell.getByRole('button', { name: "Arrêter l'objectif" }).click();
    await expect(ctx.shell.getByRole('heading', { name: 'Choisis un objectif' })).toBeVisible();
    await expect.poll(async () => (await desktopState(ctx.shell)).accounts[0].settings).toMatchObject({ goal: null, autoMarketEnabled: true, autoBuyMissingEnabled: true });
  });
});

test.describe('à valider', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  const writes = (path: string) => ctx.run.fake.writes.filter((w) => w.method === 'POST' && w.path.endsWith(path));
  test.beforeAll(async () => {
    const price = (median: number) => ({ median7d: median, median30d: median, sales7d: 40 });
    ctx = await startLoggedIn({
      users: [user('t-ask', 'Prudent', [{ characterId: 1, qty: 1 }, { characterId: 5, qty: 2 }], 5_000)],
      market: {
        prices: { 4: price(50), 5: price(500) },
        listings: { 4: [{ id: 'ask-4', price: 52 }], 5: [{ id: 'other-5', price: 520 }] }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test("attend l'accord avant de vendre et d'acheter", async () => {
    const { shell, accountId } = ctx;
    await shell.getByRole('tab', { name: 'À valider' }).click();
    // Epics, legendaries and mythics are protected from the start.
    for (const name of ['Légendaire', 'Mythique']) await shell.getByRole('group', { name: 'Me demander avant de vendre' }).getByRole('checkbox', { name }).click();
    const above = shell.getByRole('spinbutton', { name: "Me demander avant d'acheter à plus de" });
    await above.fill('10');
    await above.press('Enter');
    await expect.poll(async () => (await desktopState(shell)).accounts[0].settings).toMatchObject({ askBeforeSellRarities: ['E'], askBeforeBuyAbove: 10 });
    await patchSettings(shell, accountId, { masterEnabled: true, goal: { kind: 'series', series: 'Saga' } });

    const sell = shell.getByRole('row').filter({ hasText: 'Vendre à' });
    const buy = shell.getByRole('row').filter({ hasText: 'Acheter à 52 ◆' });
    await expect(sell).toBeVisible({ timeout: 60_000 });
    await expect(buy).toBeVisible({ timeout: 60_000 });
    await expect(shell.getByRole('tab', { name: 'À valider' })).toContainText('2');
    expect([...writes('/market/listings'), ...writes('/buy')]).toEqual([]);

    await buy.getByRole('button', { name: /^Accepter :/ }).click();
    await expect.poll(() => writes('/buy').map((w) => w.path), { timeout: 20_000 }).toEqual(['/api/market/listings/ask-4/buy']);
    await sell.getByRole('button', { name: /^Accepter :/ }).click();
    await expect(shell.getByText(/^Vente acceptée jusqu'au/)).toBeVisible();
    await shell.evaluate((id) => window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:run-cycle' }), accountId);
    await expect.poll(() => writes('/market/listings').map((w) => w.body), { timeout: 40_000 }).toMatchObject([{ characterId: 5 }]);
  });

  test('envoie la demande au téléphone relié et obéit à sa réponse', async () => {
    const { shell, run, accountId } = ctx;
    const calls = (method: string) => run.fake.telegram.calls.filter((c) => c.method === method).map((c) => c.body);
    await shell.getByRole('tab', { name: 'À valider' }).click();
    await shell.getByRole('button', { name: 'Relier Telegram' }).click();
    const dialog = shell.getByRole('dialog', { name: 'Répondre du téléphone' });
    await dialog.getByLabel('Clé du bot').fill('123456:e2e-fake-token-not-a-real-one');
    await dialog.getByRole('button', { name: 'Continuer' }).click();
    await expect(dialog.getByRole('img', { name: /@e2e_bot/ })).toBeVisible();
    const link = await dialog.getByLabel(/ouvre ce lien/).inputValue();

    const from = (id: number, text: string) => ({ message: { date: Date.now() / 1_000, text, chat: { id, type: 'private' } } });
    run.fake.telegram.push(from(666, '/start wrong'));
    run.fake.telegram.push(from(77, `/start ${link.split('start=')[1]}`));
    await expect(dialog).toContainText('Relié à @e2e_bot');
    await shell.keyboard.press('Escape');

    // The answer given in the previous test is withdrawn, so the pilot asks again.
    await shell.getByRole('button', { name: 'Annuler la réponse : Epsilon' }).click();
    await shell.evaluate((id) => window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:run-cycle' }), accountId);
    const request = () => calls('sendMessage').find((b) => String(b.text).includes('Epsilon, Épique')) as
      { chat_id: number; reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } } | undefined;
    await expect.poll(request, { timeout: 60_000 }).toMatchObject({ chat_id: 77 });

    const refuse = request()!.reply_markup.inline_keyboard[0].find((b) => b.text === 'Refuser')!;
    run.fake.telegram.push({ callback_query: { id: 'q1', from: { id: 77 }, data: refuse.callback_data } });
    await expect(shell.getByText(/^Ni vendue ni recyclée jusqu'au/)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => calls('editMessageText').map((b) => b.text)).toContainEqual(expect.stringMatching(/Refusé\.$/));

    run.fake.telegram.push(from(77, 'epsilon'));
    await expect.poll(() => calls('sendMessage').at(-1)?.text).toMatch(/^Epsilon, Épique[^]*exemplaire/);
    const card = calls('sendMessage').at(-1) as { reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } };
    run.fake.telegram.push({ callback_query: { id: 'q2', from: { id: 77 }, message: { message_id: 1 }, data: card.reply_markup.inline_keyboard[0].find((b) => b.text === 'Protéger')!.callback_data } });
    await expect.poll(async () => (await desktopState(shell)).accounts[0].pinnedCards, { timeout: 20_000 }).toEqual([5]);

    run.fake.telegram.push(from(77, '/pause'));
    await expect.poll(async () => (await desktopState(shell)).accounts[0].settings.masterEnabled).toBe(false);
    expect(calls('sendMessage').every((b) => b.chat_id === 77)).toBe(true);
    // The key never reaches the window, and the profile only holds it encrypted.
    expect(JSON.stringify(await desktopState(shell))).not.toContain('e2e-fake-token');
    expect(fs.readFileSync(path.join(run.profileDir, 'userData', 'telegram.json'), 'utf8')).not.toContain('e2e-fake-token');
  });

  test("résume ce qui s'est passé pendant l'absence, jusqu'à sa fermeture", async () => {
    const { shell } = ctx;
    const summary = shell.getByRole('region', { name: 'Pendant ton absence' });
    await expect(summary).toHaveCount(0);
    await shell.evaluate(() => localStorage.setItem('kyarapal-last-visit', JSON.stringify({ at: Date.now() - 2 * 3_600_000, accounts: {} })));
    await shell.reload();
    await shell.getByRole('tab', { name: 'Comptes' }).hover();
    await expect(summary).toContainText(/1\scarte achetée pour 52\s◆/);
    await summary.getByRole('button', { name: 'Fermer le résumé' }).click();
    await expect(summary).toHaveCount(0);
    await shell.reload();
    await shell.getByRole('tab', { name: 'Comptes' }).hover();
    await expect(shell.getByRole('button', { name: 'Ajouter un compte' })).toBeVisible();
    await expect(summary).toHaveCount(0);
  });
});

test.describe('fiche carte', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-sheet', 'Fiche', [{ characterId: 5, qty: 3 }], 500)],
      market: { prices: { 5: { median7d: 500, median30d: 500, sales7d: 40 } }, listings: { 5: [{ id: 'other-5', price: 520 }] } }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test('protège, vend au prix choisi et ajoute aux envies depuis la collection', async () => {
    const { shell, run } = ctx;
    const account = async () => (await desktopState(shell)).accounts[0];
    await expect.poll(async () => (await account()).dashboard?.duplicates?.find((d) => d?.characterId === 5)?.spare, { timeout: 20_000 }).toBe(2);
    await shell.getByRole('tab', { name: 'Collection' }).click();
    await shell.getByRole('button', { name: /Epsilon/ }).click();
    const sheet = shell.getByRole('dialog', { name: 'Epsilon' });
    await expect(sheet).toContainText(/3\sexemplaires/);

    await sheet.getByRole('button', { name: /^Protéger/ }).click();
    await expect(sheet.getByRole('button', { name: /^Vendre/ })).toHaveCount(0);
    expect((await account()).pinnedCards).toEqual([5]);
    await sheet.getByRole('button', { name: /^Ne plus protéger/ }).click();

    await sheet.getByRole('button', { name: /^Vendre/ }).click();
    await sheet.getByLabel('Prix de vente').fill('100');
    await expect(sheet).toContainText("C'est bien moins que son prix habituel");
    await sheet.getByLabel('Prix de vente').fill('480');
    await sheet.getByRole('button', { name: 'Mettre en vente' }).click();
    await expect(sheet).toContainText(/Mise en vente à 480\s◆/);
    expect(run.fake.writes.filter((w) => w.path === '/api/market/listings').map((w) => w.body)).toMatchObject([{ characterId: 5, type: 'fixed', price: 480 }]);
    await shell.keyboard.press('Escape');

    await shell.getByRole('button', { name: /Gamma/ }).click();
    const missing = shell.getByRole('dialog', { name: 'Gamma' });
    await missing.getByRole('button', { name: /^Ajouter aux envies/ }).click();
    await missing.getByLabel('Budget maximum').fill('250');
    await missing.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(missing.getByRole('button', { name: /^Retirer des envies/ })).toBeVisible();
    expect((await account()).wishlist).toMatchObject([{ characterId: 3, name: 'Gamma', rarity: 'L', series: 'Saga', budgetChakra: 250, autoBuy: false }]);
  });
});

test.describe('agenda', () => {
  let ctx: Awaited<ReturnType<typeof startLoggedIn>>;
  test.beforeAll(async () => {
    const soon = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    const player = user('t-agenda', 'Agenda', [{ characterId: 5, qty: 3 }], 500);
    ctx = await startLoggedIn({
      users: [{
        ...player,
        me: { ...player.me, freePacks: 4, freePacksMax: 10, nextFreeAt: soon(30) },
        listings: [{ id: 'mine-5', characterId: 5, character: { id: 5, name: 'Epsilon', rarity: 'E' }, type: 'fixed', price: 480, status: 'active', endsAt: soon(50) }]
      }],
      arcade: { enabled: true, balance: 10, today: 24, dayCap: 60, week: 40, weekCap: 300 }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test('annonce le prochain booster, la fin des annonces et la remise à zéro des tickets', async () => {
    const { shell } = ctx;
    await shell.getByRole('tab', { name: 'Agenda' }).click();
    const items = shell.getByRole('listitem');
    await expect(items).toHaveCount(3, { timeout: 20_000 });
    await expect(items.filter({ hasText: 'Booster gratuit' })).toContainText('4 sur 10 en réserve');
    await expect(items.filter({ hasText: 'Remise à zéro' })).toContainText('Encore 36 à gagner');
    await shell.getByRole('button', { name: 'Annonces' }).click();
    await expect(items).toHaveCount(1);
    await items.getByRole('button', { name: 'Epsilon' }).click();
    await expect(shell.getByRole('dialog', { name: 'Epsilon' })).toBeVisible();
  });
});
