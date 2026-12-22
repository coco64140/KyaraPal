import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AutoTraderService } from '../src/main/auto-trader';
import type { AccountSnapshot, AutoTradeConfig, CatalogCard } from '../src/shared/types';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-autotrader-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function makeSnap(
  id: string,
  userId: string,
  name: string,
  ownedIds: number[],
  ownedCounts: Record<number, number>,
  opts: { chakra?: number; dryRun?: boolean; paused?: boolean; mode?: 'silent' | 'manual' } = {}
): AccountSnapshot {
  return {
    account: { id, name, mode: opts.mode || 'silent', createdAt: 1 },
    settings: { dryRun: Boolean(opts.dryRun), masterEnabled: !opts.paused },
    dashboard: {
      authenticated: true,
      me: { id: userId, chakra: opts.chakra ?? 400 },
      duplicates: Object.entries(ownedCounts).map(([cid, qty]) => ({
        characterId: Number(cid),
        spare: Math.max(0, qty - 1),
        referenceMedian: Number(cid) === 101 ? 300 : 120
      }))
    },
    bestPulls: [],
    journal: [],
    cumulativeStats: null,
    pinnedCards: [],
    wishlist: [],
    ownedIds,
    ownedCounts,
    url: 'https://kyara.games/',
    loading: false,
    busy: false,
    gamesTabOpen: false,
    needsLogin: false,
    lastError: null
  };
}

const CATALOG: CatalogCard[] = [
  { id: 101, name: 'Gojo', series: 'JJK', rarity: 'M' },
  { id: 102, name: 'Sukuna', series: 'JJK', rarity: 'M' },
  { id: 103, name: 'Yuji', series: 'JJK', rarity: 'L' }
];

const DEFAULT_CFG: AutoTradeConfig = {
  enabled: true,
  allowGifts: true,
  rarities: ['C', 'U', 'R', 'E', 'L', 'M'],
  safeGiftLimit48h: 2800,
  minCounterChakra: 1,
  maxTradesPerCycle: 6
};

