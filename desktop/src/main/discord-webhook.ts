import type { AccountStore } from './accounts';
import type { DiscordConfig, StoredBestPull } from '../shared/types';

export const DEFAULT_DISCORD_TEMPLATE =
  '✨ Coucou ! **{pseudo}** vient de drop une **{rarity}** : **{card}** ({series}) dans *{pack}* !';

export const DEFAULT_TEST_IMAGE_URL =
  'https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png';

export const DEFAULT_DISCORD_CONFIG: DiscordConfig = {
  enabled: false,
  mode: 'webhook',
  webhookUrl: '',
  relayUrl: '',
  relayMemberKey: '',
  displayName: '',
  mentionUserId: '',
  botUsername: 'KyaraPal ✨',
  rarities: ['M', 'L'],
  onlyNewCards: false,
  largeImage: false,
  template: DEFAULT_DISCORD_TEMPLATE
};

export const DISCORD_TEMPLATE_VARS = [
  { key: '{pseudo}', desc: 'Pseudo affiché ou Kyara' },
  { key: '{card}', desc: 'Nom de la carte' },
  { key: '{rarity}', desc: 'Rareté complète' },
  { key: '{rarityCode}', desc: 'Code M / L / E / R' },
  { key: '{series}', desc: 'Série de la carte' },
  { key: '{price}', desc: 'Valeur estimée (◆)' },
  { key: '{pack}', desc: 'Booster ouvert' },
  { key: '{pity}', desc: 'Pitié Mythique (X/250)' },
  { key: '{account}', desc: 'Nom du compte Desktop' },
  { key: '{newBadge}', desc: 'Badge « NOUVELLE »' },
  { key: '{mention}', desc: 'Mention <@ID> Discord' }
] as const;

export interface DiscordDropContext {
  characterId: number;
  name: string;
  rarity: string;
  series: string;
  packName: string;
  medianPrice?: number;
  isNew?: boolean;
  image?: string;
  pulledAt?: number;
  accountName: string;
  kyaraPseudo?: string | null;
  pity?: number | null;
}

const RARITY_META: Record<string, { label: string; emoji: string; color: number }> = {
  M: { label: 'Mythique', emoji: '🔥', color: 0xf43f5e },
  L: { label: 'Légendaire', emoji: '⭐', color: 0xf5c518 },
  E: { label: 'Épique', emoji: '💎', color: 0xa855f7 },
  R: { label: 'Rare', emoji: '💠', color: 0x38bdf8 },
  U: { label: 'Peu commune', emoji: '🔹', color: 0x22c55e },
  C: { label: 'Commune', emoji: '▫️', color: 0x9ca3af }
};

const VALID_DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+(?:\?.*)?$/i;

export function isUsableCardImageUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    /^https:\/\//i.test(url) &&
    !url.includes('cdn.kyara.games/cards/')
  );
}

export function normalizeDiscordConfig(raw?: Partial<DiscordConfig>): DiscordConfig {
  const validRarities = Array.isArray(raw?.rarities)
    ? Array.from(new Set(raw!.rarities.map((r) => String(r).toUpperCase()).filter((r) => ['M', 'L', 'E', 'R'].includes(r))))
    : [...DEFAULT_DISCORD_CONFIG.rarities];

  return {
    enabled: Boolean(raw?.enabled ?? DEFAULT_DISCORD_CONFIG.enabled),
    mode: raw?.mode === 'relay' ? 'relay' : 'webhook',
    webhookUrl: typeof raw?.webhookUrl === 'string' ? raw.webhookUrl.trim() : '',
    relayUrl: typeof raw?.relayUrl === 'string' ? raw.relayUrl.trim() : '',
    relayMemberKey: typeof raw?.relayMemberKey === 'string' ? raw.relayMemberKey.trim() : '',
    displayName: typeof raw?.displayName === 'string' ? raw.displayName.trim() : '',
    mentionUserId: typeof raw?.mentionUserId === 'string' ? raw.mentionUserId.replace(/\D/g, '').slice(0, 24) : '',
    botUsername:
      typeof raw?.botUsername === 'string' && raw.botUsername.trim()
        ? raw.botUsername.trim().slice(0, 80)
        : DEFAULT_DISCORD_CONFIG.botUsername,
    rarities: validRarities,
    onlyNewCards: Boolean(raw?.onlyNewCards ?? false),
    largeImage: Boolean(raw?.largeImage ?? false),
    template:
      typeof raw?.template === 'string' && raw.template.trim()
        ? raw.template
        : DEFAULT_DISCORD_TEMPLATE
  };
}

