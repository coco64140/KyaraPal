import zlib from 'node:zlib';
import QRCode from 'qrcode';
import { DEFAULT_SETTINGS, type KyaraSettings } from '../../../src/types/settings';
import type { AccountStore } from './accounts';
import type { MobileTransferQrPayload } from '../shared/types';

export const KM_SYNC_PREFIX = 'KM-SYNC1:';
const SINGLE_QR_MAX_LEN = 1800;
const CHUNK_SLICE_LEN = 1500;

export interface MobileTransferOptions {
  includeDiscord?: boolean;
}

function compactSettings(rawSettings: Partial<KyaraSettings> | undefined): Record<string, unknown> {
  if (!rawSettings || typeof rawSettings !== 'object') return {};
  const compact: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawSettings)) {
    if (key === 'masterEnabled' || value === undefined) continue;
    // The phone has no screen to answer these requests: the cards would wait forever.
    if (key.startsWith('askBefore')) continue;
    if (key in DEFAULT_SETTINGS && JSON.stringify(value) === JSON.stringify(DEFAULT_SETTINGS[key as keyof KyaraSettings])) continue;
    compact[key] = value;
  }
  return compact;
}

function compactWishlist(rawWishlist: unknown): Array<[number, string, string, number]> {
  if (!Array.isArray(rawWishlist)) return [];
  const seen = new Set<number>();
  const out: Array<[number, string, string, number]> = [];
  for (const item of rawWishlist) {
    if (!item || typeof item !== 'object') continue;
    const w = item as { characterId?: unknown; name?: unknown; rarity?: unknown; maxPrice?: unknown; targetPrice?: unknown };
    const cid = Number(w.characterId);
    if (!Number.isFinite(cid) || cid <= 0 || seen.has(cid)) continue;
    seen.add(cid);
    const name = (typeof w.name === 'string' ? w.name : '').slice(0, 60);
    const rarity = (typeof w.rarity === 'string' && w.rarity ? w.rarity : 'C').toUpperCase();
    const maxPriceRaw = Number(w.maxPrice ?? w.targetPrice ?? 0);
    const maxPrice = Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? Math.round(maxPriceRaw) : 0;
    out.push([Math.round(cid), name, rarity, maxPrice]);
  }
  return out;
}

function compactPinned(rawPinned: unknown): number[] {
  if (!Array.isArray(rawPinned)) return [];
  const seen = new Set<number>();
  for (const v of rawPinned) {
    const n = Math.round(Number(v));
    if (Number.isFinite(n) && n > 0) seen.add(n);
  }
  return Array.from(seen);
}

/** Encodes all Desktop accounts, settings, pinned cards, wishlists & optional Discord config into `KM-SYNC1` chunks. */
export function encodeMobileTransferPayload(
  store: Pick<AccountStore, 'getAccounts' | 'getConfig' | 'storageGet'>,
  opts: MobileTransferOptions = {}
): {
  code: string;
  chunks: string[];
  summary: MobileTransferQrPayload['summary'];
} {
  const accounts = store.getAccounts();
  let totalPinned = 0;
  let totalWishlist = 0;

  const compactAccounts = accounts.map((acc) => {
    const local = store.storageGet(acc.id, 'local', ['settings', 'kmPinnedCards', 'kmWishlist']);
    const settings = compactSettings(local.settings);
    const pinned = compactPinned(local.kmPinnedCards);
    const wishlist = compactWishlist(local.kmWishlist);
    totalPinned += pinned.length;
    totalWishlist += wishlist.length;
    return {
      n: acc.name,
      m: acc.mode,
      s: settings,
      ...(pinned.length > 0 ? { p: pinned } : {}),
      ...(wishlist.length > 0 ? { w: wishlist } : {})
    };
  });

  const discordCfg = store.getConfig().discord;
  const hasDiscordData = Boolean(discordCfg && (discordCfg.enabled || discordCfg.webhookUrl || discordCfg.relayUrl));
  const includeDiscord = opts.includeDiscord !== false && hasDiscordData;

  const payload: Record<string, unknown> = {
    v: 1,
    a: compactAccounts
  };
  if (includeDiscord && discordCfg) {
    payload.d = discordCfg;
  }

  const rawJson = JSON.stringify(payload);
  const b64 = zlib.deflateRawSync(Buffer.from(rawJson, 'utf8'), { level: 9 }).toString('base64url');
  const code = `${KM_SYNC_PREFIX}${b64}`;

  let chunks: string[];
  if (code.length <= SINGLE_QR_MAX_LEN) {
    chunks = [code];
  } else {
    const total = Math.ceil(b64.length / CHUNK_SLICE_LEN);
    chunks = [];
    for (let i = 0; i < total; i += 1) {
      const slice = b64.slice(i * CHUNK_SLICE_LEN, (i + 1) * CHUNK_SLICE_LEN);
      chunks.push(`${KM_SYNC_PREFIX}${i + 1}/${total}:${slice}`);
    }
  }

  return {
    code,
    chunks,
    summary: {
      accounts: compactAccounts.length,
      pinned: totalPinned,
      wishlist: totalWishlist,
      includesDiscord: includeDiscord,
      bytes: Buffer.byteLength(code, 'utf8')
    }
  };
}

/** Builds SVG QR code(s) ready to display inside the Desktop UI for offline phone scanning. */
export async function buildMobileTransferQr(
  store: Pick<AccountStore, 'getAccounts' | 'getConfig' | 'storageGet'>,
  opts: MobileTransferOptions = {}
): Promise<MobileTransferQrPayload> {
  try {
    const encoded = encodeMobileTransferPayload(store, opts);
    const qrSvgs = await Promise.all(
      encoded.chunks.map((chunk) =>
        QRCode.toString(chunk, {
          type: 'svg',
          errorCorrectionLevel: 'L',
          margin: 2,
          width: 280,
          color: { dark: '#0B0A0F', light: '#FFFFFF' }
        })
      )
    );
    return {
      ok: true,
      chunks: encoded.chunks,
      qrSvgs,
      code: encoded.code,
      summary: encoded.summary
    };
  } catch (err) {
    return {
      ok: false,
      error: (err instanceof Error ? err.message : String(err)) || 'Impossible de générer le QR code de transfert.',
      chunks: [],
      qrSvgs: [],
      code: '',
      summary: { accounts: 0, pinned: 0, wishlist: 0, includesDiscord: false, bytes: 0 }
    };
  }
}
