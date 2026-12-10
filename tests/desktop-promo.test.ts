import { describe, expect, it } from 'vitest';
import {
  buildExtensionMigrationPayload,
  DESKTOP_BANNER_STORAGE_KEY,
  DESKTOP_RELEASE_URL,
  detectDesktopPlatformLabel,
  shouldShowDesktopPromo
} from '../src/sidepanel/components/DesktopPromoBanner';

describe('DesktopPromoBanner', () => {
  it('hides promo banner inside KyaraPal and when dismissed by user', () => {
    expect(shouldShowDesktopPromo('kyara-manager-desktop', false)).toBe(false);
    expect(shouldShowDesktopPromo('abcdefgchromeext', true)).toBe(false);
    expect(shouldShowDesktopPromo('abcdefgchromeext', false)).toBe(true);
    expect(DESKTOP_BANNER_STORAGE_KEY).toBe('kmDesktopBannerDismissed');
    expect(DESKTOP_RELEASE_URL).toContain('/releases/tag/desktop-latest');
  });

  it('detects macOS and Windows user agents cleanly', () => {
    expect(detectDesktopPlatformLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('macOS');
    expect(detectDesktopPlatformLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(detectDesktopPlatformLabel('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Desktop');
  });

  it('builds a valid migration bundle from extension storage keys', () => {
    const bundle = buildExtensionMigrationPayload({
      settings: { masterEnabled: true, autoSellMaxListings: 10 },
      kmPinnedCards: [101, '202', -5],
      kmWishlist: [{ characterId: 303, name: 'Power', maxBudget: 90 }]
    });
    expect(bundle.format).toBe('km-extension-migration-v1');
    expect(bundle.settings).toEqual({ masterEnabled: true, autoSellMaxListings: 10 });
    expect(bundle.pinnedCards).toEqual([101, 202]);
    expect(bundle.wishlist).toHaveLength(1);
  });
});
