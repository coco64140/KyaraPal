import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_DISCORD_CONFIG, normalizeDiscordConfig } from './discord-webhook';
import type { AccountMode, AutoTradeConfig, DesktopConfig, DesktopConfigPatch, KyaraAccount, StoredData } from '../shared/types';
import { SAFETY_DEFAULTS, SAFETY_FLAG, withSafetyDefaults } from '../shared/safety';

export type StorageArea = 'local' | 'session';
export type StorageChanges = { [K in keyof StoredData]?: { oldValue?: StoredData[K]; newValue?: StoredData[K] } };
export type StorageChangeListener = (accountId: string, area: StorageArea, changes: StorageChanges) => void;

const VALID_TRADE_RARITIES = ['C', 'U', 'R', 'E', 'L', 'M'];

export const DEFAULT_AUTO_TRADE_CONFIG: AutoTradeConfig = {
  enabled: false,
  allowGifts: true,
  rarities: [...VALID_TRADE_RARITIES],
  safeGiftLimit48h: 2800,
  minCounterChakra: 1,
  maxTradesPerCycle: 6,
  priorityAccountId: null,
  protectSisterDuplicates: true
};

export function normalizeAutoTradeConfig(raw?: Partial<AutoTradeConfig> | null): AutoTradeConfig {
  const rarities = Array.isArray(raw?.rarities)
    ? Array.from(new Set(raw!.rarities.map((r) => String(r).toUpperCase()).filter((r) => VALID_TRADE_RARITIES.includes(r))))
    : [...DEFAULT_AUTO_TRADE_CONFIG.rarities];
  const rawLimit = Number(raw?.safeGiftLimit48h ?? DEFAULT_AUTO_TRADE_CONFIG.safeGiftLimit48h);
  const safeGiftLimit48h = Math.min(3000, Math.max(100, Number.isFinite(rawLimit) ? Math.round(rawLimit) : 2800));
  const rawCounter = Number(raw?.minCounterChakra ?? DEFAULT_AUTO_TRADE_CONFIG.minCounterChakra);
  const minCounterChakra = Math.max(1, Number.isFinite(rawCounter) ? Math.round(rawCounter) : 1);
  const rawMax = Number(raw?.maxTradesPerCycle ?? DEFAULT_AUTO_TRADE_CONFIG.maxTradesPerCycle);
  const maxTradesPerCycle = Math.min(15, Math.max(1, Number.isFinite(rawMax) ? Math.round(rawMax) : 6));
  const priorityAccountId = typeof raw?.priorityAccountId === 'string' && raw.priorityAccountId.trim()
    ? raw.priorityAccountId.trim()
    : null;
  return {
    enabled: Boolean(raw?.enabled ?? DEFAULT_AUTO_TRADE_CONFIG.enabled),
    allowGifts: Boolean(raw?.allowGifts ?? DEFAULT_AUTO_TRADE_CONFIG.allowGifts),
    rarities,
    safeGiftLimit48h,
    minCounterChakra,
    maxTradesPerCycle,
    priorityAccountId,
    protectSisterDuplicates: raw?.protectSisterDuplicates !== false
  };
}

const DEFAULT_CONFIG: DesktopConfig = {
  preventSleep: true,
  minimizeToTray: true,
  autoInstallUpdates: true,
  launchAtLogin: false,
  selectedAccountId: null,
  discord: DEFAULT_DISCORD_CONFIG,
  autoTrade: DEFAULT_AUTO_TRADE_CONFIG
};

export interface AccountStoreOptions {
  asyncLocalPersist?: boolean;
  persistDebounceMs?: number;
  /**
   * Merges the change events of one account and area over this window (first oldValue, last
   * newValue per key), so a burst of writes reaches the views as one event. 0 emits each write.
   */
  changeBatchMs?: number;
}

export function safeReadJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/**
 * Like safeReadJson for a file AccountStore backs up: a damaged one is set aside (`.abime`) and replaced by its
 * copy (`.bak`), instead of silently starting over from nothing.
 */
function readOrRecover<T>(filePath: string, fallback: T, recovered: string[]): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    try {
      fs.copyFileSync(filePath, `${filePath}.abime`);
      const data = JSON.parse(fs.readFileSync(`${filePath}.bak`, 'utf8')) as T;
      atomicWriteJson(filePath, data, true);
      recovered.push(filePath);
      return data;
    } catch {
      return fallback;
    }
  }
}

