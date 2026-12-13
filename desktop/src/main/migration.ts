import { SAFETY_KEYS } from '../shared/safety';

export type ParsedExtensionMigration =
  | { ok: true; settings: Record<string, unknown>; pinnedCards: number[]; wishlist: Record<string, unknown>[] }
  | { ok: false; error: string };

/**
 * Validates and parses a JSON migration bundle exported from the Kyara Manager
 * Chrome extension into sanitized per-account desktop storage fields.
 */
export function parseExtensionMigrationJson(rawText: string): ParsedExtensionMigration {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Colle le JSON copié depuis l’extension Chrome.' };
  }

  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'JSON invalide — clique sur « Exporter ma config » dans l’extension puis recolle ici.' };
  }

  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, error: 'Format de configuration non reconnu.' };
  }
  const parsed = json as Record<string, unknown>;
  const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

  const hasKnownFormat = parsed.format === 'km-extension-migration-v1';
  const rawSettings = isRecord(parsed.settings)
    ? parsed.settings
    : !hasKnownFormat && ('autoSellEnabled' in parsed || 'autoBoosterEnabled' in parsed || 'masterEnabled' in parsed)
      ? parsed
      : null;

  if (!rawSettings) {
    return { ok: false, error: 'Aucun réglage KyaraPal ou Kyara Manager trouvé dans ce JSON.' };
  }

  const settings = { ...rawSettings };
  delete settings.masterEnabled;
  // The extension has no screen for these: its empty values would only remove the account's protections.
  for (const key of SAFETY_KEYS) delete settings[key];

  const pinnedCards: number[] = Array.isArray(parsed.pinnedCards)
    ? Array.from(new Set<number>(parsed.pinnedCards.map(Number).filter((n) => Number.isFinite(n) && n > 0)))
    : [];

  const wishlist = Array.isArray(parsed.wishlist)
    ? parsed.wishlist.filter(isRecord)
    : [];

  return { ok: true, settings, pinnedCards, wishlist };
}
