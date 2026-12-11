import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
import { evaluateDeal } from '../src/lib/analytics/deals';
import { evaluateDuplicate } from '../src/lib/analytics/duplicates';
import { DEFAULT_RECYCLE_VALUES } from '../src/lib/analytics/constants';
import {
  DEFAULT_SETTINGS,
  isRarityAllowedForAutoSell,
  mergeSettings,
  normalizeSettings
} from '../src/types/settings';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../src/content/api', () => ({ kyaraApi: mocks.api }));
vi.mock('../src/content/cache', () => ({ runtimeCache: {} }));
vi.mock('../src/content/automation/auto-buy', () => ({
  executeAutoBuy: vi.fn().mockResolvedValue({ boughtCount: 0, dealsFound: 0 })
}));

describe('GitHub Issue #7 — Conservative Flip estimation on bearish markets', () => {
  it('anchors below today median/lastPrice and applies bearish haircut so Nana/Hinata profit is never overestimated', () => {
    // Issue #7 scenario: Nana Komatsu bought 140, median7d ~235, median30d ~260, today's median/lastPrice 216
    const nana = evaluateDeal(
      {
        id: 'nana-1',
        status: 'active',
        isMine: false,
        characterId: 901,
        type: 'fixed',
        price: 140,
        character: { id: 901, name: 'Nana Komatsu', rarity: 'L' }
      },
      { median7d: 235, median30d: 260, median24h: 216, lastPrice: 216, sales7d: 8 },
      new Set([901]),
      DEFAULT_SETTINGS
    );

    expect(nana).not.toBeNull();
    // Target resale must never exceed today's median (216) and stays realistic for a bearish 48h window
    expect(nana!.targetResalePrice!).toBeLessThan(216);
    expect(nana!.flipProfit!).toBeLessThan(45);
    expect(nana!.flipProfit!).toBeGreaterThan(20);
  });

  it('caps targetResalePrice below competing live listings when provided by scanner', () => {
    const hinata = evaluateDeal(
      {
        id: 'hinata-1',
        status: 'active',
        isMine: false,
        characterId: 902,
        type: 'fixed',
        price: 150,
        character: { id: 902, name: 'Hinata Hyuuga', rarity: 'L' }
      },
      { median7d: 250, median30d: 260, median24h: 221, competingLowestFixed: 205, sales7d: 6 },
      new Set([902]),
      DEFAULT_SETTINGS
    );

    expect(hinata).not.toBeNull();
    expect(hinata!.targetResalePrice!).toBeLessThanOrEqual(204);
    expect(hinata!.flipProfit!).toBeLessThanOrEqual(40);
  });
});

describe('GitHub Issue #6 — Per-rarity auto-sell selection (exclude Epics E or any rarity)', () => {
  it('excludes Epic cards from canAutoSell when E is removed from autoSellRarities while keeping C/U/R', () => {
    const custom = normalizeSettings({ autoSellRarities: ['C', 'U', 'R'] });
    expect(custom.autoSellRarities).toEqual(['C', 'U', 'R']);
    expect(isRarityAllowedForAutoSell('E', custom)).toBe(false);
    expect(isRarityAllowedForAutoSell('R', custom)).toBe(true);

    const epicEval = evaluateDuplicate(
      { id: 301, name: 'Epic Tradeable', rarity: 'E' },
      { characterId: 301, qty: 2, locked: 0 },
      { median7d: 60, lowestFixed: 58, sales7d: 8 },
      DEFAULT_RECYCLE_VALUES,
      custom
    );
    expect(epicEval.verdict).toBe('VENDRE');
    expect(epicEval.canAutoSell).toBe(false);

    const rareEval = evaluateDuplicate(
      { id: 302, name: 'Rare Duplicate', rarity: 'R' },
      { characterId: 302, qty: 2, locked: 0 },
      { median7d: 20, lowestFixed: 19, sales7d: 10 },
      DEFAULT_RECYCLE_VALUES,
      custom
    );
    expect(rareEval.canAutoSell).toBe(true);
  });

  it('keeps autoSellRarities synchronized with legacy autoSellIncludeL/M toggles', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { autoSellIncludeL: true });
    expect(merged.autoSellRarities).toContain('L');
    expect(merged.autoSellIncludeL).toBe(true);

    const droppedE = mergeSettings(merged, { autoSellRarities: ['C', 'U', 'R'] });
    expect(droppedE.autoSellIncludeL).toBe(false);
    expect(droppedE.autoSellRarities).toEqual(['C', 'U', 'R']);
  });
});