describe('AutoTraderService', () => {
  it('executes 1-for-1 swaps and 1-Chakra gifts end-to-end and persists the 48h gift ledger', async () => {
    const dir = makeTempDir();
    const calls: Array<{ acc: string; cmd: Record<string, unknown> }> = [];
    const main = makeSnap('a1', 'uid-1', 'Main', [101, 103], { 101: 2, 103: 2 });
    const smurf = makeSnap('a2', 'uid-2', 'Smurf', [102], { 102: 2 });

    const service = new AutoTraderService({
      baseDir: dir,
      getConfig: () => DEFAULT_CFG,
      getSnapshots: () => [main, smurf],
      getCatalog: () => CATALOG,
      sendCommand: async (acc, cmd) => {
        calls.push({ acc, cmd });
        if (cmd.type === 'km:cmd:trade-create') return { ok: true, tradeId: `tr-${calls.length}` };
        return { ok: true };
      },
      onStateChanged: () => {}
    });

    const status = await service.runCycle({ manual: true });

    // Swap (101 <-> 102) + 1 gift (103 -> Smurf with 1 Chakra counter-offer)
    expect(status.completedTotal).toBe(2);
    expect(status.cardsTransferredTotal).toBe(3);
    expect(status.valueExchangedTotal).toBe(540); // (300 + 120) swap + 120 gift
    expect(status.rarityCounts).toEqual({ M: 2, L: 1 });
    expect(status.recentHistory).toHaveLength(2);
    expect(status.quotaUsed48h).toBe(119); // 120 - 1 Chakra counter-offer
    expect(calls.some((c) => c.cmd.type === 'km:cmd:trade-create' && (c.cmd.want as { chakra?: number }).chakra === 1)).toBe(true);
    expect(calls.some((c) => c.cmd.type === 'km:cmd:trade-accept')).toBe(true);

    // Reloading service from same baseDir preserves the 48h ledger & persistent transfer history
    const reloaded = new AutoTraderService({
      baseDir: dir,
      getConfig: () => DEFAULT_CFG,
      getSnapshots: () => [main, smurf],
      getCatalog: () => CATALOG,
      sendCommand: async () => ({ ok: true }),
      onStateChanged: () => {}
    });
    const stReloaded = reloaded.getStatus();
    expect(stReloaded.quotaUsed48h).toBe(119);
    expect(stReloaded.completedTotal).toBe(2);
    expect(stReloaded.cardsTransferredTotal).toBe(3);
  });

  it('makes no automatic trade while a pilot is paused, even one paused midway', async () => {
    const run = async (manual: boolean, smurfPaused: boolean, pauseAfterFirst = false) => {
      const smurf = makeSnap('a2', 'uid-2', 'Smurf', [102], { 102: 2 }, { paused: smurfPaused });
      let created = 0;
      const service = new AutoTraderService({
        baseDir: makeTempDir(),
        getConfig: () => DEFAULT_CFG,
        getSnapshots: () => [makeSnap('a1', 'uid-1', 'Main', [101, 103], { 101: 2, 103: 2 }), smurf],
        getCatalog: () => CATALOG,
        sendCommand: async (_acc, cmd) => {
          if (cmd.type === 'km:cmd:trade-create') created += 1;
          if (pauseAfterFirst) smurf.settings.masterEnabled = false;
          return { ok: true, tradeId: `tr-${created}` };
        },
        onStateChanged: () => {}
      });
      const status = await service.runCycle({ manual });
      return { created, message: status.lastMessage };
    };
    expect((await run(false, false)).created).toBe(2);
    expect(await run(false, true)).toMatchObject({ created: 0, message: expect.stringContaining('En pause') });
    expect((await run(false, false, true)).created).toBe(1);
    expect((await run(true, true)).created).toBe(2);
  });

  it('rolls back pending trade via trade-cancel if accept fails, and ignores dryRun accounts', async () => {
    const dir = makeTempDir();
    const calls: Array<{ acc: string; cmd: Record<string, unknown> }> = [];
    const main = makeSnap('a1', 'uid-1', 'Main', [101], { 101: 2 });
    const smurfDry = makeSnap('a2', 'uid-2', 'Smurf', [], {}, { dryRun: true });

    const drySvc = new AutoTraderService({
      baseDir: dir,
      getConfig: () => DEFAULT_CFG,
      getSnapshots: () => [main, smurfDry],
      getCatalog: () => CATALOG,
      sendCommand: async (acc, cmd) => {
        calls.push({ acc, cmd });
        return { ok: true };
      },
      onStateChanged: () => {}
    });
    await drySvc.runCycle({ manual: true });
    expect(calls).toHaveLength(0);

    const smurfLive = makeSnap('a2', 'uid-2', 'Smurf', [102], {});
    const failSvc = new AutoTraderService({
      baseDir: dir,
      getConfig: () => DEFAULT_CFG,
      getSnapshots: () => [main, smurfLive],
      getCatalog: () => CATALOG,
      sendCommand: async (acc, cmd) => {
        calls.push({ acc, cmd });
        if (cmd.type === 'km:cmd:trade-create') return { ok: true, tradeId: 'tr-rollback' };
        if (cmd.type === 'km:cmd:trade-accept') return { ok: false, error: 'Limite de dons 48h atteinte' };
        return { ok: true };
      },
      onStateChanged: () => {}
    });

    const st = await failSvc.runCycle({ manual: true });
    expect(st.completedTotal).toBe(0);
    expect(st.quotaUsed48h).toBe(0);
    expect(st.lastMessage).toContain('Limite de dons 48h');
    expect(calls.some((c) => c.cmd.type === 'km:cmd:trade-cancel' && c.cmd.tradeId === 'tr-rollback')).toBe(true);
  });

  it('sends chakra as a trade against 1 chakra: the payer offers, the receiver accepts, no card moves, within the 48h cap', async () => {
    const calls: Array<{ acc: string; cmd: Record<string, unknown> }> = [];
    const main = makeSnap('a1', 'uid-1', 'Main', [101], { 101: 1 }, { chakra: 5000 });
    const smurf = makeSnap('a2', 'uid-2', 'Smurf', [101], { 101: 1 }, { chakra: 1 });
    const service = new AutoTraderService({
      baseDir: makeTempDir(),
      getConfig: () => DEFAULT_CFG,
      getSnapshots: () => [main, smurf],
      getCatalog: () => CATALOG,
      sendCommand: async (acc, cmd) => {
        calls.push({ acc, cmd });
        return cmd.type === 'km:cmd:trade-create' ? { ok: true, tradeId: 'tr-1' } : { ok: true };
      },
      onStateChanged: () => {}
    });
    const left = service.chakraQuotaLeft();
    expect(await service.transferChakra('a1', 'a2', left + 1)).toMatchObject({ ok: false, error: expect.stringContaining('Plafond') });
    expect(await service.transferChakra('a1', 'a2', 1000)).toEqual({ ok: true });
    expect(calls).toEqual([
      { acc: 'a1', cmd: expect.objectContaining({ type: 'km:cmd:trade-create', toUserId: 'uid-2', give: { cards: [], chakra: 1000 }, want: { cards: [], chakra: 1 } }) },
      { acc: 'a2', cmd: expect.objectContaining({ type: 'km:cmd:trade-accept', tradeId: 'tr-1' }) }
    ]);
    expect(service.chakraQuotaLeft()).toBe(left - 1000);
    expect((await service.transferChakra('a2', 'a1', 100)).error).toContain("n'a pas assez de chakra");
    expect((await service.transferChakra('a1', 'a2', 1)).error).toContain('Montant invalide');
    smurf.dashboard!.me!.chakra = 0;
    expect((await service.transferChakra('a1', 'a2', 100)).error).toContain('au moins 1 ◆');
  });
});