export function validateDiscordEndpoint(cfg: DiscordConfig): { ok: true; url: string } | { ok: false; reason: string } {
  if (cfg.mode === 'relay') {
    const u = cfg.relayUrl.trim();
    if (!/^https:\/\/[^\s]+$/i.test(u)) {
      return { ok: false, reason: 'URL du relais communautaire #drop invalide (https://… requis).' };
    }
    return { ok: true, url: u };
  }
  const wh = cfg.webhookUrl.trim();
  if (!VALID_DISCORD_WEBHOOK_RE.test(wh)) {
    return {
      ok: false,
      reason: 'URL de Webhook Discord invalide (attendu : https://discord.com/api/webhooks/…).'
    };
  }
  return { ok: true, url: wh };
}

export function renderDiscordTemplate(
  template: string,
  cfg: Pick<DiscordConfig, 'displayName' | 'mentionUserId'>,
  drop: DiscordDropContext
): string {
  const code = String(drop.rarity || 'M').toUpperCase();
  const meta = RARITY_META[code] || RARITY_META.M;
  const pseudo = cfg.displayName?.trim() || drop.kyaraPseudo?.trim() || drop.accountName || 'Joueur Kyara';
  const mention = cfg.mentionUserId ? `<@${cfg.mentionUserId}>` : pseudo;
  const priceText = drop.medianPrice && drop.medianPrice > 0 ? `${Math.round(drop.medianPrice)} ◆` : 'N/A';
  const pityText = Number.isFinite(Number(drop.pity)) ? `${Number(drop.pity)}/250` : '—';
  const newBadge = drop.isNew ? '🆕 NOUVELLE !' : 'Doublon';

  const tokens: Record<string, string> = {
    '{pseudo}': pseudo,
    '{account}': drop.accountName || 'Compte',
    '{card}': drop.name || `Carte #${drop.characterId}`,
    '{rarity}': meta.label,
    '{rarityCode}': code,
    '{series}': drop.series || 'Kyara',
    '{price}': priceText,
    '{pack}': drop.packName || 'Booster',
    '{pity}': pityText,
    '{newBadge}': newBadge,
    '{mention}': mention
  };

  let out = String(template || DEFAULT_DISCORD_TEMPLATE);
  for (const [k, v] of Object.entries(tokens)) {
    out = out.split(k).join(v);
  }
  return out.slice(0, 1900);
}

interface DiscordEmbed {
  title: string;
  url?: string;
  color: number;
  author: { name: string };
  description: string;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  footer: { text: string };
  timestamp: string;
  image?: { url: string };
  thumbnail?: { url: string };
}

export interface DiscordWebhookPayload {
  username: string;
  content: string;
  embeds: DiscordEmbed[];
  allowed_mentions: { parse: string[]; users?: string[] };
}

export function buildDiscordWebhookPayload(cfg: DiscordConfig, drop: DiscordDropContext): DiscordWebhookPayload {
  const code = String(drop.rarity || 'M').toUpperCase();
  const meta = RARITY_META[code] || RARITY_META.M;
  const pseudo = cfg.displayName?.trim() || drop.kyaraPseudo?.trim() || drop.accountName || 'Joueur Kyara';
  const content = renderDiscordTemplate(cfg.template, cfg, drop);
  const priceText = drop.medianPrice && drop.medianPrice > 0 ? `${Math.round(drop.medianPrice).toLocaleString('fr-FR')} ◆` : 'N/A';
  const pityText = Number.isFinite(Number(drop.pity)) ? `${Number(drop.pity)} / 250` : '—';
  const imageUrl = isUsableCardImageUrl(drop.image) ? drop.image : undefined;

  const embed: DiscordEmbed = {
    title: `${meta.emoji} DROP ${meta.label.toUpperCase()} — ${drop.name}`,
    ...(drop.characterId > 0 ? { url: `https://kyara.games/wiki/${drop.characterId}` } : {}),
    color: meta.color,
    author: {
      name: `${pseudo} · Kyara.games`
    },
    description: drop.isNew
      ? '✨ **Nouvelle carte débloquée dans la collection !**'
      : '📦 **Nouveau tirage enregistré par KyaraPal**',
    fields: [
      { name: 'Rareté', value: `\`[${code}]\` ${meta.label}`, inline: true },
      { name: 'Valeur estimée', value: `**${priceText}**`, inline: true },
      { name: 'Pitié Mythique', value: `\`${pityText}\``, inline: true },
      { name: 'Série', value: drop.series || 'Autre', inline: true },
      { name: 'Booster', value: drop.packName || 'Booster', inline: true },
      { name: 'Compte', value: drop.accountName || 'Principal', inline: true }
    ],
    footer: { text: 'KyaraPal • Partage auto #drop' },
    timestamp: new Date(drop.pulledAt || Date.now()).toISOString()
  };

  if (imageUrl) {
    if (cfg.largeImage) embed.image = { url: imageUrl };
    else embed.thumbnail = { url: imageUrl };
  }

  return {
    username: cfg.botUsername || DEFAULT_DISCORD_CONFIG.botUsername,
    content,
    embeds: [embed],
    allowed_mentions: cfg.mentionUserId
      ? { parse: [], users: [cfg.mentionUserId] }
      : { parse: [] }
  };
}

