import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeUser {
  /** Session token the spec puts in the page's localStorage (`kyara_token`). */
  token: string;
  me: { id: string; pseudo: string; discord: { id: string; username: string }; chakra?: number; freePacks?: number; freePacksMax?: number; nextFreeAt?: string };
  collection: Array<{ characterId: number; qty: number }>;
  /** The user's own listings: GET /me/market. */
  listings?: Array<Record<string, unknown>>;
}

export interface FakeMarket {
  /** GET /market/prices/:id */
  prices?: Record<number, { median7d: number; median30d: number; sales7d: number }>;
  /** Other players' offers per card: GET /market/listings (?characterId, ?rarity, ?type) and /market/listings/:id. */
  listings?: Record<number, Array<{ id: string; price: number; type?: 'fixed' | 'auction'; buyoutPrice?: number }>>;
  /** Other players' buy orders per card: GET /market/buy-orders?characterId=:id */
  buyOrders?: Record<number, Array<{ id: string; price: number }>>;
}

export interface FakeScenario {
  users: FakeUser[];
  market?: FakeMarket;
  /** GET /play/arcade for every user (absent: 404). */
  arcade?: Record<string, unknown>;
  /** GET /packs for every user (absent: none). */
  packs?: unknown[];
  /** GET /me/wishlist/odds, per pack id (absent: 404). */
  wishlistOdds?: Record<string, { count: number; chance: number }>;
  /** Set while the app runs: every API call then answers 500. */
  down?: boolean;
}

export interface FakeWrite {
  method: string;
  path: string;
  /** Pseudo of the logged-in user who sent it. */
  by: string;
  body: unknown;
}

export interface FakeKyara {
  origin: string;
  /** Every request as "METHOD /path?query". */
  requests: string[];
  /** Every request that would change server state (anything but GET/HEAD), with its sender and body. */
  writes: FakeWrite[];
  /** What the app's bot sent to Telegram, and a way to send it updates. */
  telegram: { calls: Array<{ method: string; body: Record<string, unknown> }>; push: (update: Record<string, unknown>) => void };
  close: () => Promise<void>;
}

export const E2E_USER: FakeUser = {
  token: 'e2e-token',
  me: { id: 'u-4242', pseudo: 'Testeur E2E', discord: { id: '1', username: 'testeur-e2e' } },
  collection: [{ characterId: 1, qty: 3 }, { characterId: 2, qty: 1 }]
};
export const E2E_TOKEN = E2E_USER.token;

export const CATALOG = [
  { id: 1, name: 'Alpha', rarity: 'C', series: 'Saga' },
  { id: 2, name: 'Beta', rarity: 'R', series: 'Saga' },
  { id: 3, name: 'Gamma', rarity: 'L', series: 'Saga' },
  { id: 4, name: 'Delta', rarity: 'C', series: 'Saga' },
  { id: 5, name: 'Epsilon', rarity: 'E', series: 'Saga' }
];

/** Every listing as the API returns it, with its card. */
function allListings(market: FakeMarket) {
  return Object.entries(market.listings ?? {}).flatMap(([cid, list]) => {
    const card = CATALOG.find((c) => c.id === Number(cid));
    return list.map((l) => ({ type: 'fixed', ...l, characterId: Number(cid), character: card, qty: 1, status: 'active' }));
  });
}

