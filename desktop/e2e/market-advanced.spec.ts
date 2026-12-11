import { expect, test } from '@playwright/test';
import { accountCommand, fakeUser as user, patchSettings, startLoggedIn } from './harness';

type Ctx = Awaited<ReturnType<typeof startLoggedIn>>;

test.describe("ordres d'achat", () => {
  let ctx: Ctx;
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-orders', 'Acheteur', [{ characterId: 1, qty: 1 }], 300)],
      market: {
        prices: { 4: { median7d: 50, median30d: 50, sales7d: 30 } },
        listings: { 4: [{ id: 'fx-4', price: 40 }] },
        buyOrders: { 4: [{ id: 'bo-4', price: 30 }] }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });
  const orders = () => ctx.run.fake.writes.filter((w) => w.method === 'POST' && w.path === '/api/market/buy-orders');

  test("propose des offres sous l'offre la plus basse, jamais pour une carte possédée", async () => {
    const res = await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:scan-buy-orders' });
    expect(res.ok).toBe(true);
    expect((res.opportunities ?? []).some((o) => o.characterId === 1)).toBe(false);
    const delta = res.opportunities?.find((o) => o.characterId === 4);
    expect(delta).toBeTruthy();
    expect(delta?.suggestedBid).toBeLessThan(40);
    expect(delta?.suggestedBid).toBeGreaterThan(30);
    expect(orders()).toEqual([]);
  });

  test('refuse un ordre qui entamerait la réserve de chakra, place celui qui la respecte', async () => {
    const refused = await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:place-buy-order', characterId: 4, price: 150 });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain('Réserve');
    expect(orders()).toEqual([]);

    const placed = await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:place-buy-order', characterId: 4, price: 35 });
    expect(placed.ok).toBe(true);
    expect(orders().map((w) => w.body)).toEqual([{ characterId: 4, price: 35, qty: 1 }]);
  });

  test("n'envoie rien en mode simulation", async () => {
    await patchSettings(ctx.shell, ctx.accountId, { dryRun: true });
    const before = orders().length;
    const res = await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:place-buy-order', characterId: 4, price: 20 });
    expect(res.ok).toBe(true);
    expect(orders()).toHaveLength(before);
  });
});

test.describe('achat groupé et enchères', () => {
  let ctx: Ctx;
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-batch', 'Collectionneur', [{ characterId: 1, qty: 1 }], 1_000)],
      market: {
        listings: {
          1: [{ id: 'fx-1', price: 5 }],
          2: [{ id: 'fx-2', price: 10 }],
          4: [{ id: 'fx-4', price: 30 }, { id: 'fx-4b', price: 45 }],
          5: [{ id: 'auc-5', price: 40, type: 'auction', buyoutPrice: 900 }]
        }
      }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });
  const buys = () => ctx.run.fake.writes.filter((w) => w.method === 'POST' && /^\/api\/market\/listings\/[^/]+\/buy$/.test(w.path));

  test('achète la carte manquante la moins chère sous le prix max, une seule fois, jamais une carte possédée', async () => {
    const res = await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:execute-batch-buy', rarity: 'C', maxUnitPrice: 50, qty: 5 });
    expect(res.ok ?? true).toBe(true);
    expect(buys().map((w) => w.path)).toEqual(['/api/market/listings/fx-4/buy']);
  });

  test('renaissance : achète seulement les raretés visées', async () => {
    await patchSettings(ctx.shell, ctx.accountId, { renaissanceTargetRarities: ['R'] });
    const before = buys().length;
    await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:execute-batch-buy', rarity: 'RENAISSANCE', maxUnitPrice: 50, qty: 5 });
    expect(buys().slice(before).map((w) => w.path)).toEqual(['/api/market/listings/fx-2/buy']);
  });

  test("n'achète jamais une enchère, même sous le prix max affiché", async () => {
    const before = buys().length;
    await accountCommand(ctx.shell, ctx.accountId, { type: 'km:cmd:execute-batch-buy', rarity: 'E', maxUnitPrice: 1_000, qty: 5 });
    expect(buys()).toHaveLength(before);
  });
});

test.describe('salle de jeux', () => {
  let ctx: Ctx;
  test.beforeAll(async () => {
    ctx = await startLoggedIn({
      users: [user('t-games', 'Joueur', [{ characterId: 1, qty: 1 }])],
      arcade: { enabled: true, balance: 0, today: 60, dayCap: 60, week: 120, weekCap: 300, lots: [] }
    });
  });
  test.afterAll(async () => { await ctx?.run.stop(); });

  test('ne joue pas quand la limite du jour est atteinte et referme la vue des jeux', async () => {
    await patchSettings(ctx.shell, ctx.accountId, { masterEnabled: true, autoGamesEnabled: true, autoGamesDedicatedTab: true });
    await ctx.shell.waitForTimeout(15_000);
    expect(ctx.run.fake.writes.filter((w) => w.path.startsWith('/api/play/'))).toEqual([]);
    await expect
      .poll(() => ctx.run.app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => w.getURL().includes('/jouer'))), { timeout: 20_000 })
      .toBe(false);
  });
});
