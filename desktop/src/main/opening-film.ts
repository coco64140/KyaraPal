import fs from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import type { StoredOpening } from '../../../src/content/types';

/** One gesture of the opening, filmed with its sound. */
export interface Clip {
  /** The gesture that starts it. */
  label: string;
  file: string;
  seconds: number;
  width: number;
  height: number;
}

const FILM_SIZE = { width: 720, height: 1280 };
const VIEW = { width: 432, height: 768 };
const RARITIES = ['C', 'U', 'R', 'E', 'L', 'M'];
/** How long Kyara animates a card once its face shows. */
const SHOW_MS: Record<string, number> = { E: 2_600, L: 3_600, M: 5_000 };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Plays a past opening again on Kyara's own page, in a hidden window, and films each gesture.
 * The page asks Kyara to open a booster: that request is answered here with the past result, and any
 * other request that could change the account is refused. Nothing is opened, spent or won.
 */
export async function filmOpening(partition: string, { packId, result }: StoredOpening, outDir: string): Promise<Clip[]> {
  // An awakened card adds a scene of its own, which waits for other gestures.
  if ('eveil' in result && result.eveil) throw new Error("booster avec un Éveil, scène non gérée");
  const cards = [...(result.cards ?? [])].sort((a, b) => RARITIES.indexOf(a.rarity ?? 'C') - RARITIES.indexOf(b.rarity ?? 'C'));
  await fs.mkdir(outDir, { recursive: true });
  const size = { show: false, useContentSize: true, ...VIEW };
  const stage = new BrowserWindow({ ...size, webPreferences: { partition, sandbox: true, backgroundThrottling: false } });
  const camera = new BrowserWindow({ ...size, webPreferences: { partition: 'km-camera', sandbox: true, backgroundThrottling: false } });
  const page = stage.webContents;
  const cdp = page.debugger;
  const read = <T>(code: string) => page.executeJavaScript(code) as Promise<T>;
  const film = <T>(code: string) => camera.webContents.executeJavaScript(code, true) as Promise<T>;
  const until = async (code: string, what: string, ms = 15_000) => {
    for (const end = Date.now() + ms; !(await read<boolean>(`Boolean(${code})`)); await wait(50)) {
      if (Date.now() > end) throw new Error(`la page d'ouverture n'a pas montré : ${what}`);
    }
  };
  const click = async (selector: string) => {
    // Something over the target, such as a notice, must be left to the player.
    const spot = await read<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
    if (!spot) throw new Error(`rien à toucher : ${selector}`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.sendCommand('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
  };
  const clips: Clip[] = [];
  const shoot = async (label: string, act: () => Promise<void>) => {
    await film('startFilm()');
    const from = Date.now();
    await act();
    const file = path.join(outDir, `${clips.length}.mp4`);
    const seconds = Math.round((Date.now() - from) / 1_000);
    await fs.writeFile(file, Buffer.from(await film<string>('stopFilm()'), 'base64'));
    clips.push({ label, file, seconds, ...FILM_SIZE });
  };

  try {
    // The debugger needs a page to answer.
    await page.loadURL('about:blank');
    cdp.attach('1.3');
    // Without it a click on the page would really open a booster.
    cdp.on('detach', () => stage.destroy());
    cdp.on('message', (_e, method, params) => {
      if (method === 'Fetch.requestPaused') void answer(cdp, params as PausedRequest, packId, result).catch(() => {});
    });
    await cdp.sendCommand('Network.enable');
    // Its requests would not be seen here.
    await cdp.sendCommand('Network.setBypassServiceWorker', { bypass: true });
    await cdp.sendCommand('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
    await cdp.sendCommand('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: FILM_SIZE.width / VIEW.width, mobile: true });
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await page.loadURL(`https://kyara.games/ouvrir/${encodeURIComponent(packId)}`);
    await until("document.querySelector('button.btn-open:not(:disabled)')", 'le booster');
    await wait(1_500);

    const blank = path.join(outDir, 'camera.html');
    await fs.writeFile(blank, '<!doctype html><title>KyaraPal</title>');
    camera.webContents.session.setPermissionRequestHandler((_wc, permission, allow) => allow(permission === 'media'));
    await camera.loadFile(blank);
    await film(cameraScript(page.getMediaSourceId(camera.webContents)));

    const turn = async (i: number) => {
      await click('.reveal .deck');
      // Before a rare card Kyara gives its clues, one after the other.
      await until(`document.querySelector('.deck')?.dataset.step === '${i}:1'`, `la carte ${i + 1}`);
      await wait(SHOW_MS[cards[i].rarity ?? 'C'] ?? 1_600);
    };
    const next = async (i: number) => {
      await click('.reveal .deck');
      await until(`document.querySelector('.deck')?.dataset.step === '${i + 1}:0'`, 'la suite');
      await wait(1_200);
    };
    // Sorted by rarity: the mythics come last, and only they wait for the player.
    const firstMythic = Math.max(0, cards.findIndex((c) => c.rarity === 'M'));
    await shoot('', () => wait(3_000));
    await shoot('Déchirer le booster', async () => {
      await click('button.btn-open');
      await until("document.querySelector('.reveal .deck')", 'les cartes');
      await wait(1_800);
      for (let i = 0; i < firstMythic; i++) {
        await turn(i);
        await next(i);
      }
    });
    for (let i = firstMythic; i < cards.length; i++) {
      await shoot('Retourner la Mythique', async () => {
        if (i > firstMythic) await next(i - 1);
        await turn(i);
      });
    }
    return clips;
  } finally {
    stage.destroy();
    camera.destroy();
  }
}

interface PausedRequest {
  requestId: string;
  request: { url: string; method: string };
  responseStatusCode?: number;
  responseHeaders?: Array<{ name: string; value: string }>;
}

async function answer(cdp: Electron.Debugger, p: PausedRequest, packId: string, result: StoredOpening['result']): Promise<unknown> {
  const { requestId, request } = p;
  const url = new URL(request.url);
  const json = (body: unknown) => cdp.sendCommand('Fetch.fulfillRequest', {
    requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64')
  });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const isOpening = request.method === 'POST' && url.hostname === 'kyara.games' && url.pathname === `/api/packs/${encodeURIComponent(packId)}/open`;
    if (!isOpening) return cdp.sendCommand('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    return json({ ...result, user: lastUser.get(cdp) });
  }
  const isPatched = request.method === 'GET' && url.hostname === 'kyara.games' && ['/api/me/bootstrap', '/api/packs'].includes(url.pathname);
  if (!isPatched) return cdp.sendCommand('Fetch.continueRequest', { requestId });
  if (p.responseStatusCode === undefined) return cdp.sendCommand('Fetch.continueRequest', { requestId, interceptResponse: true });
  if (p.responseStatusCode !== 200) return cdp.sendCommand('Fetch.continueResponse', { requestId });
  const got = (await cdp.sendCommand('Fetch.getResponseBody', { requestId })) as { body: string; base64Encoded: boolean };
  const body = JSON.parse(Buffer.from(got.body, got.base64Encoded ? 'base64' : 'utf8').toString());
  if (url.pathname === '/api/packs') {
    // Today's limit may be reached since: the page would refuse to show the opening.
    return json((body as Array<{ id: string }>).map((b) => (b.id === packId ? { ...b, limit: null, grantOnly: false } : b)));
  }
  const isGolden = 'golden' in result && Boolean(result.golden);
  const me = { ...body.me, freePacks: Math.max(1, Number(body.me?.freePacks) || 0), goldenIn: isGolden ? 1 : Math.max(2, Number(body.me?.goldenIn) || 2) };
  lastUser.set(cdp, { ...me, freePacks: me.freePacks - 1, goldenIn: isGolden ? 10 : me.goldenIn });
  return json({ ...body, me });
}

/** The account as the page knows it: the answer to an opening carries it too. */
const lastUser = new WeakMap<Electron.Debugger, unknown>();

/** Runs in the camera window. */
const cameraScript = (sourceId: string) => `(async () => {
  const source = { chromeMediaSource: 'tab', chromeMediaSourceId: ${JSON.stringify(sourceId)} };
  const { width, height } = ${JSON.stringify(FILM_SIZE)};
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: source },
    video: { mandatory: { ...source, minWidth: width, maxWidth: width, minHeight: height, maxHeight: height, maxFrameRate: 30 } }
  });
  let recorder, parts;
  window.startFilm = () => {
    parts = [];
    recorder = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', videoBitsPerSecond: 3000000 });
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.start();
  };
  window.stopFilm = async () => {
    await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
    const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob(parts)); });
    return url.slice(url.indexOf(',') + 1);
  };
})()`;
