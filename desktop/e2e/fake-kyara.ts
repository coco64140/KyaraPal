import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** Token the specs put in the page's localStorage (`kyara_token`) to play a logged-in user. */
export const E2E_TOKEN = 'e2e-token';
export const E2E_USER = { id: 4242, pseudo: 'Testeur E2E', discord: { id: '1', username: 'testeur-e2e' } };

export interface FakeKyara {
  origin: string;
  /** Every request as "METHOD /path?query". */
  requests: string[];
  /** Requests that would change server state (anything but GET/HEAD). */
  writes: () => string[];
  close: () => Promise<void>;
}

const CATALOG = [
  { id: 1, name: 'Alpha', rarity: 'common' },
  { id: 2, name: 'Beta', rarity: 'rare' },
  { id: 3, name: 'Gamma', rarity: 'legendary' }
];

/** Read-only data for the logged-in user; null means 404. */
function loggedInRoute(pathname: string): unknown {
  switch (pathname) {
    case '/api/me/bootstrap':
      return { me: E2E_USER, packs: null, progress: null };
    case '/api/me/collection':
      return [{ characterId: 1, qty: 3 }, { characterId: 2, qty: 1 }];
    case '/api/me/market':
      return { listings: [] };
    case '/api/characters':
      return CATALOG;
    case '/api/packs':
      return [];
    default:
      return null;
  }
}

/**
 * Minimal stand-in for kyara.games: an HTML shell for every page; the API answers as a
 * logged-in user when the request carries E2E_TOKEN (per-user routes answer 401 without it). Writes are refused and recorded.
 */
export async function startFakeKyara(): Promise<FakeKyara> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://fake');
    requests.push(`${req.method} ${url.pathname}${url.search}`);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (!url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Fake Kyara</title></head><body><main id="fake-kyara">fake kyara</main></body></html>');
      return;
    }
    const isPublic = !url.pathname.startsWith('/api/me/') && !url.pathname.startsWith('/api/play/');
    if (!isPublic && req.headers.authorization !== `Bearer ${E2E_TOKEN}`) return json(401, { error: 'unauthorized' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(403, { error: 'read-only fake' });
    const body = loggedInRoute(url.pathname);
    return body === null ? json(404, { error: 'not found' }) : json(200, body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    writes: () => requests.filter((r) => !r.startsWith('GET ') && !r.startsWith('HEAD ')),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}
