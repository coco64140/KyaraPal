import React, { useRef, useState } from 'react';
import type { WishlistItem } from '../../../types/kyara';
import type { KyaraSettings, Language, PricingStrategy, SellMode } from '../../../types/settings';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../../types/settings';
import { t } from '../../../lib/i18n';
import { RARITIES } from '../../../lib/analytics/constants';
import type { Rarity } from '../../../types/kyara';
import { SettingsSystemSection } from '../settings/SettingsSystemSection';
import { AutoRecycleSettingsSection } from '../settings/AutoRecycleSettingsSection';

export interface SettingsTabProps {
  settings: KyaraSettings;
  onUpdateSettings: (partial: Partial<KyaraSettings>) => Promise<void>;
  onToast: (msg: string) => void;
}

export interface KyaraConfigBackup {
  version: string;
  exportedAt: string;
  settings: KyaraSettings;
  wishlist?: WishlistItem[];
  pinnedCards?: number[];
}

export function buildSettingsBackup(
  settings: KyaraSettings,
  wishlist: WishlistItem[] = [],
  pinnedCards: number[] = []
): KyaraConfigBackup {
  return {
    version: '2.3.0',
    exportedAt: new Date().toISOString(),
    settings: normalizeSettings(settings),
    wishlist,
    pinnedCards
  };
}

export function parseSettingsBackup(raw: unknown): {
  settings: KyaraSettings;
  wishlist?: WishlistItem[];
  pinnedCards?: number[];
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Format JSON invalide : objet attendu.');
  }
  const obj = raw as Record<string, unknown>;
  if (!obj.settings || typeof obj.settings !== 'object' || Array.isArray(obj.settings)) {
    throw new Error('Fichier invalide : section "settings" manquante.');
  }
  const settings = normalizeSettings(obj.settings as Partial<KyaraSettings>);
  const wishlist = Array.isArray(obj.wishlist)
    ? obj.wishlist.filter(
        (item): item is WishlistItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { characterId?: unknown }).characterId === 'number' &&
          Number.isFinite((item as { characterId?: unknown }).characterId) &&
          typeof (item as { name?: unknown }).name === 'string'
      )
    : undefined;
  const pinnedCards = Array.isArray(obj.pinnedCards)
    ? Array.from(new Set(obj.pinnedCards.map(Number).filter((id) => Number.isFinite(id) && id > 0)))
    : undefined;
  return { settings, wishlist, pinnedCards };
}

const BoltIcon: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--acc)', marginRight: '6px' }}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

