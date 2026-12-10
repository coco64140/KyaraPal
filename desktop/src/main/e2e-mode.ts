import path from 'node:path';
import { app, net, type Session } from 'electron';

/**
 * End-to-end test mode, only for unpackaged builds started by the Playwright suite.
 * KYARAPAL_E2E_DIR isolates the profile; KYARAPAL_E2E_KYARA_ORIGIN serves https://kyara.games
 * from a local fake server, and every other https request is refused so tests stay offline.
 */
export const e2eDir = !app.isPackaged ? process.env.KYARAPAL_E2E_DIR || '' : '';

export function setupE2eMode(): void {
  if (!e2eDir) return;
  app.setPath('userData', path.join(e2eDir, 'userData'));
  const origin = process.env.KYARAPAL_E2E_KYARA_ORIGIN;
  if (!origin) return;
  app.on('session-created', (ses) => routeKyaraToFake(ses, origin));
}

function routeKyaraToFake(ses: Session, origin: string): void {
  ses.protocol.handle('https', async (req) => {
    const url = new URL(req.url);
    if (url.hostname !== 'kyara.games' && !url.hostname.endsWith('.kyara.games')) {
      return new Response('Blocked in E2E mode', { status: 503 });
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    return net.fetch(`${origin}${url.pathname}${url.search}`, {
      method: req.method,
      headers: req.headers,
      body: hasBody ? await req.arrayBuffer() : undefined
    });
  });
}