describe('GitHub Issue #5 — Persistent auto-buy history survives high-volume journal events', () => {
  beforeEach(() => {
    vi.resetModules();
    mockLocks();
  });

  it('retains up to 500 journal entries AND preserves kmBuyHistory separately when noisy events roll in', async () => {
    const { data } = mockChrome();
    const { appendJournal, JOURNAL_MAX, BUY_HISTORY_MAX } = await import('../src/content/journal');
    expect(JOURNAL_MAX).toBe(500);
    expect(BUY_HISTORY_MAX).toBe(500);

    await appendJournal('buy', 'Achat auto : Naruto [L] pour 120 ◆', {
      characterId: 10,
      name: 'Naruto',
      rarity: 'L',
      price: 120,
      mode: 'flip'
    });
    await appendJournal('buy', '[SIMULATION] Achèterait Test [R] à 5 ◆', {
      dryRun: true,
      characterId: 11,
      name: 'Test',
      rarity: 'R',
      price: 5
    });

    // Simulate hundreds of sales/recycle/booster events overnight
    data.kmJournal = Array.from({ length: 499 }, (_, i) => ({
      id: `noise-${i}`,
      ts: Date.now() - i * 1000,
      type: 'sell',
      message: `Vente #${i}`
    }));
    await appendJournal('sell', 'Vente récente qui pousse hors de kmJournal');

    expect(data.kmJournal).toHaveLength(500);
    expect(data.kmJournal.some((e) => e.message.includes('Naruto'))).toBe(false);
    // Dedicated persistent kmBuyHistory still preserves the real buy (and excludes dryRun)
    expect(data.kmBuyHistory).toHaveLength(1);
    expect(data.kmBuyHistory?.[0]).toMatchObject({
      characterId: 10,
      name: 'Naruto',
      rarity: 'L',
      price: 120,
      mode: 'flip'
    });
  });
});

describe('GitHub Issue #4 — Multi-account rate-limit guards & safe mode', () => {
  beforeEach(() => {
    vi.resetModules();
    mockChrome();
    mockLocks();
  });

  it('skips automatic market watcher ticks during 429 API cooldown and spaces multi-account safe ticks', async () => {
    const { state } = await import('../src/content/state');
    const { runMarketWatchTick } = await import('../src/content/automation/market-watcher');
    const { executeAutoBuy } = await import('../src/content/automation/auto-buy');
    vi.mocked(executeAutoBuy).mockClear();

    state.currentSettings = normalizeSettings({
      masterEnabled: true,
      autoMarketEnabled: true,
      multiAccountSafeMode: true
    });
    expect(state.currentSettings.multiAccountSafeMode).toBe(true);

    // 1. Active 429 cooldown must skip auto tick
    state.apiCooldownUntil = Date.now() + 20_000;
    const cooled = await runMarketWatchTick({ manual: false });
    expect(cooled.skipped).toBe(true);
    expect(executeAutoBuy).not.toHaveBeenCalled();

    // 2. First tick runs once cooldown expires, immediate 2nd tick within 20s is skipped in multiAccountSafeMode
    state.apiCooldownUntil = 0;
    const first = await runMarketWatchTick({ manual: false });
    expect(first.skipped).not.toBe(true);
    expect(executeAutoBuy).toHaveBeenCalledTimes(1);

    const secondImmediate = await runMarketWatchTick({ manual: false });
    expect(secondImmediate.skipped).toBe(true);
    expect(executeAutoBuy).toHaveBeenCalledTimes(1);
  });
});
