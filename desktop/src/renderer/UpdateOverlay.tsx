import React from 'react';
import type { UpdaterStatus } from '../shared/types';
import { isAndroid } from './android-host';
import { Dialog } from './ui';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 Mo';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${Math.round(bytes / 1024)} Ko`;
}

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  const mb = bps / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} Mo/s` : `${Math.round(bps / 1024)} Ko/s`;
}

/** Shown in the top bar only while an update needs attention. */
export const UpdateTopbarPill: React.FC<{ updater: UpdaterStatus; onClick: () => void }> = ({ updater, onClick }) => {
  const { status, availableVersion, progressPct, message } = updater;
  const label =
    status === 'downloaded' || status === 'waiting' ? `Mise à jour ${availableVersion || ''} prête`
    : status === 'installing' ? 'Redémarrage…'
    : status === 'checking' ? 'Recherche de mise à jour…'
    : status === 'verifying' ? 'Vérification…'
    : status === 'error' ? 'Mise à jour en échec'
    : `Mise à jour : ${Math.max(0, Math.min(100, progressPct ?? 0))}\u00a0%`;
  return (
    <button type="button" className={`link ${status === 'error' ? 'warn' : ''}`} onClick={onClick} title={message}>{label}</button>
  );
};

export interface UpdateOverlayProps {
  updater: UpdaterStatus;
  autoInstallUpdates: boolean;
  onToggleAutoInstall: (next: boolean) => void;
  onInstallNow: () => void;
  onCheckAgain: () => void;
  onOpenRelease: () => void;
  onDismiss: () => void;
}

export const UpdateOverlay: React.FC<UpdateOverlayProps> = ({
  updater,
  autoInstallUpdates,
  onToggleAutoInstall,
  onInstallNow,
  onCheckAgain,
  onOpenRelease,
  onDismiss
}) => {
  const { status, currentVersion, availableVersion, progressPct, bytesPerSec, downloadedBytes, totalBytes, message } = updater;
  const isInstalling = status === 'installing';
  const isBusy = status === 'available' || status === 'downloading' || status === 'verifying';
  const isReady = status === 'downloaded' || status === 'waiting';
  const barPct = status === 'downloading' ? Math.max(4, Math.min(100, progressPct ?? 0)) : status === 'available' ? 4 : 100;

  const title = isInstalling
    ? 'Installation et redémarrage'
    : isReady
      ? `La version ${availableVersion || ''} est prête`
      : status === 'verifying'
        ? 'Vérification du fichier'
        : isBusy
          ? `Téléchargement de la version ${availableVersion || ''}`
          : status === 'error'
            ? 'La mise à jour a échoué'
            : status === 'checking'
              ? 'Recherche de mise à jour'
              : 'KyaraPal est à jour';

  // Installing cannot be dismissed: the app is about to restart.
  const dismiss = () => { if (!isInstalling) onDismiss(); };

  return (
    <Dialog title={title} onClose={dismiss}>
      <div className="modal__body update">
        <p>{isInstalling ? 'KyaraPal va redémarrer tout seul.' : message || 'Rien de nouveau pour le moment.'}</p>
        {(isBusy || isReady || isInstalling) && (
          <div>
            <span className="prog" role="progressbar" aria-valuenow={barPct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${barPct}%` }} />
            </span>
            {status === 'downloading' && Boolean(totalBytes) && (
              <p className="sub">
                {formatBytes(downloadedBytes)} sur {formatBytes(totalBytes)}{bytesPerSec ? `, ${formatSpeed(bytesPerSec)}` : ''}
              </p>
            )}
          </div>
        )}
        <p className="sub">
          Version installée : {currentVersion}{availableVersion && `. Nouvelle version : ${availableVersion}`}
        </p>
        {!isInstalling && !isAndroid() && (
          <label className="check">
            <input type="checkbox" checked={autoInstallUpdates} onChange={(e) => onToggleAutoInstall(e.target.checked)} />
            <span>Installer les mises à jour toutes seules, entre deux passages du pilote</span>
          </label>
        )}
      </div>
      <div className="modal__foot">
        {isReady && (
          <>
            <button type="button" className="btn" onClick={onDismiss}>Plus tard</button>
            <button type="button" className="btn btn--primary" onClick={onInstallNow}>{isAndroid() ? 'Installer' : 'Installer et redémarrer'}</button>
          </>
        )}
        {(isBusy || status === 'checking') && (
          <button type="button" className="btn" onClick={onDismiss}>Continuer en arrière-plan</button>
        )}
        {status === 'error' && (
          <>
            <button type="button" className="btn" onClick={onOpenRelease}>Télécharger à la main</button>
            <button type="button" className="btn btn--primary" onClick={onCheckAgain}>Réessayer</button>
          </>
        )}
        {status === 'idle' && (
          <button type="button" className="btn" onClick={onCheckAgain}>Vérifier de nouveau</button>
        )}
      </div>
    </Dialog>
  );
};