export function atomicWriteJson(filePath: string, data: unknown, compact = false): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  // Flushed before the rename: after a power cut the file would otherwise exist but be empty.
  fs.writeFileSync(tmp, compact ? JSON.stringify(data) : JSON.stringify(data, null, 2), { encoding: 'utf8', flush: true });
  fs.renameSync(tmp, filePath);
}

/** Persistent multi-account registry and isolated per-account Chrome storage areas. */
export class AccountStore {
  /** Damaged files replaced by their copy at start. */
  readonly recoveredFiles: string[] = [];
  private readonly accountsFile: string;
  private readonly configFile: string;
  private readonly accountsDir: string;
  private readonly asyncLocalPersist: boolean;
  private readonly persistDebounceMs: number;
  private readonly changeBatchMs: number;
  private pendingChanges = new Map<string, { accountId: string; area: StorageArea; changes: StorageChanges }>();
  private accounts: KyaraAccount[] = [];
  private config: DesktopConfig = { ...DEFAULT_CONFIG };
  private localCache = new Map<string, Record<string, unknown>>();
  private sessionCache = new Map<string, Record<string, unknown>>();
  private listeners = new Set<StorageChangeListener>();
  private pendingLocalTimers = new Map<string, NodeJS.Timeout>();
  private localWriteChains = new Map<string, Promise<void>>();

  constructor(baseDir: string, opts: AccountStoreOptions = {}) {
    this.accountsFile = path.join(baseDir, 'accounts.json');
    this.configFile = path.join(baseDir, 'desktop-config.json');
    this.accountsDir = path.join(baseDir, 'accounts');
    this.asyncLocalPersist = Boolean(opts.asyncLocalPersist);
    this.persistDebounceMs = Math.max(10, Number(opts.persistDebounceMs ?? 250));
    this.changeBatchMs = Math.max(0, Number(opts.changeBatchMs ?? 0));
    this.load();
  }

  private load(): void {
    const rawAccounts = readOrRecover<KyaraAccount[]>(this.accountsFile, [], this.recoveredFiles);
    this.accounts = Array.isArray(rawAccounts) && rawAccounts.length > 0
      ? rawAccounts.filter((a) => a && typeof a.id === 'string')
      : [this.makeDefaultAccount('Compte 1')];
    const rawCfg = readOrRecover<Partial<DesktopConfig>>(this.configFile, {}, this.recoveredFiles);
    this.config = {
      ...DEFAULT_CONFIG,
      ...rawCfg,
      discord: normalizeDiscordConfig(rawCfg.discord),
      autoTrade: normalizeAutoTradeConfig(rawCfg.autoTrade)
    };
    if (!this.config.selectedAccountId || !this.accounts.some((a) => a.id === this.config.selectedAccountId)) {
      this.config.selectedAccountId = this.accounts[0].id;
    }
    if (!fs.existsSync(this.accountsFile)) {
      atomicWriteJson(this.accountsFile, this.accounts);
      for (const acc of this.accounts) this.seedNewAccountSettings(acc.id);
    }
    for (const acc of this.accounts) this.addSafetyDefaults(acc.id);
  }

  private seedNewAccountSettings(accountId: string): void {
    const store = this.getAreaMap(accountId, 'local');
    if (!store.settings) {
      store.settings = { masterEnabled: false, ...SAFETY_DEFAULTS };
      store[SAFETY_FLAG] = true;
      this.persistLocal(accountId);
    }
  }

  /** Once per account created before the protections existed; turning them all off afterwards stays possible. */
  private addSafetyDefaults(accountId: string): void {
    const store = this.getAreaMap(accountId, 'local');
    if (store[SAFETY_FLAG]) return;
    store.settings = withSafetyDefaults((store.settings || {}) as Record<string, unknown>);
    store[SAFETY_FLAG] = true;
    this.persistLocal(accountId);
  }

