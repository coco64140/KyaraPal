import crypto from 'node:crypto';
import type { AccountMode, DesktopConfig } from '../shared/types';
import type { AccountStore } from './accounts';
import { SAFETY_FLAG, withSafetyDefaults } from '../shared/safety';

/**
 * Password-encrypted backup of the whole app configuration (accounts, their settings, wishlist and
 * pinned cards, desktop preferences). Sessions and caches are never included. A password (scrypt +
 * AES-256-GCM) rather than safeStorage, so the file can be restored on another PC or Windows user.
 */
export const BACKUP_FORMAT = 'kyarapal-backup-v1';
export const MIN_BACKUP_PASSWORD_LENGTH = 8;
const BACKUP_STORAGE_KEYS = ['settings', 'kmWishlist', 'kmPinnedCards', SAFETY_FLAG] as const;

export interface BackupAccount {
  id: string;
  name: string;
  mode: AccountMode;
  storage: Record<string, unknown>;
}

export interface BackupPayload {
  createdAt: number;
  config: Partial<DesktopConfig>;
  accounts: BackupAccount[];
}

interface BackupFile {
  format: typeof BACKUP_FORMAT;
  kdf: 'scrypt';
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

const deriveKey = (password: string, salt: Buffer) => crypto.scryptSync(password, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

function checkPassword(password: string): void {
  if (typeof password !== 'string' || password.length < MIN_BACKUP_PASSWORD_LENGTH) {
    throw new Error(`Mot de passe trop court (${MIN_BACKUP_PASSWORD_LENGTH} caractères minimum).`);
  }
}

export function encryptBackup(payload: BackupPayload, password: string): string {
  checkPassword(password);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
  return JSON.stringify(file);
}

export function decryptBackup(text: string, password: string): BackupPayload {
  let file: BackupFile;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('Fichier de sauvegarde illisible.');
  }
  if (!file || file.format !== BACKUP_FORMAT || file.kdf !== 'scrypt') throw new Error('Ce fichier n’est pas une sauvegarde KyaraPal.');
  let plain: string;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(String(password), Buffer.from(file.salt, 'base64')), Buffer.from(file.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
    plain = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Mot de passe incorrect ou fichier modifié.');
  }
  const payload = JSON.parse(plain) as BackupPayload;
  if (!payload || !Array.isArray(payload.accounts)) throw new Error('Sauvegarde incomplète.');
  return payload;
}

export function buildBackup(store: AccountStore, now = Date.now()): BackupPayload {
  const { selectedAccountId: _selected, ...config } = store.getConfig();
  return {
    createdAt: now,
    config,
    accounts: store.getAccounts().map((a) => ({
      id: a.id,
      name: a.name,
      mode: a.mode,
      storage: store.storageGet(a.id, 'local', [...BACKUP_STORAGE_KEYS])
    }))
  };
}

/**
 * Restores onto the current install: an account with the same id is updated, any other is created.
 * The pilot stays off on every restored account until the user turns it back on.
 */
export function applyBackup(store: AccountStore, payload: BackupPayload): { updated: number; created: number } {
  let updated = 0;
  let created = 0;
  for (const acc of payload.accounts) {
    if (!acc || typeof acc !== 'object') continue;
    const name = typeof acc.name === 'string' ? acc.name.slice(0, 80) : 'Compte Kyara';
    const mode = (['silent', 'hybrid', 'manual'] as const).includes(acc.mode) ? acc.mode : 'silent';
    const existing = typeof acc.id === 'string' ? store.getAccount(acc.id) : undefined;
    const target = existing ? store.updateAccount(existing.id, { name, mode })! : store.createAccount(name, mode);
    if (existing) updated += 1;
    else created += 1;
    const storage = acc.storage && typeof acc.storage === 'object' ? acc.storage : {};
    const items: Record<string, unknown> = {};
    for (const key of BACKUP_STORAGE_KEYS) if (key in storage) items[key] = storage[key];
    if (items.settings && typeof items.settings === 'object') {
      const settings = items.settings as Record<string, unknown>;
      // A backup made before the protections existed does not know them.
      items.settings = { ...(items[SAFETY_FLAG] ? settings : withSafetyDefaults(settings)), masterEnabled: false };
    }
    else delete items.settings;
    store.storageSet(target.id, 'local', items);
  }
  const { selectedAccountId: _ignored, ...config } = (payload.config || {}) as Partial<DesktopConfig>;
  store.updateConfig(config);
  return { updated, created };
}
