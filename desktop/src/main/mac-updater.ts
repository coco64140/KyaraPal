import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DESKTOP_FEED_BASE_URL =
  'https://github.com/coco64140/KyaraPal/releases/download/desktop-latest';
export const DESKTOP_RELEASES_URL =
  'https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest';

export interface MacReleaseManifest {
  version: string;
  url: string;
  sha512: string;
  size?: number;
}

export interface StagedMacUpdate {
  version: string;
  stagedAppPath: string;
  tempRoot: string;
}

export interface MacDownloadProgress {
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
}

export interface DownloadAndStageParams {
  manifest: MacReleaseManifest;
  feedBaseUrl?: string;
  tempBaseDir?: string;
  onProgress?: (p: MacDownloadProgress) => void;
  onVerifying?: () => void;
  fetchImpl?: typeof fetch;
  extractZip?: (zipPath: string, extractDir: string) => Promise<void>;
}

/** Compares two X.Y.Z semver strings, returning 1, -1, or 0. */
export function compareSemver(a: string, b: string): number {
  const parse = (raw: string) =>
    String(raw || '')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/** Parses electron-builder `latest-mac.yml` and picks the `.zip` asset matching `arch`. */
export function parseLatestMacYml(yamlText: string, arch: string): MacReleaseManifest | null {
  const clean = String(yamlText || '').replace(/\r\n/g, '\n');
  const versionMatch = clean.match(/^version:\s*['"]?([^\s'"]+)['"]?/m);
  if (!versionMatch) return null;
  const version = versionMatch[1].trim();

  const files: Array<{ url: string; sha512?: string; size?: number }> = [];
  let current: { url: string; sha512?: string; size?: number } | null = null;
  let inFiles = false;

  for (const line of clean.split('\n')) {
    if (/^files:\s*$/.test(line)) {
      inFiles = true;
      continue;
    }
    if (inFiles && /^\S/.test(line)) {
      inFiles = false;
    }
    if (!inFiles) continue;

    const urlMatch = line.match(/^\s*-\s+url:\s*['"]?(.+?)['"]?\s*$/);
    if (urlMatch) {
      current = { url: urlMatch[1].trim() };
      files.push(current);
      continue;
    }
    if (!current) continue;
    const shaMatch = line.match(/^\s+sha512:\s*['"]?(.+?)['"]?\s*$/);
    if (shaMatch) {
      current.sha512 = shaMatch[1].trim();
      continue;
    }
    const sizeMatch = line.match(/^\s+size:\s*(\d+)\s*$/);
    if (sizeMatch) {
      current.size = Number(sizeMatch[1]);
    }
  }

  const archNeedle = `-mac-${arch}.zip`;
  const zipCandidates = files.filter((f) => f.url.endsWith('.zip') && f.sha512);
  const picked = zipCandidates.find((f) => f.url.includes(archNeedle)) || zipCandidates[0];
  if (picked?.sha512) {
    return { version, url: picked.url, sha512: picked.sha512, size: picked.size };
  }

  const topPath = clean.match(/^path:\s*['"]?(.+?)['"]?\s*$/m)?.[1]?.trim();
  const topSha = clean.match(/^sha512:\s*['"]?(.+?)['"]?\s*$/m)?.[1]?.trim();
  if (topPath && topPath.endsWith('.zip') && topSha) {
    return { version, url: topPath, sha512: topSha };
  }
  return null;
}

/** Extracts the `.app` bundle path from macOS `process.execPath`. */
export function resolveMacAppBundlePath(execPath: string): string | null {
  const match = String(execPath || '').match(/^(.*?\.app)\/Contents\/MacOS\/[^/]+$/);
  return match ? match[1] : null;
}

/** Checks that the running `.app` sits in a writable directory (not a read-only DMG or AppTranslocation). */
export async function validateMacInstallTarget(
  appBundlePath: string | null
): Promise<{ ok: true; appPath: string } | { ok: false; reason: string }> {
  if (!appBundlePath) {
    return { ok: false, reason: 'Bundle macOS introuvable pour le remplacement automatique.' };
  }
  if (appBundlePath.startsWith('/Volumes/')) {
    return {
      ok: false,
      reason:
        'L’application tourne depuis le DMG. Glissez « KyaraPal.app » dans Applications puis relancez-la.'
    };
  }
  if (appBundlePath.includes('/AppTranslocation/')) {
    return {
      ok: false,
      reason:
        'macOS exécute l’app en quarantaine (AppTranslocation). Déplacez-la dans /Applications puis relancez-la.'
    };
  }
  try {
    await fs.promises.access(path.dirname(appBundlePath), fs.constants.W_OK);
    return { ok: true, appPath: appBundlePath };
  } catch {
    return {
      ok: false,
      reason: `Droits insuffisants pour écrire dans ${path.dirname(appBundlePath)}. Déplacez l’app dans Applications.`
    };
  }
}

export async function fetchMacManifest(
  arch: string,
  feedBaseUrl = DESKTOP_FEED_BASE_URL,
  fetchImpl: typeof fetch = fetch
): Promise<MacReleaseManifest | null> {
  const resp = await fetchImpl(`${feedBaseUrl}/latest-mac.yml`, { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Impossible de lire latest-mac.yml (HTTP ${resp.status}).`);
  }
  const text = await resp.text();
  return parseLatestMacYml(text, arch);
}

async function defaultExtractZip(zipPath: string, extractDir: string): Promise<void> {
  await execFileAsync('ditto', ['-xk', zipPath, extractDir]);
}

export async function downloadAndStageMacUpdate(
  params: DownloadAndStageParams
): Promise<StagedMacUpdate> {
  const { manifest } = params;
  const feedBaseUrl = params.feedBaseUrl || DESKTOP_FEED_BASE_URL;
  const fetchImpl = params.fetchImpl || fetch;
  const extractZip = params.extractZip || defaultExtractZip;
  const tempRoot = path.join(
    params.tempBaseDir || os.tmpdir(),
    'km-desktop-update',
    `${manifest.version}-${Date.now()}`
  );
  const extractDir = path.join(tempRoot, 'extracted');
  const zipPath = path.join(tempRoot, path.basename(manifest.url));
  await fs.promises.mkdir(extractDir, { recursive: true });

  const cleanAndFail = async (msg: string): Promise<never> => {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    throw new Error(msg);
  };

  try {
    const assetUrl = `${feedBaseUrl}/${encodeURIComponent(manifest.url)}`;
    const resp = await fetchImpl(assetUrl, { cache: 'no-store' });
    if (!resp.ok || !resp.body) {
      await cleanAndFail(`Échec du téléchargement de la mise à jour (HTTP ${resp.status}).`);
    }

    const headerLen = Number(resp.headers.get('content-length') || 0);
    const totalBytes = manifest.size || headerLen || 0;
    const hash = crypto.createHash('sha512');
    const out = fs.createWriteStream(zipPath);
    const reader = resp.body!.getReader();
    const startedAt = Date.now();
    let downloadedBytes = 0;
    let lastEmitAt = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        hash.update(chunk);
        downloadedBytes += chunk.length;
        if (!out.write(chunk)) {
          await new Promise<void>((resolve) => out.once('drain', resolve));
        }
        const now = Date.now();
        if (now - lastEmitAt >= 120 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
          lastEmitAt = now;
          const elapsedSec = Math.max((now - startedAt) / 1000, 0.1);
          const progressPct = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          params.onProgress?.({
            progressPct,
            downloadedBytes,
            totalBytes,
            bytesPerSec: Math.round(downloadedBytes / elapsedSec)
          });
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.on('error', reject);
        out.end(() => resolve());
      });
    } catch (err) {
      out.destroy();
      throw err;
    }

    params.onVerifying?.();
    const digest = hash.digest('base64');
    if (digest !== manifest.sha512) {
      await cleanAndFail('Échec de vérification d’intégrité SHA-512.');
    }

    await extractZip(zipPath, extractDir);
    const entries = await fs.promises.readdir(extractDir);
    const appName = entries.find((e) => e.endsWith('.app'));
    if (!appName) {
      await cleanAndFail('Archive de mise à jour macOS invalide (.app manquant).');
    }
    return {
      version: manifest.version,
      stagedAppPath: path.join(extractDir, appName!),
      tempRoot
    };
  } catch (err) {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

/** Spawns a detached shell helper that waits for PID exit, swaps `.app`, and relaunches. */
export async function launchMacSwapAndRelaunch(opts: {
  pid: number;
  targetAppPath: string;
  stagedAppPath: string;
  tempRoot: string;
}): Promise<void> {
  const scriptPath = path.join(opts.tempRoot, 'apply-update.sh');
  const scriptBody = `#!/bin/sh
PID="$1"
TARGET="$2"
STAGED="$3"
TMPDIR_ROOT="$4"
BACKUP="$TARGET.bak.$$"

i=0
while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 150 ]; do
  sleep 0.2
  i=$((i + 1))
done

rm -rf "$BACKUP" 2>/dev/null || true
if [ -d "$TARGET" ]; then
  mv "$TARGET" "$BACKUP" || exit 1
fi
if mv "$STAGED" "$TARGET"; then
  rm -rf "$BACKUP" 2>/dev/null || true
  open -n "$TARGET"
else
  if [ -d "$BACKUP" ]; then
    mv "$BACKUP" "$TARGET" 2>/dev/null || true
  fi
fi
rm -rf "$TMPDIR_ROOT" 2>/dev/null || true
`;
  await fs.promises.writeFile(scriptPath, scriptBody, { mode: 0o755 });
  const child = spawn(
    '/bin/sh',
    [scriptPath, String(opts.pid), opts.targetAppPath, opts.stagedAppPath, opts.tempRoot],
    { detached: true, stdio: 'ignore' }
  );
  child.unref();
}
