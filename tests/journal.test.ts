import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockChrome, mockLocks } from './chrome';
vi.mock('../src/content/cache', () => ({ runtimeCache: {} }));

describe('durable operation records', () => {
  beforeEach(() => { vi.resetModules(); mockLocks(); });
  it('does not lose simultaneous journal entries or metric increments', async () => {
    const { data } = mockChrome();
    const { appendJournal, recordCumulativeMetric } = await import('../src/content/journal');
    await Promise.all(Array.from({ length: 8 }, (_, index) => appendJournal('info', `entry-${index}`)));
    await Promise.all(Array.from({ length: 8 }, () => recordCumulativeMetric({ cardsRecycled: 1 })));
    expect(data.kmJournal).toHaveLength(8);
    expect(data.kmCumulativeStats?.cardsRecycled).toBe(8);
  });
  it('counts the same confirmed sale once across two refreshes', async () => {
    const { data } = mockChrome();
    const { recordConfirmedSale } = await import('../src/content/journal');
    const results = await Promise.all([recordConfirmedSale('sale-1', { name: 'A', price: 100 }), recordConfirmedSale('sale-1', { name: 'A', price: 100 })]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(data.kmCumulativeStats).toMatchObject({ cardsSold: 1, chakraFromSales: 93 });
  });

  it('counts what cards cost, starting from the purchases made before the counter existed', async () => {
    const { data } = mockChrome({
      kmCumulativeStats: { chakraFromSales: 500, startedAt: 1_000 },
      kmBuyHistory: [{ ts: 2_000, price: 40 }, { ts: 500, price: 999 }]
    });
    const { appendJournal } = await import('../src/content/journal');
    await appendJournal('buy', 'Achat', { price: 60 });
    await appendJournal('buy', '[SIMULATION] Achat', { price: 70, dryRun: true });
    await appendJournal('buy', 'Achat', { price: 10 });
    expect(data.kmCumulativeStats).toMatchObject({ chakraFromSales: 500, chakraSpent: 110 });
  });

  it('deduplicates concurrent/repeated recordBestPulls calls for the same pullId or pullFingerprint and upgrades Booster Live', async () => {
    const { data } = mockChrome();
    const { recordBestPulls } = await import('../src/content/journal');
    const cards = [
      { id: 5001, name: 'Gojo Satoru', rarity: 'M', series: 'JJK', isNew: true, medianPrice: 2400 },
      { id: 101, name: 'Common Card', rarity: 'C', series: 'Other', isNew: false }
    ];

    await Promise.all([
      recordBestPulls(cards, 'Booster Live', { pullId: 'pull-abc-1' }),
      recordBestPulls(cards, 'Pack Éveil', { pullId: 'pull-abc-1' })
    ]);
    expect(data.kmBestPulls).toHaveLength(1);
    expect(data.kmBestPulls?.[0]).toMatchObject({
      characterId: 5001,
      packName: 'Pack Éveil',
      pullId: 'pull-abc-1',
      occurrenceIndex: 0
    });

    // Different pullId but identical card fingerprint seconds later is also deduplicated
    await recordBestPulls(cards, 'Booster Live', { pullId: 'pull-abc-2' });
    expect(data.kmBestPulls).toHaveLength(1);
  });

  it('blocks a second isNew:true record for the same character within 120s even with another filler card', async () => {
    const { data } = mockChrome();
    const { recordBestPulls } = await import('../src/content/journal');

    await recordBestPulls(
      [{ id: 7007, name: 'Yuta Okkotsu', rarity: 'M', isNew: true, medianPrice: 1800 }],
      'Booster Live',
      { pullId: 'p-1' }
    );
    await recordBestPulls(
      [
        { id: 7007, name: 'Yuta Okkotsu', rarity: 'M', isNew: true, medianPrice: 1800 },
        { id: 102, name: 'Filler', rarity: 'C', isNew: false }
      ],
      'Shōnen Mix',
      { pullId: 'p-2' }
    );

    expect(data.kmBestPulls).toHaveLength(1);
  });

  it('keeps 2 legitimate copies inside one pack and 2 genuinely distinct booster pulls', async () => {
    const { data } = mockChrome();
    const { recordBestPulls } = await import('../src/content/journal');

    // Pack #1: 2 copies of the same Legendary inside a x10 opening
    await recordBestPulls(
      [
        { id: 8001, name: 'Tengen Uzui', rarity: 'L', isNew: true, medianPrice: 600 },
        { id: 8001, name: 'Tengen Uzui', rarity: 'L', isNew: false, medianPrice: 600 }
      ],
      'Shōnen Mix',
      { pullId: 'pack-1' }
    );
    expect(data.kmBestPulls).toHaveLength(2);
    expect(data.kmBestPulls?.map((p) => p.occurrenceIndex).sort()).toEqual([0, 1]);

    // Pack #2: genuinely different pullId + different card composition + isNew:false
    await recordBestPulls(
      [
        { id: 8001, name: 'Tengen Uzui', rarity: 'L', isNew: false, medianPrice: 600 },
        { id: 9002, name: 'Rare Filler', rarity: 'R', isNew: false, medianPrice: 30 }
      ],
      'Pack Éveil',
      { pullId: 'pack-2' }
    );
    expect(data.kmBestPulls?.filter((p) => p.characterId === 8001)).toHaveLength(3);
  });

  it('persists isManual: true when flagged, leaving automated pulls unmarked', async () => {
    const { data } = mockChrome();
    const { recordBestPulls } = await import('../src/content/journal');

    await recordBestPulls(
      [{ id: 9101, name: 'Prestige Mythic', rarity: 'M', isNew: true, medianPrice: 2500 }],
      'Prestige Pack',
      { pullId: 'manual-1', isManual: true }
    );
    await recordBestPulls(
      [{ id: 9102, name: 'Auto Legendary', rarity: 'L', isNew: false, medianPrice: 400 }],
      'Shōnen Mix',
      { pullId: 'auto-1' }
    );

    const manual = data.kmBestPulls?.find((p) => p.characterId === 9101);
    const auto = data.kmBestPulls?.find((p) => p.characterId === 9102);
    expect(manual?.isManual).toBe(true);
    expect(auto?.isManual).toBeUndefined();
  });

  it('keeps one line for an error that repeats', async () => {
    const { data } = mockChrome();
    const { appendJournal } = await import('../src/content/journal');
    await appendJournal('sell', 'Vendu');
    for (let i = 0; i < 5; i += 1) await appendJournal('error', 'Kyara est injoignable.');
    await appendJournal('sell', 'Vendu');
    await appendJournal('sell', 'Vendu');
    expect((data.kmJournal as Array<{ type: string }>).map((e) => e.type)).toEqual(['sell', 'sell', 'error', 'sell']);
  });
});