/** Resolves a card artwork URL from payload, local caches, or AniList GraphQL (matching Kyara character IDs). */
export async function resolveCardImageUrl(
  characterId: number,
  candidateUrl: unknown,
  store: Pick<AccountStore, 'getAccounts' | 'storageGet'>,
  fetchImpl: typeof fetch,
  cache: Map<number, string>
): Promise<string | undefined> {
  if (isUsableCardImageUrl(candidateUrl)) {
    if (characterId > 0) cache.set(characterId, candidateUrl);
    return candidateUrl;
  }
  if (!Number.isFinite(characterId) || characterId <= 0) return undefined;
  const cachedMem = cache.get(characterId);
  if (cachedMem) return cachedMem;

  for (const acc of store.getAccounts()) {
    const raw = store.storageGet(acc.id, 'local', ['kmBestPulls', 'kmCatalogCache']);
    const pullMatch = Array.isArray(raw.kmBestPulls)
      ? raw.kmBestPulls.find((p) => Number(p?.characterId) === characterId && isUsableCardImageUrl(p?.image))
      : null;
    if (pullMatch?.image) {
      cache.set(characterId, pullMatch.image);
      return pullMatch.image;
    }
    const catList = raw.kmCatalogCache?.list;
    const catMatch = Array.isArray(catList)
      ? catList.find((c) => Number(c?.id) === characterId && isUsableCardImageUrl(c?.image))
      : null;
    if (catMatch?.image) {
      cache.set(characterId, catMatch.image);
      return catMatch.image;
    }
  }

  try {
    const resp = await fetchImpl('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query($id:Int){Character(id:$id){image{large medium}}}',
        variables: { id: characterId }
      }),
      signal: AbortSignal.timeout(4000)
    });
    if (!resp.ok) return undefined;
    const json = (await resp.json().catch(() => null)) as { data?: { Character?: { image?: { large?: string; medium?: string } } } } | null;
    const url = json?.data?.Character?.image?.large || json?.data?.Character?.image?.medium;
    if (isUsableCardImageUrl(url)) {
      cache.set(characterId, url);
      return url;
    }
  } catch {}
  return undefined;
}

function pullKey(accountId: string, pull: StoredBestPull): string {
  const occ = Number(pull?.occurrenceIndex ?? 0);
  if (pull?.pullId) {
    return `${accountId}:pid:${pull.pullId}:${pull?.characterId ?? ''}:${occ}`;
  }
  return `${accountId}:${pull?.characterId ?? ''}:${pull?.pulledAt ?? ''}:${occ}`;
}

interface RecentDiscordDropRecord {
  at: number;
  rarity: string;
  isNew: boolean;
  occ: number;
  pullId?: string;
  fingerprint?: string;
}

