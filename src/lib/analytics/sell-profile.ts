import type { KyaraSettings, PricingStrategy, SellMode, SellTier } from '../../types/settings';

/**
 * A sell profile bundles every knob that decides how aggressively a duplicate is sold.
 * `fast` clears stock quickly (undercut, short staleness, step-down repricing),
 * `normal` follows the user's own settings, `patient` waits for a better price.
 */
export interface SellProfile {
  tier: SellTier;
  strategy: PricingStrategy;
  velocityFirst: boolean;
  turbo: boolean;
  medianFloorPct: number;
  staleMinutes: number;
  repriceDiscountPct: number;
  durationHours: 12 | 24 | 48;
  recycleStale: boolean;
}

export const DEFAULT_CHEAP_BELOW = 12;
export const DEFAULT_PREMIUM_ABOVE = 60;

function pickDuration(value: unknown, fallback: 12 | 24 | 48): 12 | 24 | 48 {
  const n = Number(value);
  return n === 12 || n === 24 || n === 48 ? n : fallback;
}

export function resolveSellTier(settings: Partial<KyaraSettings>, referencePrice: number | null): SellTier {
  const mode: SellMode = settings.autoSellMode ?? 'adaptive';
  if (mode === 'fast' || mode === 'normal' || mode === 'patient') return mode;
  if (!referencePrice || !Number.isFinite(referencePrice)) return 'normal';
  const cheapBelow = Number(settings.autoSellCheapBelow ?? DEFAULT_CHEAP_BELOW);
  const premiumAbove = Math.max(cheapBelow + 1, Number(settings.autoSellPremiumAbove ?? DEFAULT_PREMIUM_ABOVE));
  if (referencePrice < cheapBelow) return 'fast';
  if (referencePrice >= premiumAbove) return 'patient';
  return 'normal';
}

export function resolveSellProfile(settings: Partial<KyaraSettings>, referencePrice: number | null): SellProfile {
  const tier = resolveSellTier(settings, referencePrice);
  const userStrategy: PricingStrategy = settings.autoSellStrategy ?? 'recent20_median';
  const userDuration = pickDuration(settings.autoSellDurationHours, 12);
  const recycleStale = settings.autoSellRecycleExpired !== false;

  if (tier === 'fast') {
    return {
      tier,
      strategy: 'flash',
      velocityFirst: false,
      turbo: settings.autoSellTurboLiquidity !== false,
      medianFloorPct: Math.min(55, Number(settings.autoSellMedianFloorPct ?? 70)),
      staleMinutes: 20,
      repriceDiscountPct: 8,
      durationHours: 12,
      recycleStale
    };
  }
  if (tier === 'patient') {
    return {
      tier,
      strategy: 'balanced',
      velocityFirst: false,
      turbo: false,
      medianFloorPct: Math.max(85, Number(settings.autoSellMedianFloorPct ?? 70)),
      staleMinutes: 90,
      repriceDiscountPct: 4,
      durationHours: pickDuration(Math.max(24, userDuration), 24),
      recycleStale: false
    };
  }
  return {
    tier,
    strategy: userStrategy,
    velocityFirst: settings.autoSellVelocityFirst !== false,
    turbo: settings.autoSellTurboLiquidity !== false,
    medianFloorPct: Number(settings.autoSellMedianFloorPct ?? 70),
    staleMinutes: 45,
    repriceDiscountPct: Number(settings.autoSellRepriceDiscountPct ?? 6),
    durationHours: userDuration,
    recycleStale
  };
}

const LISTING_HOURS = [12, 24, 48] as const;
const WEEK_MINUTES = 7 * 24 * 60;

/** Minutes between two sales of a card on the whole market, or null when it has not sold this week. */
const saleGapMinutes = (sales7d: number | null | undefined): number | null =>
  Number(sales7d) > 0 ? WEEK_MINUTES / Number(sales7d) : null;

/** Every listing costs a fee, so it stays up long enough for a buyer to come: the profile's duration is the minimum. */
export function listingHours(profile: SellProfile, sales7d: number | null | undefined): 12 | 24 | 48 {
  const gapHours = (saleGapMinutes(sales7d) ?? Infinity) / 60;
  return LISTING_HOURS.find((h) => h >= profile.durationHours && h >= gapHours) ?? 48;
}

/**
 * How long a listing waits before it is taken down to be listed cheaper, which costs a new fee: one usual gap
 * between two sales, or just before it ends, so that the next price is still lowered.
 */
export function patienceMinutes(profile: SellProfile, sales7d: number | null | undefined, lifeMinutes: number): number {
  return Math.min(lifeMinutes * 0.9, Math.max(profile.staleMinutes, saleGapMinutes(sales7d) ?? Infinity));
}

/** Next price ceiling after a listing went stale: at least 1 ◆ lower, `pct`% lower otherwise. */
export function nextRepriceCeiling(lastPrice: number, pct: number): number {
  const price = Math.max(1, Math.floor(Number(lastPrice) || 1));
  const stepped = Math.floor(price * (1 - Math.max(1, pct) / 100));
  return Math.max(1, Math.min(price - 1, stepped));
}
