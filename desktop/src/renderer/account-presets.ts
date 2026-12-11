export type AccountPresetId = 'prudent' | 'complet' | 'observation' | 'custom';
export type SelectablePresetId = 'prudent' | 'complet' | 'observation';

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
