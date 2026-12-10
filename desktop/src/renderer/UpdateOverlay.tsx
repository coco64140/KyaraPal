import React from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react';
import type { UpdaterStatus } from '../shared/types';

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

const STEPS = ['Détection', 'Téléchargement', 'Vérification', 'Installation'] as const;

function getActiveStep(status: UpdaterStatus['status']): number {
  switch (status) {
    case 'checking':
    case 'available':
      return 0;
    case 'downloading':
      return 1;
    case 'verifying':
      return 2;
    case 'waiting':
    case 'downloaded':
    case 'installing':
      return 3;
    default:
      return -1;
  }
}

export const UpdateTopbarPill: React.FC<{
  updater: UpdaterStatus;
  onClick: () => void;
}> = ({ updater, onClick }) => {
  const { status, availableVersion, progressPct, message, lastCheckedAt } = updater;
  const pct = Math.max(0, Math.min(100, progressPct ?? 0));

  if (status === 'downloaded' || status === 'waiting') {
    return (
      <button
        className="pill pill--ready upd-pill"
        onClick={onClick}
        title={message || `Cliquez pour installer v${availableVersion || ''}`}
      >
        <Sparkles size={13} className="upd-pulse-icon" />
        <span>MÀJ v{availableVersion} prête</span>
      </button>
    );
  }
  if (status === 'installing') {
    return (
      <button className="pill pill--acc upd-pill" onClick={onClick} title={message}>
        <Rocket size={13} className="upd-rocket-icon" />
        <span>Redémarrage…</span>
      </button>
    );
  }
  if (status === 'downloading' || status === 'available' || status === 'verifying') {
    return (
      <button
        className="pill pill--downloading upd-pill"
        onClick={onClick}
        title={message}
        style={{ ['--upd-pct' as string]: `${pct}%` }}
      >
        <Download size={12} className="upd-bounce-icon" />
        <span>{status === 'verifying' ? 'Vérif. SHA-512…' : `MÀJ ${pct}%`}</span>
      </button>
    );
  }
  if (status === 'checking') {
    return (
      <button className="pill upd-pill" onClick={onClick} title={message}>
        <RefreshCw size={12} className="upd-spin" />
        <span>Vérif. MÀJ…</span>
      </button>
    );
  }
  if (status === 'error') {
    return (
      <button className="pill pill--err upd-pill" onClick={onClick} title={message}>
        <AlertTriangle size={12} />
        <span>MÀJ erreur</span>
      </button>
    );
  }

  const lastLabel = lastCheckedAt
    ? `Dernière vérif. : ${new Date(lastCheckedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Vérifier les mises à jour automatiques sur GitHub Releases';

  return (
    <button className="pill upd-pill" onClick={onClick} title={message ? `${message} (${lastLabel})` : lastLabel}>
      <RefreshCw size={12} />
      <span>MÀJ Auto</span>
    </button>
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
  const { status, currentVersion, availableVersion, progressPct, bytesPerSec, downloadedBytes, totalBytes, message } =
    updater;
  const isInstalling = status === 'installing';
  const isBusyProgress = status === 'available' || status === 'downloading' || status === 'verifying';
  const isReady = status === 'downloaded' || status === 'waiting';
  const activeStep = getActiveStep(status);
  const barPct =
    status === 'verifying' || isReady || isInstalling
      ? 100
      : status === 'downloading'
        ? Math.max(4, Math.min(100, progressPct ?? 0))
        : status === 'available'
          ? 8
          : 0;

  const title = isInstalling
    ? 'Installation et redémarrage…'
    : isReady
      ? `Mise à jour v${availableVersion || ''} prête`
      : status === 'verifying'
        ? 'Vérification SHA-512…'
        : status === 'downloading' || status === 'available'
          ? `Téléchargement de v${availableVersion || ''}`
          : status === 'error'
            ? 'Échec de la mise à jour'
            : status === 'checking'
              ? 'Recherche de mise à jour…'
              : 'Application à jour';

  const renderIcon = () => {
    if (isInstalling) return <Rocket size={28} className="upd-rocket-icon" />;
    if (status === 'error') return <AlertTriangle size={28} />;
    if (status === 'verifying') return <ShieldCheck size={28} className="upd-pulse-icon" />;
    if (isReady) return <Sparkles size={28} className="upd-pulse-icon" />;
    if (status === 'checking') return <RefreshCw size={26} className="upd-spin" />;
    return <Download size={26} className={isBusyProgress ? 'upd-bounce-icon' : ''} />;
  };

  return (
    <div
      className="update-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Mise à jour KyaraPal"
      onClick={() => { if (!isInstalling) onDismiss(); }}
    >
      <div className={`update-card is-${status}`} onClick={(e) => e.stopPropagation()}>
        {!isInstalling && (
          <button className="update-close" onClick={onDismiss} title="Réduire dans la barre du haut">
            <X size={15} />
          </button>
        )}

        <div className={`update-emblem is-${status}`}>
          <div className="update-emblem__ring" />
          <div className="update-emblem__core">{renderIcon()}</div>
        </div>

        <div className="update-head">
          <h3 className="update-title">{title}</h3>
          {availableVersion ? (
            <div className="update-versions">
              <span className="tag">v{currentVersion}</span>
              <span className="update-arrow">→</span>
              <span className="tag tag--gold">v{availableVersion}</span>
            </div>
          ) : (
            <div className="update-versions">
              <span className="tag">Version actuelle v{currentVersion}</span>
            </div>
          )}
        </div>

        {activeStep >= 0 && (
          <div className="update-steps">
            {STEPS.map((label, idx) => {
              const done = idx < activeStep || (isInstalling && idx <= 3);
              const active = idx === activeStep && !isInstalling;
              return (
                <div key={label} className={`update-step ${done ? 'is-done' : active ? 'is-active' : ''}`}>
                  <div className="update-step__dot">{done ? <Check size={10} /> : idx + 1}</div>
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        )}

        {(isBusyProgress || isReady || isInstalling) && (
          <div className="update-progress-wrap">
            <div className={`update-progress-track ${status === 'verifying' || isInstalling ? 'is-indeterminate' : ''}`}>
              <div className="update-progress-fill" style={{ width: `${barPct}%` }} />
            </div>
            <div className="update-progress-meta">
              <span>{status === 'verifying' ? 'Contrôle SHA-512…' : `${barPct}%`}</span>
              <span>
                {totalBytes
                  ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}${bytesPerSec ? ` · ${formatSpeed(bytesPerSec)}` : ''}`
                  : isInstalling
                    ? 'Relance automatique…'
                    : ''}
              </span>
            </div>
          </div>
        )}

        <p className="update-message">
          {isInstalling
            ? 'Application de la mise à jour… KyaraPal va redémarrer automatiquement.'
            : message || 'Tout est à jour.'}
        </p>

        {!isInstalling && (
          <label className="update-auto-toggle">
            <input
              type="checkbox"
              checked={autoInstallUpdates}
              onChange={(e) => onToggleAutoInstall(e.target.checked)}
            />
            <span>Vérifier et installer automatiquement en arrière-plan dès qu’un cycle se termine</span>
          </label>
        )}

        <div className="update-actions">
          {isReady && (
            <>
              <button className="btn" onClick={onDismiss}>Plus tard</button>
              <button className="btn btn--primary btn--glow" onClick={onInstallNow}>
                <Rocket size={14} /> Installer et redémarrer maintenant
              </button>
            </>
          )}
          {isBusyProgress && (
            <button className="btn btn--primary" onClick={onDismiss}>Continuer en arrière-plan</button>
          )}
          {status === 'checking' && (
            <button className="btn" onClick={onDismiss}>Masquer</button>
          )}
          {status === 'error' && (
            <>
              <button className="btn" onClick={onDismiss}>Fermer</button>
              <button className="btn" onClick={onOpenRelease}>
                <ExternalLink size={13} /> GitHub Releases
              </button>
              <button className="btn btn--primary" onClick={onCheckAgain}>
                <RefreshCw size={13} /> Réessayer
              </button>
            </>
          )}
          {status === 'idle' && (
            <>
              <button className="btn" onClick={onCheckAgain}>
                <RefreshCw size={13} /> Revérifier
              </button>
              <button className="btn btn--primary" onClick={onDismiss}>OK</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
