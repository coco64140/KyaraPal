export type AccountPresetId = 'prudent' | 'complet' | 'observation' | 'custom';
export type SelectablePresetId = 'prudent' | 'complet' | 'observation';

export const PRESETS: Array<{ id: SelectablePresetId; label: string; hint: string }> = [
  { id: 'prudent', label: 'Prudent', hint: 'Ouvre, vend et joue sans jamais dépenser de chakra.' },
  { id: 'complet', label: 'Complet', hint: 'Achète aussi les bonnes affaires pour les revendre.' },
  { id: 'observation', label: 'Simulation', hint: "Note dans le journal ce qu'il ferait, sans rien faire." }
];

export function describeProfile(settings: Record<string, unknown>): string {
  return PRESETS.find((p) => p.id === detectAccountPreset(settings))?.label || 'Personnalisé';
}

/** Detects which beginner-safe behavior preset matches the current per-account settings. */
export function detectAccountPreset(settings: Record<string, unknown> = {}): AccountPresetId {
  if (settings.dryRun) return 'observation';
  const booster = Boolean(settings.autoBoosterEnabled ?? true);
  const sell = Boolean(settings.autoSellEnabled ?? true);
  const games = Boolean(settings.autoGamesEnabled ?? true);
  const market = Boolean(settings.autoMarketEnabled);

  if (booster && sell && games && !market) return 'prudent';
  if (booster && sell && games && market) return 'complet';
  return 'custom';
}

/** Returns the exact settings patch for one of the 3 curated safe presets. */
export function getPresetPatch(preset: SelectablePresetId): Record<string, unknown> {
  if (preset === 'observation') {
    return { dryRun: true };
  }
  if (preset === 'complet') {
    return {
      dryRun: false,
      autoBoosterEnabled: true,
      autoSellEnabled: true,
      autoGamesEnabled: true,
      autoMarketEnabled: true
    };
  }
  return {
    dryRun: false,
    autoBoosterEnabled: true,
    autoSellEnabled: true,
    autoGamesEnabled: true,
    autoMarketEnabled: false
  };
}
