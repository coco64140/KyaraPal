import { expect, test, type Page } from '@playwright/test';
import type { FakeUser } from './fake-kyara';
import type { PriceHistoryResult } from '../src/renderer/PriceHistoryPanel';
import { desktopState, isKyara, isShell, launchKyaraPal, loginView, type KyaraPalRun } from './harness';

const trader: FakeUser = {
  token: 't-prices',
  me: { id: 'u-prices', pseudo: 'Cote', discord: { id: 'p', username: 'Cote' }, chakra: 0 },
  collection: [{ characterId: 5, qty: 1 }]
};

let run: KyaraPalRun;
let shell: Page;
test.beforeAll(async () => {
  run = await launchKyaraPal({
    users: [trader],
    market: { prices: { 5: { median7d: 500, median30d: 480, sales7d: 40 } }, listings: { 5: [{ id: 'l-5', price: 470 }] } }
  });
  shell = await run.pageWhere(isShell);
  await loginView(await run.pageWhere(isKyara), trader.token);
  await expect.poll(async () => (await desktopState(shell)).accounts[0].dashboard?.authenticated, { timeout: 20_000 }).toBe(true);
});
test.afterAll(async () => { await run?.stop(); });

const call = <T>(fn: string, ...args: unknown[]) =>
  shell.evaluate(([f, a]) => (window.kyaraDesktop as unknown as Record<string, (...args: unknown[]) => unknown>)[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>;

test('enregistre les prix relevés par le moteur dans l’historique local', async () => {
  await expect
    .poll(async () => (await call<PriceHistoryResult>('getPriceHistory', 5, 30)).points.length, { timeout: 30_000 })
    .toBeGreaterThan(0);
  const { available, points } = await call<PriceHistoryResult>('getPriceHistory', 5, 30);
  expect(available).toBe(true);
  expect(points[0].median7d).toBe(500);
});

test('enregistre, relit et supprime une alerte de prix, et refuse un seuil invalide', async () => {
  expect(await call('setPriceAlert', { characterId: 5, name: 'Epsilon', below: 300 })).toMatchObject({ characterId: 5, below: 300, above: null });
  expect((await call<PriceHistoryResult>('getPriceHistory', 5, 30)).alert).toMatchObject({ below: 300 });
  await expect(call('setPriceAlert', { characterId: 5, name: 'Epsilon', below: -4 })).rejects.toThrow();
  await expect(call('setPriceAlert', { characterId: 0, name: 'x', below: 10 })).rejects.toThrow();
  expect(await call('setPriceAlert', { characterId: 5, name: 'Epsilon', below: null, above: null })).toBeNull();
  expect((await desktopState(shell)).config?.priceAlerts ?? []).toEqual([]);
});
