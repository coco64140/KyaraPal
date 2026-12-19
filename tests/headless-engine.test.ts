import vm from 'node:vm';
import * as esbuild from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeKyara, type FakeKyara } from '../desktop/e2e/fake-kyara';
import type { TestStorage } from './chrome';

/**
 * Runs the headless engine bundle in an empty vm context (JS builtins only, like QuickJS) that only gets the
 * native API of the Android host, against the local fake kyara.games used by the desktop E2E tests.
 */
let code = '';
let fake: FakeKyara;
const users = [
  {
    token: 't-headless',
    me: { id: 'u-headless', pseudo: 'Sans Page', discord: { id: 'h', username: 'Sans Page' }, chakra: 0, freePacks: 2, pity: 12 },
    collection: [{ characterId: 5, qty: 3 }, { characterId: 1, qty: 1 }]
  }
];

beforeAll(async () => {
  const out = await esbuild.build({ entryPoints: ['src/engine/headless.ts'], bundle: true, format: 'iife', globalName: 'KyaraEngine', write: false, platform: 'neutral' });
  code = out.outputFiles[0].text;
  const market = { median7d: 500, median30d: 500, sales7d: 40 };
  fake = await startFakeKyara({ users, market: { prices: { 5: market }, listings: { 5: [{ id: 'other-5', price: 520 }] } }, wishlistOdds: { std: { count: 0, chance: 0 }, envies: { count: 1, chance: 0.002 } }, packs: [{ id: 'std', name: 'Standard', price: 0, usesFreePacks: true }, { id: 'envies', name: 'Envies', price: 0, usesFreePacks: true }] });
}, 60_000);
afterAll(async () => { await fake?.close(); });

/** Same string-only native API as the Android QuickJS host (src/engine/native-host.ts). */
function makeHost(settings: Record<string, unknown>, token: string | null) {
  const areas: Record<string, Record<string, unknown>> = { local: { settings }, session: {} };
  const store = areas.local as TestStorage;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  const messages: unknown[] = [];
  const sandbox: { __kmHost?: { resolveFetch: (id: number, json: string) => void; fireTimer: (id: number) => void }; [key: string]: unknown } = {};
  const host = () => sandbox.__kmHost!;
  sandbox.__kmNative = {
    storageGet: (area: string) => JSON.stringify(areas[area] ?? {}),
    storageSet: (area: string, json: string) => Object.assign(areas[area], JSON.parse(json)),
    storageRemove: (area: string, json: string) => { for (const k of JSON.parse(json)) delete areas[area][k]; },
    auth: () => JSON.stringify({ token, deviceId: 'dev-headless' }),
    fetch: (id: number, url: string, initJson: string) => {
      const init = JSON.parse(initJson);
      const target = new URL(url);
      void fetch(new URL(target.pathname + target.search, fake.origin), { method: init.method, headers: init.headers, body: init.body ?? undefined })
        .then(async (r) => ({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() }))
        .catch((e) => ({ error: String(e) }))
        .then((res) => host().resolveFetch(id, JSON.stringify(res)));
    },
    setTimer: (id: number, ms: number) => { timers.set(id, setTimeout(() => { timers.delete(id); host().fireTimer(id); }, ms)); },
    clearTimer: (id: number) => { clearTimeout(timers.get(id)); timers.delete(id); },
    sendMessage: (json: string) => messages.push(JSON.parse(json)),
    log: () => {}
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { engine: sandbox.KyaraEngine as { runCycle: (m?: boolean) => Promise<{ ok?: boolean } | undefined>; refresh: () => Promise<unknown> }, store, messages };
}

describe('headless engine', () => {
  it('reports a logged-out account without a token', async () => {
    const { engine, store } = makeHost({ masterEnabled: false }, null);
    await engine.refresh();
    expect(store.kmDashboard?.authenticated).toBe(false);
  });

  it('syncs the account, then runs a full automation cycle without any page', async () => {
    const { engine, store } = makeHost({ masterEnabled: true, autoBoosterEnabled: true }, 't-headless');
    await engine.refresh();
    expect(store.kmDashboard?.authenticated).toBe(true);
    expect(store.kmDashboard?.me?.pseudo).toBe('Sans Page');
    const res = await engine.runCycle(true);
    expect(res?.ok).not.toBe(false);
    // Boosters go through the API (no page to animate), never through a /jouer view.
    expect(fake.writes.map((w) => w.path)).toContain('/api/packs/std/open-many');
    const listings = fake.writes.filter((w) => w.path === '/api/market/listings');
    expect(listings.length).toBeGreaterThan(0);
    expect(listings.every((w) => { const b = w.body as { characterId: number; price: number }; return b.characterId === 5 && b.price >= 350; })).toBe(true);
    const errors = (store.kmJournal || []).filter((e) => e.kind === 'error' || e.type === 'error');
    expect(errors).toEqual([]);
  }, 60_000);

  it('opens the pack Kyara says holds the hearted cards, even when another one has more new cards', async () => {
    const { engine, store } = makeHost({ masterEnabled: true, autoBoosterEnabled: true, autoOpenMode: 'wishlist' }, 't-headless');
    Object.assign(store, {
      kmPackPoolsCache: { at: Date.now(), pools: { std: [2, 4], envies: [1, 3] } }
    });
    const before = fake.writes.length;
    await engine.runCycle(true);
    expect(store.kmDashboard?.boosters?.all?.map((p) => [p.packId, p.wishlistCards])).toEqual([['std', 0], ['envies', 1]]);
    expect(fake.writes.slice(before).map((w) => w.path).filter((p) => p.startsWith('/api/packs/'))).toEqual(['/api/packs/envies/open-many']);
  }, 60_000);
});
