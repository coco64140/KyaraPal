import fs from 'node:fs';
import type { WebContents } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountStore } from '../src/main/accounts';
import { ChromeBridge, computeStaggerOffsetMs, isArcadeDoneOrBlocked } from '../src/main/chrome-bridge';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

interface DeliverPayload {
  reqId: string;
  accountId: string;
  message: { type: string; manual?: boolean };
}

interface FakeWc {
  isDestroyed: () => boolean;
  send: (ch: string, payload: DeliverPayload) => void;
}

function createFakeWc(onDeliver?: (payload: DeliverPayload, wc: FakeWc) => void) {
  const sent: Array<{ ch: string; payload: DeliverPayload }> = [];
  const wc: FakeWc = {
    isDestroyed: () => false,
    send: (ch: string, payload: DeliverPayload) => {
      sent.push({ ch, payload });
      if (ch === 'km:chrome:deliver-message' && onDeliver) onDeliver(payload, wc);
    }
  };
  // Only isDestroyed and send are used by the bridge.
  return { wc: wc as unknown as WebContents, sent };
}

describe('ChromeBridge multi-account isolation & helpers', () => {
  it('routes runtime messages strictly to the sender account WebContents without cross-account leakage', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-bridge-'));
    tmpDirs.push(dir);
    const store = new AccountStore(dir);
    const acc1 = store.getAccounts()[0];
    const acc2 = store.createAccount('Compte 2');
    const bridge = new ChromeBridge(store);

    const wc1 = createFakeWc((payload) => {
      bridge.resolveReply(payload.reqId, { ok: true, owner: acc1.id });
    });
    const wc2 = createFakeWc((payload) => {
      bridge.resolveReply(payload.reqId, { ok: true, owner: acc2.id });
    });

    bridge.attachHooks({
      getTargetWebContents: (id) => (id === acc1.id ? wc1.wc : wc2.wc),
      ensureGamesWebContents: async (id) => (id === acc1.id ? wc1.wc : wc2.wc),
      closeGamesView: vi.fn(),
      getAllAccountWebContents: (id) => [id === acc1.id ? wc1.wc : wc2.wc],
      openKyaraUrlForAccount: vi.fn(),
      openExternalUrl: vi.fn(),
      notify: vi.fn(),
      recoverView: () => false,
      onStateDirty: vi.fn()
    });

    const res1 = await bridge.handleRuntimeMessage(acc1.id, 'cockpit', { type: 'km:cmd:get-state' });
    const res2 = await bridge.handleRuntimeMessage(acc2.id, 'cockpit', { type: 'km:cmd:get-state' });

    expect(res1.owner).toBe(acc1.id);
    expect(res2.owner).toBe(acc2.id);
    expect(wc1.sent).toHaveLength(1);
    expect(wc2.sent).toHaveLength(1);
    expect(wc1.sent[0].payload.accountId).toBe(acc1.id);
    expect(wc2.sent[0].payload.accountId).toBe(acc2.id);
    bridge.dispose();
  });

  it('serializes dedicated games farm per account and preserves open games view until last queued run finishes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-bridge-games-'));
    tmpDirs.push(dir);
    const store = new AccountStore(dir);
    const acc1 = store.getAccounts()[0];
    const bridge = new ChromeBridge(store);
    const closeGamesView = vi.fn();

    let calls = 0;
    const gWc = createFakeWc((payload) => {
      calls += 1;
      const delay = calls === 1 ? 30 : 10;
      setTimeout(() => {
        bridge.resolveReply(payload.reqId, { ok: true, arcade: { today: 60, dayCap: 60 }, call: calls });
      }, delay);
    });

    bridge.attachHooks({
      getTargetWebContents: () => gWc.wc,
      ensureGamesWebContents: async () => gWc.wc,
      closeGamesView,
      getAllAccountWebContents: () => [gWc.wc],
      openKyaraUrlForAccount: vi.fn(),
      openExternalUrl: vi.fn(),
      notify: vi.fn(),
      recoverView: () => false,
      onStateDirty: vi.fn()
    });

    const p1 = bridge.runDedicatedGamesFarm(acc1.id, { type: 'km:cmd:run-games-farm', manual: false });
    const p2 = bridge.runDedicatedGamesFarm(acc1.id, { type: 'km:cmd:run-games-farm', manual: true });
    expect(bridge.isGamesRunActive(acc1.id)).toBe(true);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.call).toBe(1);
    expect(r2.call).toBe(2);
    // First run sees remaining active count > 1 so does not close mid-manual run; second run closes cleanly once done.
    expect(closeGamesView).toHaveBeenCalledTimes(1);
    expect(bridge.isGamesRunActive(acc1.id)).toBe(false);
    bridge.dispose();
  });

  it('computes stagger offsets and arcade limits accurately', () => {
    expect(computeStaggerOffsetMs(0, 3, 15_000)).toBe(0);
    expect(computeStaggerOffsetMs(1, 3, 15_000)).toBe(5_000);
    expect(computeStaggerOffsetMs(2, 3, 15_000)).toBe(10_000);
    expect(isArcadeDoneOrBlocked({ today: 60, dayCap: 60 })).toBe(true);
    expect(isArcadeDoneOrBlocked({ week: 300, weekCap: 300 })).toBe(true);
    expect(isArcadeDoneOrBlocked({ today: 20, dayCap: 60, week: 100, weekCap: 300 })).toBe(false);
  });

  it('drives every account from one queue: cycles and market ticks spaced by the dispatch gap, games off when disabled', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-bridge-'));
      tmpDirs.push(dir);
      const store = new AccountStore(dir);
      const acc1 = store.getAccounts()[0];
      const acc2 = store.createAccount('Compte 2');
      const acc3 = store.createAccount('Manuel');
      const base = { masterEnabled: true, loopIntervalSec: 20, autoGamesEnabled: false };
      store.storageSet(acc1.id, 'local', { settings: { ...base, autoMarketEnabled: true } });
      store.storageSet(acc2.id, 'local', { settings: base });
      store.updateAccount(acc3.id, { mode: 'manual' });
      store.storageSet(acc3.id, 'local', { settings: base });

      const bridge = new ChromeBridge(store);
      const log: Array<{ at: number; acc: string; type: string; manual?: boolean }> = [];
      const wcFor = (accId: string) =>
        createFakeWc((payload) => {
          log.push({ at: Date.now(), acc: accId, type: payload.message.type, manual: payload.message.manual });
          bridge.resolveReply(payload.reqId, { ok: true });
        }).wc;
      const wcs = new Map([acc1.id, acc2.id, acc3.id].map((id) => [id, wcFor(id)]));
      bridge.attachHooks({
        getTargetWebContents: (id) => wcs.get(id),
        ensureGamesWebContents: async (id) => wcs.get(id)!,
        closeGamesView: vi.fn(),
        getAllAccountWebContents: (id) => [wcs.get(id)!],
        openKyaraUrlForAccount: vi.fn(),
        openExternalUrl: vi.fn(),
        notify: vi.fn(),
        recoverView: () => false,
        onStateDirty: vi.fn()
      });

      bridge.startScheduler();
      await vi.advanceTimersByTimeAsync(60_000);
      bridge.dispose();

      expect(log.some((e) => e.acc === acc3.id)).toBe(false);
      expect(log.some((e) => e.type === 'km:cmd:run-games-farm')).toBe(false);
      for (let k = 1; k < log.length; k += 1) expect(log[k].at - log[k - 1].at).toBeGreaterThanOrEqual(1_000);
      const cycles = (id: string) => log.filter((e) => e.acc === id && e.type === 'km:alarm-tick').length;
      // 20 s cycles over 60 s: 3 or 4 each; the second account starts later (stagger).
      for (const id of [acc1.id, acc2.id]) expect(cycles(id)).toBeGreaterThanOrEqual(3);
      for (const id of [acc1.id, acc2.id]) expect(cycles(id)).toBeLessThanOrEqual(4);
      const firstCycle = (id: string) => log.find((e) => e.acc === id && e.type === 'km:alarm-tick')!.at;
      expect(firstCycle(acc2.id) - firstCycle(acc1.id)).toBeGreaterThanOrEqual(5_000);
      const market = log.filter((e) => e.type === 'km:cmd:run-market-watch');
      expect(market.every((e) => e.acc === acc1.id && e.manual === false)).toBe(true);
      expect(market.length).toBeGreaterThanOrEqual(9);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a pilot whose cycles keep failing, once, until one works again', async () => {
    vi.useFakeTimers();
    try {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-bridge-stuck-'));
      tmpDirs.push(dir);
      const store = new AccountStore(dir);
      const { id } = store.getAccounts()[0];
      store.storageSet(id, 'local', { settings: { masterEnabled: true, loopIntervalSec: 60, autoGamesEnabled: false } });
      const bridge = new ChromeBridge(store);
      const answers = { down: { ok: false, error: 'Kyara est injoignable.' }, task: { ok: true, problem: 'Vente refusée' }, busy: { ok: true, skipped: true }, fine: { ok: true } };
      let mode: keyof typeof answers = 'down';
      const { wc } = createFakeWc((payload) => bridge.resolveReply(payload.reqId, answers[mode]));
      const notify = vi.fn();
      let isPageDead = false;
      bridge.attachHooks({
        getTargetWebContents: () => wc, ensureGamesWebContents: async () => wc, closeGamesView: vi.fn(), getAllAccountWebContents: () => [],
        openKyaraUrlForAccount: vi.fn(), openExternalUrl: vi.fn(), notify, recoverView: () => isPageDead, onStateDirty: vi.fn()
      });
      bridge.startScheduler();

      await vi.advanceTimersByTimeAsync(4 * 60_000);
      expect(bridge.getPilotIssue(id)).toBeNull();
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(bridge.getPilotIssue(id)).toMatchObject({ message: 'Kyara est injoignable.', isDown: true });
      mode = 'busy';
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(bridge.getPilotIssue(id)).not.toBeNull();
      mode = 'task';
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(bridge.getPilotIssue(id)).toMatchObject({ message: 'Vente refusée', isDown: false });
      expect(notify).toHaveBeenCalledTimes(1);
      mode = 'fine';
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(bridge.getPilotIssue(id)).toBeNull();

      isPageDead = true;
      await vi.advanceTimersByTimeAsync(8 * 60_000);
      expect(bridge.getPilotIssue(id)).not.toBeNull();
      store.storageSet(id, 'local', { settings: { masterEnabled: false } });
      expect(bridge.getPilotIssue(id)).toBeNull();
      bridge.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
