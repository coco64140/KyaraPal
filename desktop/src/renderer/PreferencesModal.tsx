import React, { useState } from 'react';
import { Download, Feather, MessageSquareHeart, Moon, Power, QrCode, RefreshCw, X } from 'lucide-react';
import type { AccountSnapshot, DesktopConfig, UpdaterStatus } from '../shared/types';
import { useDialogA11y } from './useUiPolish';

interface PreferencesModalProps {
  appVersion: string;
  config: DesktopConfig;
  accounts: AccountSnapshot[];
  updater: UpdaterStatus;
  onTogglePreventSleep: (next: boolean) => void;
  onToggleLaunchAtLogin: (next: boolean) => void;
  onToggleLightBackground: (next: boolean) => void;
  onImportExtensionConfig: (accountId: string, rawJson: string) => Promise<{ ok: boolean; message: string }>;
  onOpenDiscord: () => void;
  onOpenMobileTransfer: () => void;
  onCheckUpdates: () => void;
  onClose: () => void;
}

/** Centralized preferences dialog (Anti-Sleep, Login Launch, Extension Migration, Discord & Updates). */
export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  appVersion,
  config,
  accounts,
  updater,
  onTogglePreventSleep,
  onToggleLaunchAtLogin,
  onToggleLightBackground,
  onImportExtensionConfig,
  onOpenDiscord,
  onOpenMobileTransfer,
  onCheckUpdates,
  onClose
}) => {
  const dialogRef = useDialogA11y(onClose);
  const [targetAccountId, setTargetAccountId] = useState<string>(
    config.selectedAccountId || accounts[0]?.account.id || ''
  );
  const [rawJson, setRawJson] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [importing, setImporting] = useState(false);

  const handleImport = async () => {
    if (!targetAccountId) return;
    setImporting(true);
    try {
      const res = await onImportExtensionConfig(targetAccountId, rawJson);
      setImportFeedback(res);
      if (res.ok) setRawJson('');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card prefs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prefs-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel__head">
          <h3 id="prefs-modal-title">Préférences de l'application</h3>
          <button type="button" className="btn btn--sm" onClick={onClose} aria-label="Fermer les préférences">
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b><Moon size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Anti-Veille Nuit</b>
            <span>Empêche macOS / Windows de suspendre le bot quand l'écran s'éteint.</span>
          </div>
          <button
            type="button"
            aria-pressed={Boolean(config.preventSleep)}
            className={`pill ${config.preventSleep ? 'pill--ok' : ''}`}
            onClick={() => onTogglePreventSleep(!config.preventSleep)}
          >
            {config.preventSleep ? 'Actif' : 'Désactivé'}
          </button>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b><Power size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Lancer au démarrage du PC</b>
            <span>Ouvre discrètement KyaraPal en arrière-plan dès ta session ouverte.</span>
          </div>
          <button
            type="button"
            aria-pressed={Boolean(config.launchAtLogin)}
            className={`pill ${config.launchAtLogin ? 'pill--ok' : ''}`}
            onClick={() => onToggleLaunchAtLogin(!config.launchAtLogin)}
          >
            {config.launchAtLogin ? 'Actif' : 'Désactivé'}
          </button>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b><Feather size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Comptes cachés en mode léger</b>
            <span>Les comptes que tu ne regardes pas tournent sans charger le site : beaucoup moins de mémoire et de CPU. Le site complet revient dès que tu affiches le compte.</span>
          </div>
          <button
            type="button"
            aria-pressed={config.lightBackgroundViews !== false}
            className={`pill ${config.lightBackgroundViews !== false ? 'pill--ok' : ''}`}
            onClick={() => onToggleLightBackground(config.lightBackgroundViews === false)}
          >
            {config.lightBackgroundViews !== false ? 'Actif' : 'Désactivé'}
          </button>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b><MessageSquareHeart size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Partage Discord (#drop)</b>
            <span>
              {config.discord?.enabled
                ? 'Actif — publie automatiquement tes drops rares sur Discord.'
                : 'Désactivé — annonce automatiquement tes Mythiques / Légendaires.'}
            </span>
          </div>
          <button type="button" className="btn btn--sm" onClick={onOpenDiscord}>
            Configurer…
          </button>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b><QrCode size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Transfert vers Mobile (QR Code)</b>
            <span>Exporte tous tes comptes, réglages, favoris, envies et Discord vers l&apos;APK Android.</span>
          </div>
          <button type="button" className="btn btn--sm" onClick={onOpenMobileTransfer}>
            Afficher le QR…
          </button>
        </div>

        <div className="prefs-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div className="prefs-row__copy">
            <b><Download size={13} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 5 }} />Importer depuis l'extension Chrome</b>
            <span>Clique sur « Exporter ma config » dans l'extension Chrome puis colle le JSON ci-dessous.</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {accounts.length >= 2 && (
              <select
                className="cockpit-drawer__select"
                value={targetAccountId}
                onChange={(e) => setTargetAccountId(e.target.value)}
                aria-label="Compte cible de l'import"
              >
                {accounts.map((a) => (
                  <option key={a.account.id} value={a.account.id}>{a.account.name}</option>
                ))}
              </select>
            )}
            <textarea
              className="input discord-textarea"
              rows={2}
              placeholder='{"format":"km-extension-migration-v1",...}'
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 11, color: importFeedback ? (importFeedback.ok ? 'var(--ok)' : 'var(--danger)') : 'var(--mut)' }}>
              {importFeedback ? importFeedback.message : 'Récupère réglages, cartes protégées et envies.'}
            </span>
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={importing || !rawJson.trim()}
              onClick={() => void handleImport()}
            >
              {importing ? 'Import…' : 'Importer'}
            </button>
          </div>
        </div>

        <div className="prefs-row">
          <div className="prefs-row__copy">
            <b>Mises à jour <span className="topbar__badge" style={{ marginLeft: 6 }}>v{appVersion}</span></b>
            <span>{updater.message || 'Vérification automatique active en arrière-plan.'}</span>
          </div>
          <button type="button" className="btn btn--sm" onClick={onCheckUpdates}>
            <RefreshCw size={12} aria-hidden="true" /> Vérifier
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--primary" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
};