  private makeDefaultAccount(name: string, mode: AccountMode = 'silent'): KyaraAccount {
    const safeMode: AccountMode = ['silent', 'hybrid', 'manual'].includes(mode) ? mode : 'silent';
    return {
      id: `acc-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim() || 'Compte Kyara',
      mode: safeMode,
      createdAt: Date.now()
    };
  }

  onStorageChanged(listener: StorageChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitChanges(accountId: string, area: StorageArea, changes: StorageChanges): void {
    if (Object.keys(changes).length === 0) return;
    if (this.changeBatchMs <= 0) {
      this.notifyListeners(accountId, area, changes);
      return;
    }
    const batchKey = `${accountId}\u0000${area}`;
    const batch = this.pendingChanges.get(batchKey);
    if (!batch) {
      this.pendingChanges.set(batchKey, { accountId, area, changes: { ...changes } });
      setTimeout(() => this.flushChanges(batchKey), this.changeBatchMs);
      return;
    }
    for (const [k, change] of Object.entries(changes)) {
      if (!change) continue;
      const prev = batch.changes[k];
      batch.changes[k] = prev ? { oldValue: prev.oldValue, newValue: change.newValue } : change;
    }
  }

  private flushChanges(batchKey: string): void {
    const batch = this.pendingChanges.get(batchKey);
    if (!batch) return;
    this.pendingChanges.delete(batchKey);
    this.notifyListeners(batch.accountId, batch.area, batch.changes);
  }

  private notifyListeners(accountId: string, area: StorageArea, changes: StorageChanges): void {
    for (const listener of this.listeners) {
      try { listener(accountId, area, changes); } catch {}
    }
  }

  getAccounts(): KyaraAccount[] {
    return this.accounts.map((a) => ({ ...a }));
  }

  getAccount(id: string): KyaraAccount | undefined {
    const found = this.accounts.find((a) => a.id === id);
    return found ? { ...found } : undefined;
  }

  createAccount(name: string, mode: AccountMode = 'silent'): KyaraAccount {
    const label = name.trim() || `Compte ${this.accounts.length + 1}`;
    const acc = this.makeDefaultAccount(label, mode);
    this.accounts.push(acc);
    this.seedNewAccountSettings(acc.id);
    this.config.selectedAccountId = acc.id;
    atomicWriteJson(this.accountsFile, this.accounts);
    atomicWriteJson(this.configFile, this.config);
    return { ...acc };
  }

  updateAccount(id: string, patch: { name?: string; mode?: AccountMode }): KyaraAccount | null {
    const idx = this.accounts.findIndex((a) => a.id === id);
    if (idx < 0) return null;
    const next = { ...this.accounts[idx] };
    if (typeof patch.name === 'string' && patch.name.trim()) next.name = patch.name.trim();
    if (patch.mode && ['silent', 'hybrid', 'manual'].includes(patch.mode)) next.mode = patch.mode;
    this.accounts[idx] = next;
    atomicWriteJson(this.accountsFile, this.accounts);
    return { ...next };
  }

  deleteAccount(id: string): boolean {
    if (this.accounts.length <= 1) return false;
    const idx = this.accounts.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    this.accounts.splice(idx, 1);
    const pendingTimer = this.pendingLocalTimers.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.pendingLocalTimers.delete(id);
    }
    this.localCache.delete(id);
    this.sessionCache.delete(id);
    const dir = path.join(this.accountsDir, id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    if (this.config.selectedAccountId === id) {
      this.config.selectedAccountId = this.accounts[0]?.id ?? null;
      atomicWriteJson(this.configFile, this.config);
    }
    atomicWriteJson(this.accountsFile, this.accounts);
    return true;
  }

  getConfig(): DesktopConfig {
    return {
      ...this.config,
      discord: normalizeDiscordConfig(this.config.discord),
      autoTrade: normalizeAutoTradeConfig(this.config.autoTrade)
    };
  }

  updateConfig(patch: DesktopConfigPatch): DesktopConfig {
    const nextDiscord = patch.discord
      ? normalizeDiscordConfig({ ...this.config.discord, ...patch.discord })
      : normalizeDiscordConfig(this.config.discord);
    const nextAutoTrade = patch.autoTrade
      ? normalizeAutoTradeConfig({ ...this.config.autoTrade, ...patch.autoTrade })
      : normalizeAutoTradeConfig(this.config.autoTrade);
    this.config = { ...this.config, ...patch, discord: nextDiscord, autoTrade: nextAutoTrade };
    if (this.config.selectedAccountId && !this.accounts.some((a) => a.id === this.config.selectedAccountId)) {
      this.config.selectedAccountId = this.accounts[0]?.id ?? null;
    }
    atomicWriteJson(this.configFile, this.config);
    return this.getConfig();
  }

  private getAreaMap(accountId: string, area: StorageArea): Record<string, unknown> {
    if (area === 'session') {
      let mem = this.sessionCache.get(accountId);
      if (!mem) {
        mem = {};
        this.sessionCache.set(accountId, mem);
      }
      return mem;
    }
    let data = this.localCache.get(accountId);
    if (!data) {
      const storageFile = path.join(this.accountsDir, accountId, 'storage.json');
      data = readOrRecover<Record<string, unknown>>(storageFile, {}, this.recoveredFiles);
      this.localCache.set(accountId, data);
    }
    return data;
  }

  private persistLocal(accountId: string): void {
    const filePath = path.join(this.accountsDir, accountId, 'storage.json');
    if (!this.asyncLocalPersist) {
      atomicWriteJson(filePath, this.localCache.get(accountId) || {}, true);
      return;
    }
    const existing = this.pendingLocalTimers.get(accountId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.pendingLocalTimers.delete(accountId);
      const snapshot = this.localCache.get(accountId);
      if (!snapshot) return;
      const payload = JSON.stringify(snapshot);
      const prev = this.localWriteChains.get(accountId) || Promise.resolve();
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
          const tmp = `${filePath}.${process.pid}.tmp`;
          await fs.promises.writeFile(tmp, payload, { encoding: 'utf8', flush: true });
          await fs.promises.rename(tmp, filePath);
        })
        .catch(() => {});
      this.localWriteChains.set(accountId, next);
    }, this.persistDebounceMs);
    this.pendingLocalTimers.set(accountId, timer);
  }

  /** Copies every file next to itself, for readOrRecover. */
  backupFiles(): void {
    const files: Array<[string, unknown]> = [
      [this.accountsFile, this.accounts],
      [this.configFile, this.config],
      ...this.accounts.map((a): [string, unknown] => [path.join(this.accountsDir, a.id, 'storage.json'), this.getAreaMap(a.id, 'local')])
    ];
    for (const [file, data] of files) {
      try {
        atomicWriteJson(`${file}.bak`, data, true);
      } catch (err) {
        console.warn('[KyaraPal] Copie de sécurité impossible :', err);
      }
    }
  }

  flushPendingWrites(): void {
    for (const [accountId, timer] of this.pendingLocalTimers.entries()) {
      clearTimeout(timer);
      this.pendingLocalTimers.delete(accountId);
      const data = this.localCache.get(accountId);
      if (data) {
        try {
          atomicWriteJson(path.join(this.accountsDir, accountId, 'storage.json'), data, true);
        } catch {}
      }
    }
  }

  storageGet(accountId: string, area: StorageArea, keys?: string | string[] | Record<string, unknown> | null): StoredData {
    const store = this.getAreaMap(accountId, area);
    if (keys === undefined || keys === null) return structuredClone(store);
    if (typeof keys === 'string') {
      return keys in store ? { [keys]: structuredClone(store[keys]) } : {};
    }
    if (Array.isArray(keys)) {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (k in store) out[k] = structuredClone(store[k]);
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const [k, def] of Object.entries(keys)) {
      out[k] = k in store ? structuredClone(store[k]) : structuredClone(def);
    }
    return out;
  }

  storageSet(accountId: string, area: StorageArea, items: Record<string, unknown>): void {
    const store = this.getAreaMap(accountId, area);
    const changes: StorageChanges = {};
    for (const [k, v] of Object.entries(items || {})) {
      // Stored values are replaced on write, never mutated in place: events can share them uncloned.
      const oldValue = k in store ? store[k] : undefined;
      if (v === undefined) {
        if (k in store) {
          delete store[k];
          changes[k] = { oldValue, newValue: undefined };
        }
      } else {
        const cloned = structuredClone(v);
        store[k] = cloned;
        changes[k] = { oldValue, newValue: cloned };
      }
    }
    if (area === 'local' && Object.keys(changes).length > 0) this.persistLocal(accountId);
    this.emitChanges(accountId, area, changes);
  }

  storageRemove(accountId: string, area: StorageArea, keys: string | string[]): void {
    const store = this.getAreaMap(accountId, area);
    const list = Array.isArray(keys) ? keys : [keys];
    const changes: StorageChanges = {};
    for (const k of list) {
      if (k in store) {
        changes[k] = { oldValue: store[k], newValue: undefined };
        delete store[k];
      }
    }
    if (area === 'local' && Object.keys(changes).length > 0) this.persistLocal(accountId);
    this.emitChanges(accountId, area, changes);
  }
}