function readRoute(user: FakeUser | null, url: URL, scenario: FakeScenario): unknown {
  const market = scenario.market ?? {};
  const p = url.pathname;
  const id = Number(url.searchParams.get('characterId') ?? p.split('/').pop());
  if (p === '/api/characters') return CATALOG;
  if (p === '/api/packs') return scenario.packs ?? [];
  if (p.startsWith('/api/market/prices/')) return market.prices?.[id] ?? null;
  if (p === '/api/market/listings') {
    const q = url.searchParams;
    const items = allListings(market).filter(
      (l) =>
        (!q.has('characterId') || l.characterId === id) &&
        (!q.has('rarity') || l.character?.rarity === q.get('rarity')) &&
        (!q.has('type') || l.type === q.get('type'))
    );
    return { items };
  }
  if (p.startsWith('/api/market/listings/')) return allListings(market).find((l) => l.id === decodeURIComponent(p.split('/').pop()!)) ?? null;
  if (p === '/api/market/buy-orders') return market.buyOrders?.[id] ?? [];
  if (p === '/api/play/arcade') return scenario.arcade ?? null;
  if (p === '/api/fair-play/prices' || p === '/api/me/collection/prices') {
    if (p.startsWith('/api/me/') && !user) return null;
    const ids = (url.searchParams.get('ids') ?? '').split(',').map(Number);
    return { prices: Object.fromEntries(ids.filter((i) => market.prices?.[i]).map((i) => [i, market.prices![i]])) };
  }
  if (!user) return null;
  if (p === '/api/me/bootstrap') return { me: user.me, packs: null, progress: null };
  if (p === '/api/me/wishlist/odds') return scenario.wishlistOdds ?? null;
  if (p === '/api/me/collection') return user.collection;
  if (p === '/api/me/market') return { listings: user.listings ?? [] };
  return null;
}

/** Accepted writes answer like Kyara; anything else is refused. All are recorded by the caller. */
function writeRoute(path: string, seq: number): { status: number; body: unknown } {
  if (path === '/api/market/listings') return { status: 201, body: { id: `listing-${seq}`, createdAt: new Date().toISOString() } };
  if (path === '/api/trades') return { status: 201, body: { trade: { id: `trade-${seq}` } } };
  if (/^\/api\/trades\/[^/]+\/accept$/.test(path)) return { status: 200, body: { ok: true } };
  if (path === '/api/market/buy-orders') return { status: 201, body: { id: `order-${seq}` } };
  if (/^\/api\/market\/listings\/[^/]+\/buy$/.test(path)) return { status: 200, body: { ok: true } };
  if (/^\/api\/packs\/[^/]+\/open(-many)?$/.test(path)) return { status: 200, body: { cards: [{ characterId: 1, rarity: 'C', isNew: false }] } };
  return { status: 403, body: { error: 'refused by fake' } };
}

/**
 * Minimal stand-in for kyara.games: an HTML shell for every page and a JSON API. Each request is
 * answered for the user whose token it carries; per-user routes answer 401 without a known token.
 */
export async function startFakeKyara(scenario: FakeScenario = { users: [E2E_USER] }): Promise<FakeKyara> {
  const requests: string[] = [];
  const writes: FakeWrite[] = [];
  const telegramCalls: FakeKyara['telegram']['calls'] = [];
  const updates: Array<Record<string, unknown> & { update_id: number }> = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fake');
    requests.push(`${req.method} ${url.pathname}${url.search}`);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith('/telegram/')) {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const method = url.pathname.split('/').pop()!;
        const body = JSON.parse(raw) as Record<string, unknown>;
        if (method === 'getUpdates') {
          setTimeout(() => json(200, { ok: true, result: updates.filter((u) => u.update_id >= Number(body.offset)) }), 100);
          return;
        }
        telegramCalls.push({ method, body });
        json(200, { ok: true, result: method === 'getMe' ? { username: 'e2e_bot' } : { message_id: telegramCalls.length } });
      });
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Fake Kyara</title></head><body><main id="fake-kyara">fake kyara</main></body></html>');
      return;
    }
    if (scenario.down) return json(500, { error: 'down' });
    const user = scenario.users.find((u) => req.headers.authorization === `Bearer ${u.token}`) ?? null;
    const isPublic = !url.pathname.startsWith('/api/me/') && !url.pathname.startsWith('/api/play/');
    if (!isPublic && !user) return json(401, { error: 'unauthorized' });

    if (req.method === 'GET' || req.method === 'HEAD') {
      const body = readRoute(user, url, scenario);
      return body === null ? json(404, { error: 'not found' }) : json(200, body);
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body: unknown = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
      writes.push({ method: req.method || '', path: url.pathname, by: user?.me.pseudo ?? 'anonyme', body });
      const out = writeRoute(url.pathname, writes.length);
      json(out.status, out.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    writes,
    telegram: { calls: telegramCalls, push: (update) => { updates.push({ update_id: updates.length + 1, ...update }); } },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}