export const SettingsTab: React.FC<SettingsTabProps> = ({ settings, onUpdateSettings, onToast }) => {
  const [form, setForm] = useState<KyaraSettings>(settings);
  const edits = useRef<Partial<KyaraSettings>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    edits.current = {};
    setForm(settings);
  }, [settings]);

  const handleChange = <K extends keyof KyaraSettings>(key: K, value: KyaraSettings[K]) => {
    edits.current[key] = value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await onUpdateSettings(edits.current);
      edits.current = {};
      onToast(t('toastSettingsSaved'));
    } catch (err) { onToast((err instanceof Error ? err.message : String(err))); }
  };

  const handleResetDefaults = async () => {
    setForm(DEFAULT_SETTINGS);
    edits.current = {};
    try {
      await onUpdateSettings(DEFAULT_SETTINGS);
      onToast(t('toastSettingsReset'));
    } catch (err) { onToast((err instanceof Error ? err.message : String(err))); }
  };

  const handleExportBackup = async () => {
    try {
      const stored = (await chrome.storage?.local?.get?.(['kmWishlist', 'kmPinnedCards'])) || {};
      const wishlist = Array.isArray(stored.kmWishlist) ? stored.kmWishlist : [];
      const pinnedCards = Array.isArray(stored.kmPinnedCards) ? stored.kmPinnedCards : [];
      const backup = buildSettingsBackup(form, wishlist, pinnedCards);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'kyara-manager-backup.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onToast('Configuration exportée (kyara-manager-backup.json)');
    } catch (err) {
      onToast((err instanceof Error ? err.message : String(err)) || 'Erreur lors de l’export');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const restored = parseSettingsBackup(parsed);
      setForm(restored.settings);
      edits.current = {};
      await onUpdateSettings(restored.settings);
      const storagePatch: Record<string, unknown> = {};
      if (restored.wishlist !== undefined) storagePatch.kmWishlist = restored.wishlist;
      if (restored.pinnedCards !== undefined) storagePatch.kmPinnedCards = restored.pinnedCards;
      if (Object.keys(storagePatch).length > 0 && chrome.storage?.local?.set) {
        await chrome.storage.local.set(storagePatch);
      }
      onToast('Sauvegarde importée et appliquée !');
    } catch (err) {
      onToast((err instanceof Error ? err.message : String(err)) || 'Fichier JSON invalide');
    }
  };

  return (
    <section className="tab-panel is-active">
      <form onSubmit={handleSave} className="settings-form">
        {/* Language */}
        <div className="card card--compact">
          <div className="form-group">
            <label className="form-label">{t('optLangTitle')}</label>
            <p className="form-hint">{t('optLangDesc')}</p>
            <select
              value={form.language}
              onChange={(e) => handleChange('language', e.target.value as Language)}
              className="select"
            >
              <option value="fr">FR — Français</option>
              <option value="en">EN — English</option>
              <option value="es">ES — Español</option>
            </select>
          </div>
        </div>

        {/* Pricing Strategy */}
        <div className="card card--compact">
          <h3 className="card__title">Stratégie de Vente &amp; Anti-Krach</h3>

          <div className="form-group" style={{ marginTop: '8px' }}>
            <label className="form-label">Stratégie de tarification</label>
            <select
              value={form.autoSellStrategy}
              onChange={(e) => handleChange('autoSellStrategy', e.target.value as PricingStrategy)}
              className="select"
            >
              <option value="recent20_median">Médiane des 20 offres live (Recommandé - Anti-krach)</option>
              <option value="recent20_avg">Moyenne des 20 offres live</option>
              <option value="flash">Vente Flash (Lowest - 1 ◆)</option>
              <option value="quick">Rapide standard (Undercut - 1 ◆)</option>
              <option value="balanced">Équilibrée (Médiane 7j)</option>
              <option value="max">Maximiser le prix (Haut de fourchette)</option>
            </select>
          </div>

          <label className="check-row" style={{ marginTop: '8px' }}>
            <input
              type="checkbox"
              checked={form.autoSellCrashProtection}
              onChange={(e) => handleChange('autoSellCrashProtection', e.target.checked)}
            />
            <span>Protection Krach Live (débraye le garde-fou 70% si krach détecté)</span>
          </label>

          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <div className="form-group" style={{ flex: 1 }}>
              <label htmlFor="km-set-max-listings" className="form-label">Créneaux max</label>
              <input
                id="km-set-max-listings"
                type="number"
                min={1}
                max={30}
                value={form.autoSellMaxListings ?? 10}
                onChange={(e) => handleChange('autoSellMaxListings', Number(e.target.value))}
                className="input input--num"
              />
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label htmlFor="km-set-duration" className="form-label">Durée d&apos;annonce</label>
              <select
                id="km-set-duration"
                value={form.autoSellDurationHours ?? 12}
                onChange={(e) => handleChange('autoSellDurationHours', Number(e.target.value) as 12 | 24 | 48)}
                className="select"
              >
                <option value={12}>12 heures</option>
                <option value={24}>24 heures</option>
                <option value={48}>48 heures</option>
              </select>
            </div>
          </div>

          <div className="rarity-checks" style={{ marginTop: '8px' }}>
            <span className="rarity-checks__label">Raretés auto-vendues :</span>
            {(RARITIES as Rarity[]).map((r) => {
              const list = form.autoSellRarities || ['C', 'U', 'R', 'E'];
              const checked = r === 'L' ? Boolean(form.autoSellIncludeL) : r === 'M' ? Boolean(form.autoSellIncludeM) : list.includes(r);
              return (
                <label key={r} className="chip-check" title={`Inclure les doublons [${r}] dans la vente auto`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked ? [...new Set([...list, r])] : list.filter((x) => x !== r);
                      handleChange('autoSellRarities', next);
                      if (r === 'L') handleChange('autoSellIncludeL', e.target.checked);
                      if (r === 'M') handleChange('autoSellIncludeM', e.target.checked);
                    }}
                  />
                  <span>{r}</span>
                </label>
              );
            })}
          </div>
          <p className="form-hint" style={{ marginTop: '4px' }}>Décochez [E] pour garder vos Épiques pour les échanges ([L]/[M] exclus par défaut).</p>
        </div>

        {/* Sell pace */}
        <div className="card card--compact">
          <h3 className="card__title" style={{ display: 'flex', alignItems: 'center' }}>
            <BoltIcon /> Rythme de vente
          </h3>
          <p className="form-hint">
            Le marché n'a que 10 créneaux : plus une carte reste en vente, moins le stock s'écoule. Le mode adaptatif vend vite les
            cartes bon marché (prix plancher, annonce relancée moins chère toutes les 30 min, recyclage si elle ne part pas) et laisse
            les cartes chères attendre un meilleur prix.
          </p>
          <div className="form-group" style={{ marginTop: '8px' }}>
            <label className="form-label">Mode</label>
            <select
              value={form.autoSellMode}
              onChange={(e) => handleChange('autoSellMode', e.target.value as SellMode)}
              className="select"
            >
              <option value="adaptive">Adaptatif (recommandé)</option>
              <option value="fast">Rapide : tout écouler au plus vite</option>
              <option value="normal">Normal : mes réglages de stratégie</option>
              <option value="patient">Patient : viser le meilleur prix</option>
            </select>
          </div>
          {form.autoSellMode === 'adaptive' && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label">Vente rapide sous (◆)</label>
                <input
                  type="number"
                  value={form.autoSellCheapBelow}
                  onChange={(e) => handleChange('autoSellCheapBelow', Number(e.target.value))}
                  min="2"
                  max="500"
                  className="input input--num"
                />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label">Vente patiente dès (◆)</label>
                <input
                  type="number"
                  value={form.autoSellPremiumAbove}
                  onChange={(e) => handleChange('autoSellPremiumAbove', Number(e.target.value))}
                  min="3"
                  max="5000"
                  className="input input--num"
                />
              </div>
            </div>
          )}
          <label className="check-row" style={{ marginTop: '8px' }}>
            <input
              type="checkbox"
              checked={form.autoSellRecycleExpired !== false}
              onChange={(e) => handleChange('autoSellRecycleExpired', e.target.checked)}
            />
            <span>Recycler une carte rapide qui ne trouve pas preneur au prix plancher</span>
          </label>
        </div>

        {/* Turbo Liquidity */}
        <div className="card card--compact">
          <h3 className="card__title" style={{ display: 'flex', alignItems: 'center' }}>
            <span className="kanji-box kanji-box--sm kanji-box--acc" style={{ marginRight: '6px' }} aria-hidden="true">速</span>
            Mode Turbo Liquidité
          </h3>
          <p className="form-hint">
            Désengorge les 10 créneaux face aux backlogs de cartes en recyclant immédiatement les cartes lentes ou à faible marge.
          </p>

          <label className="check-row" style={{ marginTop: '8px' }}>
            <input
              type="checkbox"
              checked={form.autoSellTurboLiquidity}
              onChange={(e) => handleChange('autoSellTurboLiquidity', e.target.checked)}
            />
            <span>Activer le mode Turbo Liquidité</span>
          </label>

          <div className="form-group" style={{ marginTop: '8px' }}>
            <label className="form-label">Recyclage direct si gain net de vente ≤ (◆)</label>
            <input
              type="number"
              value={form.autoSellTurboMaxNetProfit}
              onChange={(e) => handleChange('autoSellTurboMaxNetProfit', Number(e.target.value))}
              min="1"
              max="20"
              className="input input--num"
            />
          </div>
        </div>

        <AutoRecycleSettingsSection form={form} onChange={handleChange} />

        {/* Wishlist Auto-Buy */}
        <div className="card card--compact">
          <h3 className="card__title">Mes Envies &amp; Marché</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
              <div className="form-group">
                <label htmlFor="km-set-reserve" className="form-label">Réserve (◆)</label>
                <input
                  id="km-set-reserve"
                  type="number"
                  min={0}
                  max={50000}
                  value={form.autoBuyMinChakraReserve ?? 200}
                  onChange={(e) => handleChange('autoBuyMinChakraReserve', Number(e.target.value))}
                  className="input input--num"
                  style={{ width: '100%' }}
                />
              </div>
              <div className="form-group">
                <label htmlFor="km-set-margin" className="form-label">Marge flip %</label>
                <input
                  id="km-set-margin"
                  type="number"
                  min={5}
                  max={80}
                  value={form.autoMarketMinMarginPct ?? 15}
                  onChange={(e) => handleChange('autoMarketMinMarginPct', Number(e.target.value))}
                  className="input input--num"
                  style={{ width: '100%' }}
                />
              </div>
              <div className="form-group">
                <label htmlFor="km-set-profit" className="form-label">Profit min (◆)</label>
                <input
                  id="km-set-profit"
                  type="number"
                  min={1}
                  max={500}
                  value={form.autoMarketMinProfit ?? 5}
                  onChange={(e) => handleChange('autoMarketMinProfit', Number(e.target.value))}
                  className="input input--num"
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            <label className="check-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
              <input
                type="checkbox"
                checked={form.wishlistAutoBuyEnabled}
                onChange={(e) => handleChange('wishlistAutoBuyEnabled', e.target.checked)}
              />
              <span>Auto-achat des cartes en wishlist dès qu&apos;une offre respecte le budget</span>
            </label>

            <label className="check-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
              <input
                type="checkbox"
                checked={form.autoSellVelocityFirst}
                onChange={(e) => handleChange('autoSellVelocityFirst', e.target.checked)}
              />
              <span>Prioriser la vélocité de vente (ne lister que les cartes fluides)</span>
            </label>
          </div>
        </div>

        {/* Boosters */}
        <div className="card card--compact">
          <h3 className="card__title">Boosters &amp; Ouverture Auto</h3>
          <label
            className="check-row"
            style={{ marginTop: '8px' }}
            title="Désactivé : garde tes boosters bonus et tickets de côté pour les drops d'Éveil"
          >
            <input
              type="checkbox"
              checked={Boolean(form.autoOpenUseBonusPacks)}
              onChange={(e) => handleChange('autoOpenUseBonusPacks', e.target.checked)}
            />
            <span>Utiliser les boosters bonus / tickets en réserve</span>
          </label>
          <p className="form-hint" style={{ marginTop: '4px' }}>
            Désactivé : garde tes boosters bonus et tickets de côté pour les drops d&apos;Éveil
          </p>
        </div>

        <SettingsSystemSection
          form={form}
          fileInputRef={fileInputRef}
          onChange={handleChange}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
        />

        {/* Actions */}
        <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
          <button type="submit" className="btn btn--primary" style={{ flex: 1 }}>
            {t('btnSaveSettings')}
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="btn btn--ghost"
          >
            {t('btnDefaultSettings')}
          </button>
        </div>
      </form>
    </section>
  );
};
