import type { KyaraSettings } from '../../../src/types/settings';

/**
 * Protections every account starts with. Not part of DEFAULT_SETTINGS: the extension and the Android app share
 * those, and have no screen to answer the pilot's requests.
 */
export const SAFETY_DEFAULTS = {
  askBeforeSellRarities: ['E', 'L', 'M'],
  askBeforeRecycleRarities: ['E'],
  askBeforeBuyAbove: 100,
  dailyBuyBudget: 500
} satisfies Partial<KyaraSettings>;

/** Storage key of an account that already received them. */
export const SAFETY_FLAG = 'kmSafetyDefaults';

export const SAFETY_KEYS = Object.keys(SAFETY_DEFAULTS) as Array<keyof typeof SAFETY_DEFAULTS>;

/** Adds the protections, unless the player already set at least one. */
export function withSafetyDefaults(settings: Record<string, unknown>): Record<string, unknown> {
  const isSet = SAFETY_KEYS.some((key) => {
    const value = settings[key];
    return Array.isArray(value) ? value.length > 0 : Number(value) > 0;
  });
  return isSet ? settings : { ...settings, ...SAFETY_DEFAULTS };
}
