import { describe, expect, it, vi } from 'vitest';
import type { DiscordConfig } from '../src/shared/types';
import {
  buildDiscordWebhookPayload,
  DEFAULT_DISCORD_CONFIG,
  DEFAULT_TEST_IMAGE_URL,
  DiscordDropNotifier,
  isUsableCardImageUrl,
  renderDiscordTemplate,
  validateDiscordEndpoint
} from '../src/main/discord-webhook';

describe('Discord Drop Webhook & Relay Notifier', () => {
  it('renders custom templates safely with pseudo, card, rarity, series, price, pack, pity, and mention', () => {
    const msg = renderDiscordTemplate(
      'Yo {pseudo} ({mention}) vient de drop {card} [{rarityCode}] ({rarity}) - {series} | {price} dans {pack} | Pitié {pity} {newBadge}',
      { displayName: 'Etienne', mentionUserId: '123456789' },
      {
        characterId: 127691,
        name: 'Satoru Gojou',
        rarity: 'M',
        series: 'JUJUTSU KAISEN',
        packName: 'Pack Éveil',
        medianPrice: 950,
        isNew: true,
        accountName: 'Compte 1',
        pity: 242
      }
    );
    expect(msg).toContain('Etienne');
    expect(msg).toContain('<@123456789>');
    expect(msg).toContain('Satoru Gojou');
    expect(msg).toContain('[M] (Mythique)');
    expect(msg).toContain('950 ◆');
    expect(msg).toContain('242/250');
    expect(msg).toContain('NOUVELLE');
  });

  it('uses compact card thumbnail by default, supports largeImage opt-in, and skips dead cdn.kyara.games/cards URLs', () => {
    expect(isUsableCardImageUrl('https://cdn.kyara.games/cards/1.webp')).toBe(false);
    expect(isUsableCardImageUrl(DEFAULT_TEST_IMAGE_URL)).toBe(true);

    const compactCfg = {
      ...DEFAULT_DISCORD_CONFIG,
      enabled: true,
      webhookUrl: 'https://discord.com/api/webhooks/111/secret',
      displayName: 'Etienne',
      mentionUserId: '999'
    };
    const drop = {
      characterId: 40,
      name: 'Luffy Monkey',
      rarity: 'M',
      series: 'ONE PIECE',
      packName: 'Shōnen Mix',
      medianPrice: 1200,
      isNew: false,
      image: 'https://s4.anilist.co/file/anilistcdn/character/large/b40-test.png',
      accountName: 'Main',
      pity: 10
    };

    const compactPayload = buildDiscordWebhookPayload(compactCfg, drop);
    expect(compactPayload.username).toBe('KyaraPal ✨');
    expect(compactPayload.allowed_mentions).toEqual({ parse: [], users: ['999'] });
    expect(compactPayload.embeds[0].color).toBe(0xf43f5e);
    expect(compactPayload.embeds[0].url).toBe('https://kyara.games/wiki/40');
    expect(compactPayload.embeds[0].thumbnail).toEqual({ url: drop.image });
    expect(compactPayload.embeds[0].image).toBeUndefined();

    const largePayload = buildDiscordWebhookPayload({ ...compactCfg, largeImage: true }, drop);
    expect(largePayload.embeds[0].image).toEqual({ url: drop.image });
    expect(largePayload.embeds[0].thumbnail).toBeUndefined();
  });

  it('validates direct Discord webhooks and community relay URLs', () => {
    expect(validateDiscordEndpoint(DEFAULT_DISCORD_CONFIG).ok).toBe(false);
    expect(
      validateDiscordEndpoint({
        ...DEFAULT_DISCORD_CONFIG,
        mode: 'webhook',
        webhookUrl: 'https://discord.com/api/webhooks/123456/abcdef_token'
      })
    ).toEqual({ ok: true, url: 'https://discord.com/api/webhooks/123456/abcdef_token' });
    expect(
      validateDiscordEndpoint({
        ...DEFAULT_DISCORD_CONFIG,
        mode: 'relay',
        relayUrl: 'https://votre-relais.workers.dev/drop'
      })
    ).toEqual({ ok: true, url: 'https://votre-relais.workers.dev/drop' });
  });

  it('resolves missing/dead card image via AniList GraphQL fallback, deduplicates pulls, and includes real image in test drop', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === 'https://graphql.anilist.co') {
        return new Response(
          JSON.stringify({
            data: { Character: { image: { large: 'https://s4.anilist.co/file/anilistcdn/character/large/b40-anilist.png' } } }
          }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 204 });
    });

    const config: DiscordConfig = {
      ...DEFAULT_DISCORD_CONFIG,
      enabled: true,
      mode: 'relay',
      relayUrl: 'https://votre-relais.workers.dev/drop',
      relayMemberKey: 'vip-key',
      rarities: ['M'],
      onlyNewCards: true
    };
    const store = {
      getAccount: () => ({ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }),
      getAccounts: () => [{ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }],
      getConfig: () => ({ preventSleep: true, minimizeToTray: true, autoInstallUpdates: true, selectedAccountId: 'acc-1', discord: config }),
      storageGet: (_accId: string, _area: string, key: unknown) => {
        if (key === 'kmBestPulls') return { kmBestPulls: [{ characterId: 1, pulledAt: 1000, rarity: 'M', isNew: true }] };
        return { kmDashboard: { me: { pseudo: 'Etienne', pity: 180 } } };
      }
    };

    const notifier = new DiscordDropNotifier(store as never, fetchMock as never);

    // Pre-existing pull + unselected L rarity + non-new M rarity ignored
    const sent0 = await notifier.handleBestPullsChange('acc-1', [
      { characterId: 1, pulledAt: 1000, rarity: 'M', isNew: true },
      { characterId: 2, pulledAt: 2000, rarity: 'L', isNew: true },
      { characterId: 3, pulledAt: 3000, rarity: 'M', isNew: false }
    ]);
    expect(sent0).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // New Mythic pull with dead image triggers AniList lookup then posts with real thumbnail
    const sent1 = await notifier.handleBestPullsChange('acc-1', [
      {
        characterId: 40,
        name: 'Luffy Monkey',
        rarity: 'M',
        series: 'ONE PIECE',
        packName: 'Shōnen Mix',
        medianPrice: 1500,
        isNew: true,
        image: 'https://cdn.kyara.games/cards/40.webp',
        pulledAt: 4000
      }
    ]);
    expect(sent1).toBe(1);
    const postCall = fetchMock.mock.calls.find(([u]) => String(u).includes('workers.dev')) as [string, RequestInit];
    expect(postCall).toBeTruthy();
    expect((postCall[1].headers as Record<string, string>).Authorization).toBe('Bearer vip-key');
    const postedBody = JSON.parse(String(postCall[1].body));
    expect(postedBody.embeds[0].thumbnail).toEqual({
      url: 'https://s4.anilist.co/file/anilistcdn/character/large/b40-anilist.png'
    });

    // Test drop uses real verified AniList artwork thumbnail
    const testRes = await notifier.sendTestDrop();
    expect(testRes.ok).toBe(true);
    const lastPost = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    const testBody = JSON.parse(String(lastPost[1].body));
    expect(testBody.embeds[0].thumbnail.url).toBe(DEFAULT_TEST_IMAGE_URL);
  });

  it('prevents duplicate Discord alerts across mismatched pulledAt, same pullId/fingerprint, or double isNew:true while allowing genuinely distinct pulls', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const config: DiscordConfig = {
      ...DEFAULT_DISCORD_CONFIG,
      enabled: true,
      mode: 'webhook',
      webhookUrl: 'https://discord.com/api/webhooks/111/secret',
      rarities: ['M', 'L'],
      onlyNewCards: false
    };
    const store = {
      getAccount: () => ({ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }),
      getAccounts: () => [{ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }],
      getConfig: () => ({ preventSleep: true, minimizeToTray: true, autoInstallUpdates: true, selectedAccountId: 'acc-1', discord: config }),
      storageGet: () => ({ kmDashboard: { me: { pseudo: 'Etienne', pity: 120 } } })
    };

    const notifier = new DiscordDropNotifier(store as never, fetchMock as never);
    const baseAt = 1_796_000_000_000;
    const mythicImage = 'https://s4.anilist.co/file/anilistcdn/character/large/b127691-test.png';

    // First legitimate Mythic pull
    const sentFirst = await notifier.handleBestPullsChange('acc-1', [
      {
        characterId: 127691,
        name: 'Satoru Gojou',
        rarity: 'M',
        series: 'JJK',
        packName: 'Booster Live',
        medianPrice: 2000,
        isNew: true,
        image: mythicImage,
        pullId: 'pid-1',
        pullFingerprint: '127691:M:1',
        occurrenceIndex: 0,
        pulledAt: baseAt
      }
    ]);
    expect(sentFirst).toBe(1);

    // Duplicate from race condition (different pulledAt, same pullId OR same fingerprint OR double isNew:true)
    const sentDupes = await notifier.handleBestPullsChange('acc-1', [
      {
        characterId: 127691,
        name: 'Satoru Gojou',
        rarity: 'M',
        series: 'JJK',
        packName: 'Pack Éveil',
        medianPrice: 2000,
        isNew: true,
        image: mythicImage,
        pullId: 'pid-1',
        pullFingerprint: '127691:M:1',
        occurrenceIndex: 0,
        pulledAt: baseAt + 1200
      },
      {
        characterId: 127691,
        name: 'Satoru Gojou',
        rarity: 'M',
        series: 'JJK',
        packName: 'Pack Éveil',
        medianPrice: 2000,
        isNew: true,
        image: mythicImage,
        pullId: 'pid-2',
        pullFingerprint: '127691:M:1,99:C:0',
        occurrenceIndex: 0,
        pulledAt: baseAt + 3500
      }
    ]);
    expect(sentDupes).toBe(0);

    // Second genuinely distinct pull (different pullId, different fingerprint, isNew:false)
    const sentLegitSecond = await notifier.handleBestPullsChange('acc-1', [
      {
        characterId: 127691,
        name: 'Satoru Gojou',
        rarity: 'M',
        series: 'JJK',
        packName: 'Shōnen Mix',
        medianPrice: 2000,
        isNew: false,
        image: mythicImage,
        pullId: 'pid-3',
        pullFingerprint: '127691:M:0,88:R:0',
        occurrenceIndex: 0,
        pulledAt: baseAt + 4000
      }
    ]);
    expect(sentLegitSecond).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('auto-publishes manual live mythics to Discord #drop after configured reveal delay', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const config: DiscordConfig = {
      ...DEFAULT_DISCORD_CONFIG,
      enabled: true,
      mode: 'webhook',
      webhookUrl: 'https://discord.com/api/webhooks/123456/abcdef',
      rarities: ['M', 'L'],
      onlyNewCards: false
    };
    const store = {
      getAccount: () => ({ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }),
      getAccounts: () => [{ id: 'acc-1', name: 'Compte 1', mode: 'silent' as const, createdAt: 1 }],
      getConfig: () => ({ preventSleep: true, minimizeToTray: true, autoInstallUpdates: true, selectedAccountId: 'acc-1', discord: config }),
      storageGet: () => ({ kmDashboard: { me: { pseudo: 'Etienne', pity: 120 } } })
    };
    const notifier = new DiscordDropNotifier(store as never, fetchMock as never, 0);

    const manualSent = await notifier.handleBestPullsChange('acc-1', [
      {
        characterId: 777,
        name: 'Live Mythic',
        rarity: 'M',
        packName: 'Prestige',
        medianPrice: 3000,
        isNew: true,
        isManual: true,
        image: 'https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png',
        pullId: 'pid-manual',
        pulledAt: Date.now()
      }
    ]);
    expect(manualSent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends a plain text alert only when Discord is on', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
    let config: DiscordConfig = { ...DEFAULT_DISCORD_CONFIG, enabled: true, webhookUrl: 'https://discord.com/api/webhooks/111/secret', mentionUserId: '42' };
    const store = { getAccount: () => null, getAccounts: () => [], getConfig: () => ({ discord: config }), storageGet: () => ({}) };
    const notifier = new DiscordDropNotifier(store as never, fetchMock as never, 0);

    expect(await notifier.sendText('Pity atteinte')).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).content).toBe('<@42> Pity atteinte');
    config = { ...config, enabled: false };
    expect(await notifier.sendText('Pity atteinte')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
