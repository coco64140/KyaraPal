import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  compareSemver,
  downloadAndStageMacUpdate,
  parseLatestMacYml,
  resolveMacAppBundlePath,
  validateMacInstallTarget
} from '../src/main/mac-updater';

const REAL_LATEST_MAC_YML = `version: 1.0.2
files:
  - url: KyaraPal-1.0.2-mac-x64.zip
    sha512: X64SHA512==
    size: 112045188
  - url: KyaraPal-1.0.2-mac-arm64.zip
    sha512: ARM64SHA512==
    size: 107645583
  - url: KyaraPal-1.0.2-mac-arm64.dmg
    sha512: DMGSHA512==
    size: 111480060
path: KyaraPal-1.0.2-mac-x64.zip
sha512: X64SHA512==
releaseDate: '2026-11-29T20:00:00.000Z'
`;

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.promises.rm(d, { recursive: true, force: true })));
});

describe('mac-updater helpers', () => {
  it('compares semver strings accurately', () => {
    expect(compareSemver('1.0.2', '1.0.1')).toBe(1);
    expect(compareSemver('v1.10.0', '1.2.9')).toBe(1);
    expect(compareSemver('1.0.1', '1.0.2')).toBe(-1);
    expect(compareSemver('1.0.2', '1.0.2')).toBe(0);
  });

  it('selects the architecture-matching zip and sha512 from latest-mac.yml', () => {
    const arm64 = parseLatestMacYml(REAL_LATEST_MAC_YML, 'arm64');
    expect(arm64).toEqual({
      version: '1.0.2',
      url: 'KyaraPal-1.0.2-mac-arm64.zip',
      sha512: 'ARM64SHA512==',
      size: 107645583
    });

    const x64 = parseLatestMacYml(REAL_LATEST_MAC_YML, 'x64');
    expect(x64).toEqual({
      version: '1.0.2',
      url: 'KyaraPal-1.0.2-mac-x64.zip',
      sha512: 'X64SHA512==',
      size: 112045188
    });
  });

  it('resolves bundle path and rejects read-only DMG or AppTranslocation locations', async () => {
    expect(
      resolveMacAppBundlePath('/Applications/KyaraPal.app/Contents/MacOS/KyaraPal')
    ).toBe('/Applications/KyaraPal.app');
    expect(resolveMacAppBundlePath('/usr/local/bin/electron')).toBeNull();

    const volRes = await validateMacInstallTarget('/Volumes/KyaraPal/KyaraPal.app');
    expect(volRes.ok).toBe(false);

    const transRes = await validateMacInstallTarget(
      '/private/var/folders/xx/AppTranslocation/ABC/d/KyaraPal.app'
    );
    expect(transRes.ok).toBe(false);

    const tmpAppParent = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'km-app-target-'));
    tempDirs.push(tmpAppParent);
    const okRes = await validateMacInstallTarget(path.join(tmpAppParent, 'KyaraPal.app'));
    expect(okRes).toEqual({ ok: true, appPath: path.join(tmpAppParent, 'KyaraPal.app') });
  });

  it('downloads, verifies SHA-512, extracts .app, and cleans up on mismatch', async () => {
    const baseTmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'km-dl-test-'));
    tempDirs.push(baseTmp);

    const payload = Buffer.from('mock-zip-binary-payload-v1.0.2');
    const validSha = crypto.createHash('sha512').update(payload).digest('base64');
    const mkResp = () =>
      new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(payload);
          controller.close();
        }
      }), { status: 200, headers: { 'content-length': String(payload.length) } });

    let verified = false;
    const staged = await downloadAndStageMacUpdate({
      manifest: {
        version: '1.0.2',
        url: 'KyaraPal-1.0.2-mac-arm64.zip',
        sha512: validSha,
        size: payload.length
      },
      tempBaseDir: baseTmp,
      onVerifying: () => { verified = true; },
      fetchImpl: async () => mkResp(),
      extractZip: async (_zip, extractDir) => {
        await fs.promises.mkdir(path.join(extractDir, 'KyaraPal.app', 'Contents'), { recursive: true });
      }
    });
    expect(verified).toBe(true);
    expect(staged.stagedAppPath.endsWith('KyaraPal.app')).toBe(true);
    expect(fs.existsSync(staged.stagedAppPath)).toBe(true);

    await expect(
      downloadAndStageMacUpdate({
        manifest: {
          version: '1.0.2',
          url: 'KyaraPal-1.0.2-mac-arm64.zip',
          sha512: 'WRONG_SHA==',
          size: payload.length
        },
        tempBaseDir: path.join(baseTmp, 'bad'),
        fetchImpl: async () => mkResp(),
        extractZip: async () => {}
      })
    ).rejects.toThrow(/SHA-512/i);
    expect(fs.existsSync(path.join(baseTmp, 'bad', 'km-desktop-update'))).toBe(true);
    const badEntries = await fs.promises.readdir(path.join(baseTmp, 'bad', 'km-desktop-update'));
    expect(badEntries.length).toBe(0);
  });
});
