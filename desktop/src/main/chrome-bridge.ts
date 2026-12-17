import crypto from 'node:crypto';
import type { WebContents } from 'electron';
import type { AccountStore, StorageArea } from './accounts';
import { planNextDispatch, type ScheduledTask } from './scheduler';
import type { ArcadeSummary } from '../../../src/types/kyara';
import type { PilotIssue } from '../shared/types';
import { isMarketBuyEnabled, pilotSettings, type KyaraSettings } from '../../../src/types/settings';

const GAMES_COOLDOWN_MS = 3 * 60 * 1000;
/** Same pace as the extension's own market watcher (src/content/automation/market-watcher.ts). */
const MARKET_WATCH_INTERVAL_MS = 6_000;

/** A cycle that opens many boosters can be long; a late answer must not count as a failure. */
const CYCLE_TIMEOUT_MS = 5 * 60_000;
/** A pilot is reported as stuck after this many failed cycles in a row, over at least this long. */
const STUCK_AFTER_FAILURES = 3;
const STUCK_AFTER_MS = 5 * 60_000;

type TaskKind = 'cycle' | 'market' | 'games';

/** A reply from the extension in a view; its shape depends on the command and is not checked. */
export interface BridgeReply {
  ok?: boolean;
  error?: string;
  busy?: boolean;
  blocked?: unknown;
  skipped?: boolean;
  problem?: string;
  tradeId?: string;
  arcade?: ArcadeState | null;
  [key: string]: unknown;
}

type ArcadeState = Partial<ArcadeSummary> & { discordBlocked?: boolean; limitReached?: boolean; dailyLimitReached?: boolean };

interface RuntimeMessage {
  type?: string;
  title?: string;
  message?: string;
  [key: string]: unknown;
}

const isAnyMarketBuyEnabled = (settings: Partial<KyaraSettings> | undefined): boolean => isMarketBuyEnabled(pilotSettings(settings));

export function isArcadeDoneOrBlocked(arcade: ArcadeState | null | undefined): boolean {
  if (!arcade) return false;
  if (arcade.discordBlocked || arcade.limitReached || arcade.dailyLimitReached) return true;
  const dayCap = Number(arcade.dayCap || 60);
  const weekCap = Number(arcade.weekCap || 300);
  const today = Number(arcade.today || 0);
  const week = Number(arcade.week || 0);
  return (dayCap > 0 && today >= dayCap) || (weekCap > 0 && week >= weekCap);
}

/** Pure stagger offset helper so N active accounts space out API cycles rather than bursting simultaneously. */
export function computeStaggerOffsetMs(accountIndex: number, totalActive: number, intervalMs: number): number {
  if (totalActive <= 1 || accountIndex <= 0) return 0;
  return Math.round((accountIndex % totalActive) * (intervalMs / totalActive));
}

export interface BridgeHooks {
  getTargetWebContents: (accountId: string, role: 'kyara' | 'games') => WebContents | undefined;
  ensureGamesWebContents: (accountId: string) => Promise<WebContents>;
  closeGamesView: (accountId: string) => void;
  getAllAccountWebContents: (accountId: string) => WebContents[];
  openKyaraUrlForAccount: (accountId: string, url?: string) => void;
  openExternalUrl: (url: string) => void;
  notify: (title: string, message: string) => void;
  /** Loads the account's page again if it failed to load or crashed; true when it did. */
  recoverView: (accountId: string) => boolean;
  onStateDirty: () => void;
}

