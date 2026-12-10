import fs from 'node:fs';
import path from 'node:path';

/** Folder name used by the original Kyara Manager Desktop under appData. */
export const LEGACY_DIR_NAME = 'kyara-manager-desktop';

const COPIED = ['accounts.json', 'desktop-config.json', 'accounts', 'Partitions'];
const SKIPPED_DIRS = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker']);

export type LegacyImportResult = 'imported' | 'nothing-to-import' | 'already-initialized' | 'legacy-running';

function isLegacyRunning(legacyDir: string): boolean {
  const lock = path.join(legacyDir, 'lockfile');
  if (!fs.existsSync(lock)) return false;
  try {
    // Chromium keeps this file open exclusively on Windows while the app runs.
    fs.closeSync(fs.openSync(lock, 'r+'));
    return false;
  } catch (err) {
    return ['EBUSY', 'EPERM', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '');
  }
}

/**
 * One-time copy of accounts, settings and login sessions from Kyara Manager Desktop.
 * Never overwrites KyaraPal data and never modifies the legacy folder.
 */
export function importLegacyUserData(userDataDir: string, legacyDir: string): LegacyImportResult {
  if (fs.existsSync(path.join(userDataDir, 'accounts.json'))) return 'already-initialized';
  if (!fs.existsSync(path.join(legacyDir, 'accounts.json'))) return 'nothing-to-import';
  if (isLegacyRunning(legacyDir)) return 'legacy-running';

  fs.mkdirSync(userDataDir, { recursive: true });
  for (const name of COPIED) {
    const src = path.join(legacyDir, name);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(userDataDir, name), {
      recursive: true,
      force: false,
      filter: (p) => !SKIPPED_DIRS.has(path.basename(p))
    });
  }
  return 'imported';
}
