import React from 'react';
import { HelpCircle, Pause, PictureInPicture2, Play, Plus, Search, Settings, Volume2, VolumeX } from 'lucide-react';
import type { UpdaterStatus } from '../shared/types';
import { UpdateTopbarPill } from './UpdateOverlay';

interface TopbarProps {
  accountsCount: number;
  activeCount: number;
  isOnboarding: boolean;
  discordEnabled: boolean;
  soundEnabled: boolean;
  updater: UpdaterStatus;
  onAddAccount: () => void;
  onResumeAll: () => void;
  onPauseAll: () => void;
  onToggleMiniMode: () => void;
  onToggleSound: () => void;
  onOpenCommandPalette: () => void;
  onOpenGuide: () => void;
  onOpenPreferences: () => void;
  onClickUpdater: () => void;
}

/** Calm native desktop command bar adapting to single-account vs multi-account workspaces. */
export const Topbar: React.FC<TopbarProps> = ({
  accountsCount,
  activeCount,
  isOnboarding,
  discordEnabled,
  soundEnabled,
  updater,
  onAddAccount,
  onResumeAll,
  onPauseAll,
  onToggleMiniMode,
  onToggleSound,
  onOpenCommandPalette,
  onOpenGuide,
  onOpenPreferences,
  onClickUpdater
}) => {
  const isMulti = accountsCount >= 2;
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent);

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <span className="brand-mark" aria-hidden="true" />
        <span className="topbar__title">KyaraPal</span>
        <span className="topbar__sub">Desktop</span>
        {isMulti && (
          <span className="topbar__badge mono-num">
            {activeCount}/{accountsCount} actif(s)
          </span>
        )}
      </div>

      <div className="topbar__controls">
        {isMulti && (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={activeCount > 0 ? onPauseAll : onResumeAll}
          >
            {activeCount > 0 ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
            <span>{activeCount > 0 ? 'Tout pauser' : 'Tout activer'}</span>
          </button>
        )}

        {accountsCount === 1 && !isOnboarding && (
          <button type="button" className="btn btn--sm btn--ghost" onClick={onAddAccount}>
            <Plus size={12} aria-hidden="true" /> Ajouter un compte
          </button>
        )}

        {!isOnboarding && (
          <button
            type="button"
            className="topbar-cmd-btn"
            onClick={onOpenCommandPalette}
            title="Ouvrir la palette de commandes (⌘K / Ctrl+K)"
          >
            <Search size={12} aria-hidden="true" />
            <span>Rechercher</span>
            <kbd className="cmd-kbd">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        )}

        {!isOnboarding && (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={onToggleMiniMode}
            title="Basculer en widget compact toujours visible (⌘M / Ctrl+M)"
          >
            <PictureInPicture2 size={12} aria-hidden="true" /> Mini
          </button>
        )}

        {!isOnboarding && (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Couper le carillon des drops rares' : 'Activer le carillon des drops rares'}
            title={soundEnabled ? 'Son des drops rares activé' : 'Son des drops rares coupé'}
          >
            {soundEnabled ? <Volume2 size={13} aria-hidden="true" /> : <VolumeX size={13} aria-hidden="true" />}
          </button>
        )}

        <button
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={onOpenGuide}
          title="Comprendre le fonctionnement en 30 secondes"
        >
          <HelpCircle size={13} aria-hidden="true" /> Aide
        </button>

        <button
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={onOpenPreferences}
          title="Anti-veille, partage Discord et mises à jour"
        >
          <Settings size={13} aria-hidden="true" />
          <span>Préférences</span>
          {discordEnabled && <span className="dot-badge" title="Discord actif" />}
        </button>

        {updater.status !== 'idle' && <UpdateTopbarPill updater={updater} onClick={onClickUpdater} />}
      </div>
    </header>
  );
};
