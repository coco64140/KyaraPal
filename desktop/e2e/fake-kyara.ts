import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeKyara {
  origin: string;
  requests: string[];
  close: () => Promise<void>;
}

/** Minimal stand-in for kyara.games: an HTML shell for every page and 401 for every API call (logged-out user). */
export async function startFakeKyara(): Promise<FakeKyara> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    requests.push(`${req.method} ${url}`);
    if (url.startsWith('/api/')) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Fake Kyara</title></head><body><main id="fake-kyara">fake kyara</main></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}