/** Watches per-account best pulls and dispatches formatted Discord Webhook / Community Relay messages. */
export class DiscordDropNotifier {
  private seenKeys = new Set<string>();
  private recentDrops = new Map<string, RecentDiscordDropRecord[]>();
  private imageCache = new Map<number, string>();
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly store: Pick<AccountStore, 'getAccount' | 'getAccounts' | 'getConfig' | 'storageGet'>,
    fetchImpl: typeof fetch = fetch,
    private readonly manualDelayMs: number = 18_000
  ) {
    this.fetchImpl = fetchImpl;
    this.seedExistingPulls();
  }

  private recordRecentDrop(accountId: string, pull: StoredBestPull): void {
    const cid = Number(pull?.characterId);
    if (!Number.isFinite(cid) || cid <= 0) return;
    const scope = `${accountId}:${cid}`;
    const at = Number(pull?.pulledAt || Date.now());
    const list = (this.recentDrops.get(scope) || []).filter((r) => Math.abs(at - r.at) < 300_000);
    list.push({
      at,
      rarity: String(pull?.rarity || 'C').toUpperCase(),
      isNew: Boolean(pull?.isNew),
      occ: Number(pull?.occurrenceIndex ?? 0),
      pullId: typeof pull?.pullId === 'string' && pull.pullId ? pull.pullId : undefined,
      fingerprint: typeof pull?.pullFingerprint === 'string' && pull.pullFingerprint ? pull.pullFingerprint : undefined
    });
    this.recentDrops.set(scope, list.slice(-20));
  }

  private isSemanticDuplicateDrop(accountId: string, pull: StoredBestPull): boolean {
    const cid = Number(pull?.characterId);
    if (!Number.isFinite(cid) || cid <= 0) return false;
    const scope = `${accountId}:${cid}`;
    const existing = this.recentDrops.get(scope);
    if (!existing || existing.length === 0) return false;

    const pTime = Number(pull?.pulledAt || Date.now());
    const fresh = existing.filter((r) => Math.abs(pTime - r.at) < 300_000);
    if (fresh.length !== existing.length) {
      this.recentDrops.set(scope, fresh);
    }
    if (fresh.length === 0) return false;

    const rarity = String(pull?.rarity || 'C').toUpperCase();
    const isNew = Boolean(pull?.isNew);
    const occ = Number(pull?.occurrenceIndex ?? 0);
    const pullId = typeof pull?.pullId === 'string' && pull.pullId ? pull.pullId : undefined;
    const fp = typeof pull?.pullFingerprint === 'string' && pull.pullFingerprint ? pull.pullFingerprint : undefined;

    return fresh.some((prev) => {
      if (pullId && prev.pullId === pullId && prev.occ === occ) return true;
      if (fp && prev.fingerprint === fp && prev.occ === occ && Math.abs(pTime - prev.at) < 60_000) return true;
      if (isNew && prev.isNew && Math.abs(pTime - prev.at) < 300_000) return true;

      const hasDistinctProof = Boolean(
        pullId && prev.pullId && pullId !== prev.pullId &&
        fp && prev.fingerprint && fp !== prev.fingerprint
      );
      if (!hasDistinctProof && prev.rarity === rarity && prev.occ === occ && Math.abs(pTime - prev.at) < 10_000) {
        return true;
      }
      return false;
    });
  }

  private seedExistingPulls(): void {
    const now = Date.now();
    for (const acc of this.store.getAccounts()) {
      const { kmBestPulls } = this.store.storageGet(acc.id, 'local', 'kmBestPulls');
      if (!Array.isArray(kmBestPulls)) continue;
      for (const p of kmBestPulls) {
        this.seenKeys.add(pullKey(acc.id, p));
        if (p?.pulledAt && Math.abs(now - Number(p.pulledAt)) < 300_000) {
          this.recordRecentDrop(acc.id, p);
        }
        const cid = Number(p?.characterId);
        if (cid > 0 && isUsableCardImageUrl(p?.image)) {
          this.imageCache.set(cid, p.image);
        }
      }
    }
  }

  async handleBestPullsChange(accountId: string, pulls: StoredBestPull[] | undefined): Promise<number> {
    if (!Array.isArray(pulls) || pulls.length === 0) return 0;
    const cfg = normalizeDiscordConfig(this.store.getConfig().discord);
    const unseen: StoredBestPull[] = [];

    for (const p of pulls) {
      const key = pullKey(accountId, p);
      if (!p?.characterId || !p?.pulledAt) continue;
      if (this.seenKeys.has(key)) continue;
      this.seenKeys.add(key);
      unseen.push(p);
    }

    if (this.seenKeys.size > 4000) {
      this.seenKeys = new Set(Array.from(this.seenKeys).slice(-2000));
    }

    if (!cfg.enabled || unseen.length === 0) return 0;
    const endpoint = validateDiscordEndpoint(cfg);
    if (endpoint.ok === false) return 0;

    // Filter and reserve semantic drop records synchronously before async image/webhook I/O.
    const toDispatch: StoredBestPull[] = [];
    for (const p of unseen) {
      const rarity = String(p.rarity || 'C').toUpperCase();
      if (!cfg.rarities.includes(rarity)) continue;
      if (cfg.onlyNewCards && !p.isNew) continue;
      if (this.isSemanticDuplicateDrop(accountId, p)) continue;
      this.recordRecentDrop(accountId, p);
      toDispatch.push(p);
    }
    if (toDispatch.length === 0) return 0;

    if (this.manualDelayMs > 0 && toDispatch.some((p) => Boolean(p?.isManual))) {
      await new Promise((resolve) => setTimeout(resolve, this.manualDelayMs));
    }

    const acc = this.store.getAccount(accountId);
    const { kmDashboard } = this.store.storageGet(accountId, 'local', 'kmDashboard');
    const kyaraPseudo = kmDashboard?.me?.pseudo ?? null;
    const pity = kmDashboard?.me?.pity ?? null;

    let sent = 0;
    for (const p of toDispatch) {
      const rarity = String(p.rarity || 'C').toUpperCase();
      const cid = Number(p.characterId);
      const image = await resolveCardImageUrl(cid, p.image, this.store, this.fetchImpl, this.imageCache);
      const drop: DiscordDropContext = {
        characterId: cid,
        name: String(p.name || `Carte #${p.characterId}`),
        rarity,
        series: String(p.series || 'Autre'),
        packName: String(p.packName || 'Booster'),
        medianPrice: Number(p.medianPrice || 0),
        isNew: Boolean(p.isNew),
        image,
        pulledAt: Number(p.pulledAt || Date.now()),
        accountName: acc?.name || accountId,
        kyaraPseudo,
        pity
      };
      const res = await this.dispatchPayload(cfg, endpoint.url, drop);
      if (res.ok) sent += 1;
    }
    return sent;
  }

  async sendTestDrop(override?: Partial<DiscordConfig>): Promise<{ ok: boolean; message: string }> {
    const cfg = normalizeDiscordConfig({ ...this.store.getConfig().discord, ...(override || {}) });
    const endpoint = validateDiscordEndpoint(cfg);
    if (endpoint.ok === false) {
      return { ok: false, message: endpoint.reason };
    }
    const firstAcc = this.store.getAccounts()[0];
    const raw = firstAcc
      ? this.store.storageGet(firstAcc.id, 'local', ['kmDashboard', 'kmBestPulls'])
      : {};
    const dash = raw.kmDashboard || null;
    const realPull = Array.isArray(raw.kmBestPulls)
      ? raw.kmBestPulls.find((p) => isUsableCardImageUrl(p?.image))
      : null;

    const sampleDrop: DiscordDropContext = {
      characterId: realPull?.characterId ? Number(realPull.characterId) : 127691,
      name: realPull?.name || 'Satoru Gojou',
      rarity: realPull?.rarity || 'M',
      series: realPull?.series || 'JUJUTSU KAISEN',
      packName: realPull?.packName || 'Pack Éveil (Test)',
      medianPrice: Number(realPull?.medianPrice || 950),
      isNew: realPull ? Boolean(realPull.isNew) : true,
      image: realPull?.image || DEFAULT_TEST_IMAGE_URL,
      pulledAt: Date.now(),
      accountName: firstAcc?.name || 'Compte 1',
      kyaraPseudo: dash?.me?.pseudo || null,
      pity: dash?.me?.pity ?? 241
    };
    return this.dispatchPayload(cfg, endpoint.url, sampleDrop);
  }

  /** A plain message (no card), such as the pity alert. Does nothing when Discord is off. */
  async sendText(content: string): Promise<boolean> {
    const cfg = normalizeDiscordConfig(this.store.getConfig().discord);
    const endpoint = validateDiscordEndpoint(cfg);
    if (!cfg.enabled || endpoint.ok === false) return false;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.mode === 'relay' && cfg.relayMemberKey) headers.Authorization = `Bearer ${cfg.relayMemberKey}`;
    const mention = cfg.mentionUserId ? `<@${cfg.mentionUserId}> ` : '';
    try {
      const resp = await this.fetchImpl(endpoint.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: cfg.botUsername, content: `${mention}${content}`.slice(0, 1900) })
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  private async dispatchPayload(
    cfg: DiscordConfig,
    url: string,
    drop: DiscordDropContext
  ): Promise<{ ok: boolean; message: string }> {
    const payload = buildDiscordWebhookPayload(cfg, drop);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.mode === 'relay' && cfg.relayMemberKey) {
      headers.Authorization = `Bearer ${cfg.relayMemberKey}`;
    }
    try {
      const resp = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        return {
          ok: false,
          message: `Discord a renvoyé HTTP ${resp.status}${body ? ` : ${body.slice(0, 120)}` : ''}`
        };
      }
      return { ok: true, message: 'Message de test envoyé sur Discord avec succès !' };
    } catch (err) {
      return { ok: false, message: (err instanceof Error ? err.message : String(err)) || 'Impossible de joindre Discord.' };
    }
  }
}