interface PendingRpc {
  resolve: (value: BridgeReply) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class ChromeBridge {
  private pending = new Map<string, PendingRpc>();
  /** Next deadline per `${accountId}|${kind}` task; a task never seen before is due now (plus stagger). */
  private nextDueAt = new Map<string, number>();
  private lastDispatchAt = 0;
  private schedulerStarted = false;
  private activeGamesRuns = new Map<string, Promise<BridgeReply>>();
  private gamesActiveCounts = new Map<string, number>();
  private schedulerTimer: ReturnType<typeof setTimeout> | null = null;
  private hooks!: BridgeHooks;
  /** Failed cycles in a row, per account. */
  private failures = new Map<string, PilotIssue & { count: number; notified: boolean }>();

  constructor(private readonly store: AccountStore) {}

  attachHooks(hooks: BridgeHooks): void {
    this.hooks = hooks;
    this.store.onStorageChanged((accountId, area, changes) => {
      for (const wc of this.hooks.getAllAccountWebContents(accountId)) {
        if (!wc.isDestroyed()) {
          wc.send('km:chrome:storage-changed', { accountId, area, changes });
        }
      }
      if ('settings' in changes) {
        const nextSettings = changes.settings?.newValue;
        if (nextSettings && (!nextSettings.masterEnabled || nextSettings.autoGamesEnabled === false || nextSettings.autoGamesDedicatedTab === false)) {
          if (!this.isGamesRunActive(accountId)) {
            this.hooks.closeGamesView(accountId);
          }
        }
        if (nextSettings && !nextSettings.masterEnabled) this.failures.delete(accountId);
        this.wakeScheduler();
      }
      this.hooks.onStateDirty();
    });
  }

  /** What keeps the pilot of this account from working, once it has lasted. */
  getPilotIssue(accountId: string): PilotIssue | null {
    const f = this.failures.get(accountId);
    if (!f || f.count < STUCK_AFTER_FAILURES || Date.now() - f.since < STUCK_AFTER_MS) return null;
    return { since: f.since, message: f.message, isDown: f.isDown };
  }

  private recordCycle(accountId: string, reply: BridgeReply | undefined): void {
    if (reply?.ok && reply.skipped) return;
    const message = !reply ? 'La page Kyara ne répond pas.' : reply.ok ? reply.problem : reply.error || 'Le cycle du pilote a échoué.';
    if (!message) {
      if (this.failures.delete(accountId)) this.hooks.onStateDirty();
      return;
    }
    const prev = this.failures.get(accountId);
    const next = { since: prev?.since ?? Date.now(), count: (prev?.count ?? 0) + 1, message, isDown: !reply?.ok, notified: prev?.notified ?? false };
    this.failures.set(accountId, next);
    if (!this.getPilotIssue(accountId)) return;
    if (!next.notified) {
      next.notified = true;
      const { settings } = this.store.storageGet(accountId, 'local', 'settings');
      if (settings?.notificationsEnabled !== false) {
        this.hooks.notify(`${this.store.getAccount(accountId)?.name || 'KyaraPal'} : pilote bloqué`, message);
      }
    }
    this.hooks.onStateDirty();
  }

  isGamesRunActive(accountId: string): boolean {
    return (this.gamesActiveCounts.get(accountId) || 0) > 0 || this.activeGamesRuns.has(accountId);
  }

  handleStorageGet(accountId: string, area: StorageArea, keys: string | string[] | Record<string, unknown> | null): Record<string, unknown> {
    return this.store.storageGet(accountId, area, keys);
  }

  handleStorageSet(accountId: string, area: StorageArea, items: Record<string, unknown>): void {
    this.store.storageSet(accountId, area, items);
  }

  handleStorageRemove(accountId: string, area: StorageArea, keys: string | string[]): void {
    this.store.storageRemove(accountId, area, keys);
  }

  resolveReply(reqId: string, response?: unknown, error?: string): void {
    const entry = this.pending.get(reqId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(reqId);
    if (error) entry.reject(new Error(error));
    // The extension answers with a plain object; callers read the fields they expect.
    else entry.resolve(response as BridgeReply);
  }

  sendToAccountRole(accountId: string, role: 'kyara' | 'games', message: RuntimeMessage, timeoutMs = 120_000): Promise<BridgeReply> {
    const wc = this.hooks.getTargetWebContents(accountId, role);
    if (!wc || wc.isDestroyed()) {
      return Promise.reject(new Error(`Vue ${role} indisponible pour ce compte.`));
    }
    return this.sendToWebContents(accountId, wc, message, timeoutMs);
  }

  private sendToWebContents(accountId: string, wc: WebContents, message: RuntimeMessage, timeoutMs = 120_000): Promise<BridgeReply> {
    if (wc.isDestroyed()) return Promise.reject(new Error('WebContents détruit.'));
    const reqId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error('Délai dépassé sur la commande Kyara.'));
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      wc.send('km:chrome:deliver-message', { reqId, accountId, message });
    });
  }

  async runDedicatedGamesFarm(accountId: string, message: RuntimeMessage): Promise<BridgeReply> {
    const prev = this.activeGamesRuns.get(accountId) || Promise.resolve();
    const nextCount = (this.gamesActiveCounts.get(accountId) || 0) + 1;
    this.gamesActiveCounts.set(accountId, nextCount);

    const exec = async () => {
      const wc = await this.hooks.ensureGamesWebContents(accountId);
      const res = await this.sendToWebContents(accountId, wc, message, 240_000);
      this.nextDueAt.set(`${accountId}|games`, Date.now() + GAMES_COOLDOWN_MS);
      if (isArcadeDoneOrBlocked(res?.arcade) || res?.blocked) {
        if ((this.gamesActiveCounts.get(accountId) || 0) <= 1) {
          this.hooks.closeGamesView(accountId);
        }
      }
      return res;
    };

    const runPromise = prev.catch(() => undefined).then(exec);
    this.activeGamesRuns.set(accountId, runPromise);
    try {
      return await runPromise;
    } finally {
      const remaining = Math.max(0, (this.gamesActiveCounts.get(accountId) || 1) - 1);
      this.gamesActiveCounts.set(accountId, remaining);
      if (remaining === 0 && this.activeGamesRuns.get(accountId) === runPromise) {
        this.activeGamesRuns.delete(accountId);
      }
      this.hooks.onStateDirty();
    }
  }

  async handleRuntimeMessage(accountId: string, _senderRole: string, raw: unknown): Promise<BridgeReply> {
    if (!raw || typeof raw !== 'object') return { ok: false };
    const message = raw as RuntimeMessage;
    if (message.type === 'km:notify') {
      this.hooks.notify(String(message.title || 'KyaraPal'), String(message.message || ''));
      return { ok: true };
    }
    if (message.type === 'km:open-kyara-tab') {
      this.hooks.openKyaraUrlForAccount(accountId);
      return { ok: true };
    }
    if (message.type === 'km:cmd:run-games-farm') {
      const stored = this.store.storageGet(accountId, 'local', 'settings');
      const useDedicated = stored.settings?.autoGamesDedicatedTab !== false;
      if (!useDedicated) {
        return this.sendToAccountRole(accountId, 'kyara', message, 240_000);
      }
      return this.runDedicatedGamesFarm(accountId, message);
    }
    if (message.type === 'km:cmd:close-games-tab') {
      this.hooks.closeGamesView(accountId);
      return { ok: true };
    }
    if (message.type === 'km:update-check' || message.type === 'km:update-dismiss' || message.type === 'km:update-open-store') {
      return { ok: true };
    }
    // Boosters opened until a card comes: ten at a time, for minutes.
    const reply = await this.sendToAccountRole(accountId, 'kyara', message, message.type === 'km:cmd:card-goal-run' ? 30 * 60_000 : undefined);
    // "Réessayer" on the alert: a cycle that works again clears it at once.
    if (message.type === 'km:cmd:run-cycle' && reply?.ok && !reply.problem) this.recordCycle(accountId, reply);
    return reply;
  }

  handleTabsCreate(accountId: string, url?: string): { ok: boolean } {
    if (!url) return { ok: false };
    if (url.startsWith('https://kyara.games/')) {
      this.hooks.openKyaraUrlForAccount(accountId, url);
    } else {
      this.hooks.openExternalUrl(url);
    }
    return { ok: true };
  }

  async areAccountsBusy(): Promise<boolean> {
    for (const acc of this.store.getAccounts()) {
      if (this.isGamesRunActive(acc.id)) return true;
      const wc = this.hooks.getTargetWebContents(acc.id, 'kyara');
      if (wc && !wc.isDestroyed()) {
        try {
          const res = await this.sendToWebContents(acc.id, wc, { type: 'km:prepare-update' }, 2500);
          if (res?.busy) return true;
        } catch {}
      }
    }
    return false;
  }

  startScheduler(): void {
    if (this.schedulerStarted) return;
    this.schedulerStarted = true;
    this.armScheduler(0);
  }

  /** Re-plans right away, e.g. after a settings change, instead of waiting for the current sleep. */
  wakeScheduler(): void {
    if (this.schedulerStarted) this.armScheduler(0);
  }

  private armScheduler(delayMs: number): void {
    if (this.schedulerTimer) clearTimeout(this.schedulerTimer);
    this.schedulerTimer = setTimeout(() => this.tickScheduler(), delayMs);
  }

  /** The periodic work of every active account, with its deadline and repeat interval. */
  private collectTasks(now: number): (ScheduledTask & { accountId: string; kind: TaskKind; intervalMs: number })[] {
    const active = this.store.getAccounts().filter((a) => {
      if (a.mode === 'manual') return false;
      const { settings } = this.store.storageGet(a.id, 'local', 'settings');
      return Boolean(settings?.masterEnabled);
    });
    const tasks: (ScheduledTask & { accountId: string; kind: TaskKind; intervalMs: number })[] = [];
    active.forEach((acc, i) => {
      const { settings } = this.store.storageGet(acc.id, 'local', 'settings');
      const add = (kind: TaskKind, intervalMs: number, firstStaggerMs: number) => {
        const key = `${acc.id}|${kind}`;
        let dueAt = this.nextDueAt.get(key);
        if (dueAt === undefined) {
          dueAt = now + firstStaggerMs;
          this.nextDueAt.set(key, dueAt);
        }
        tasks.push({ key, dueAt, accountId: acc.id, kind, intervalMs });
      };
      const cycleInterval = Math.max(20, Number(settings?.loopIntervalSec || 45)) * 1000;
      add('cycle', cycleInterval, computeStaggerOffsetMs(i, active.length, Math.min(cycleInterval, 15_000)));
      if (isAnyMarketBuyEnabled(settings)) add('market', MARKET_WATCH_INTERVAL_MS, 0);
      if (settings?.autoGamesEnabled !== false && settings?.autoGamesDedicatedTab !== false) {
        add('games', GAMES_COOLDOWN_MS, computeStaggerOffsetMs(i, active.length, 30_000));
      }
    });
    return tasks;
  }

  private tickScheduler(): void {
    this.schedulerTimer = null;
    const now = Date.now();
    const tasks = this.collectTasks(now);
    const plan = planNextDispatch(tasks, now, this.lastDispatchAt);
    const task = plan.run ? tasks.find((t) => t.key === plan.run) : undefined;
    if (task) {
      this.lastDispatchAt = now;
      this.nextDueAt.set(task.key, now + task.intervalMs);
      try {
        this.dispatchTask(task.accountId, task.kind);
      } catch {}
    }
    this.armScheduler(plan.wakeInMs);
  }

  private dispatchTask(accountId: string, kind: TaskKind): void {
    if (kind === 'cycle') {
      if (this.hooks.recoverView(accountId)) {
        this.recordCycle(accountId, undefined);
        return;
      }
      void this.sendToAccountRole(accountId, 'kyara', { type: 'km:alarm-tick' }, CYCLE_TIMEOUT_MS)
        .catch(() => undefined)
        .then((reply) => {
          // The player may have paused the pilot, or closed the app, while the cycle was running.
          if (this.schedulerStarted && this.store.storageGet(accountId, 'local', 'settings').settings?.masterEnabled) this.recordCycle(accountId, reply);
        });
      return;
    }
    if (kind === 'market') {
      void this.sendToAccountRole(accountId, 'kyara', { type: 'km:cmd:run-market-watch', manual: false }).catch(() => {});
      return;
    }
    const { kmDashboard } = this.store.storageGet(accountId, 'local', 'kmDashboard');
    if (isArcadeDoneOrBlocked(kmDashboard?.arcade)) {
      if (!this.isGamesRunActive(accountId)) this.hooks.closeGamesView(accountId);
      return;
    }
    if (!this.isGamesRunActive(accountId)) {
      void this.runDedicatedGamesFarm(accountId, { type: 'km:cmd:run-games-farm', manual: false }).catch(() => {});
    }
  }

  dispose(): void {
    if (this.schedulerTimer) clearTimeout(this.schedulerTimer);
    this.schedulerTimer = null;
    this.schedulerStarted = false;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Application fermée.'));
    }
    this.pending.clear();
  }
}
