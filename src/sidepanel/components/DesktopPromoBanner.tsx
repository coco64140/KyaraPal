import React, { useEffect, useState } from 'react';

export const DESKTOP_RELEASE_URL = 'https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest';
export const DESKTOP_BANNER_STORAGE_KEY = 'kmDesktopBannerDismissed';

export function shouldShowDesktopPromo(runtimeId: string | undefined, dismissed: boolean): boolean {
  if (runtimeId === 'kyara-manager-desktop') return false;
  return !dismissed;
}

export function detectDesktopPlatformLabel(userAgent?: string): 'macOS' | 'Windows' | 'Desktop' {
  const ua = (userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')).toLowerCase();
  if (ua.includes('mac')) return 'macOS';
  if (ua.includes('win')) return 'Windows';
  return 'Desktop';
}

export interface ExtensionMigrationPayload {
  format: 'km-extension-migration-v1';
  exportedAt: number;
  settings: Record<string, unknown>;
  pinnedCards: number[];
  wishlist: unknown[];
}

/** Builds a clean JSON migration bundle for importing Chrome extension settings into Desktop. */
export function buildExtensionMigrationPayload(storageData: Record<string, unknown>): ExtensionMigrationPayload {
  const settings = (storageData?.settings && typeof storageData.settings === 'object' ? storageData.settings : {}) as Record<string, unknown>;
  const pinnedCards = Array.isArray(storageData?.kmPinnedCards)
    ? storageData.kmPinnedCards.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const wishlist = Array.isArray(storageData?.kmWishlist) ? storageData.kmWishlist : [];
  return {
    format: 'km-extension-migration-v1',
    exportedAt: Date.now(),
    settings,
    pinnedCards,
    wishlist
  };
}

export function openDesktopReleaseUrl(): void {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    Promise.resolve(chrome.tabs.create({ url: DESKTOP_RELEASE_URL })).catch(() =>
      window.open(DESKTOP_RELEASE_URL, '_blank', 'noopener')
    );
  } else {
    window.open(DESKTOP_RELEASE_URL, '_blank', 'noopener');
  }
}

const MonitorIcon: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <path d="M8 21h8" />
    <path d="M12 17v4" />
  </svg>
);

const DownloadIcon: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

export const DesktopPromoBanner: React.FC = () => {
  const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    if (runtimeId === 'kyara-manager-desktop') {
      setReady(true);
      setDismissed(true);
      return () => { active = false; };
    }
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
    if (!storage?.get) {
      setReady(true);
      return () => { active = false; };
    }
    void Promise.resolve(storage.get(DESKTOP_BANNER_STORAGE_KEY))
      .then((res: Record<string, unknown> | undefined) => {
        if (!active) return;
        setDismissed(Boolean(res?.[DESKTOP_BANNER_STORAGE_KEY]));
        setReady(true);
      })
      .catch(() => {
        if (active) setReady(true);
      });
    return () => { active = false; };
  }, [runtimeId]);

  if (!ready || runtimeId === 'kyara-manager-desktop') return null;

  const setDismissedState = (next: boolean) => {
    setDismissed(next);
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
    if (storage?.set) {
      void Promise.resolve(storage.set({ [DESKTOP_BANNER_STORAGE_KEY]: next })).catch(() => {});
    }
  };

  const handleExportConfig = async () => {
    try {
      const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
      const raw = storage?.get ? await storage.get(['settings', 'kmPinnedCards', 'kmWishlist']) : {};
      const payload = buildExtensionMigrationPayload(raw || {});
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2600);
    } catch {
      openDesktopReleaseUrl();
    }
  };

  if (!shouldShowDesktopPromo(runtimeId, dismissed)) {
    return (
      <div className="desktop-promo-mini" role="region" aria-label="KyaraPal">
        <span className="desktop-promo-mini__left">
          <span className="desktop-promo-mini__icon"><MonitorIcon /></span>
          <span className="desktop-promo-mini__label"><b>Kyara Desktop</b> · Farm sans onglet</span>
        </span>
        <span className="desktop-promo-mini__actions">
          <button type="button" className="btn btn--ghost btn--xs" onClick={openDesktopReleaseUrl}>
            Télécharger
          </button>
          <button type="button" className="btn btn--ghost btn--xs" onClick={() => setDismissedState(false)}>
            Afficher
          </button>
        </span>
      </div>
    );
  }

  const platform = detectDesktopPlatformLabel();

  return (
    <section className="desktop-promo-card" role="region" aria-label="Découvrir KyaraPal">
      <div className="desktop-promo-card__head">
        <div className="desktop-promo-card__identity">
          <span className="desktop-promo-card__icon"><MonitorIcon /></span>
          <span className="desktop-promo-card__name">Kyara Desktop</span>
          <span className="desktop-promo-card__os">macOS · Win</span>
        </div>
        <button
          type="button"
          className="desktop-promo-card__close"
          aria-label="Réduire l'annonce Desktop"
          onClick={() => setDismissedState(true)}
        >
          ×
        </button>
      </div>

      <div className="desktop-promo-card__copy">
        <h2 className="desktop-promo-card__title">Laisse farmer en arrière-plan, Chrome fermé.</h2>
        <p className="desktop-promo-card__desc">
          Multi-comptes isolés, échanges auto entre tes comptes, stats 24h et alertes Discord #drop.
        </p>
      </div>

      <div className="desktop-promo-preview" aria-hidden="true">
        <div className="desktop-promo-preview__bar">
          <span className="desktop-promo-preview__dots">
            <i />
            <i />
            <i />
          </span>
          <span className="desktop-promo-preview__caption">Mode silencieux · 0 onglet Chrome</span>
        </div>
        <div className="desktop-promo-preview__row">
          <span className="desktop-promo-preview__accounts">
            <span className="desktop-promo-chip"><i />Principal</span>
            <span className="desktop-promo-chip"><i />Smurf</span>
          </span>
          <span className="desktop-promo-preview__meta">Anti-veille ON</span>
        </div>
      </div>

      <div className="desktop-promo-card__actions">
        <button type="button" className="desktop-promo-cta" onClick={openDesktopReleaseUrl}>
          <DownloadIcon />
          <span>Télécharger ({platform})</span>
        </button>
        <button
          type="button"
          className={`desktop-promo-export ${copied ? 'is-copied' : ''}`}
          onClick={() => void handleExportConfig()}
          title="Copie tes réglages, cartes protégées et envies pour les coller dans KyaraPal"
        >
          {copied ? '✓ Copiée' : 'Copier ma config'}
        </button>
      </div>
    </section>
  );
};
