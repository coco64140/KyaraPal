import React from 'react';
import type { UpdaterStatus } from '../shared/types';
import { UpdateTopbarPill } from './UpdateOverlay';
import { Menu, type MenuItem } from './ui';

export type MainTab = 'accounts' | 'collections' | 'activity' | 'deals' | 'goals' | 'approvals' | 'agenda';
export const MAIN_TABS: Array<[MainTab, string]> = [
  ['accounts', 'Comptes'],
  ['collections', 'Collection'],
  ['activity', 'Activité'],
  ['deals', 'Affaires'],
  ['goals', 'Objectifs'],
  ['approvals', 'À valider'],
  ['agenda', 'Agenda']
];

interface TopbarProps {
  activeTab: MainTab;
  accountsCount: number;
  activeCount: number;
  pendingApprovals: number;
  isOnboarding: boolean;
  updater: UpdaterStatus;
  menuItems: MenuItem[];
  onTabChange: (tab: MainTab) => void;
  onToggleAll: () => void;
  onOpenCommandPalette: () => void;
  onMenuOpenChange: (open: boolean) => void;
  onClickUpdater: () => void;
}

/** The single navigation bar: tabs, search, global pause, and everything rarely used behind one menu. */
export const Topbar: React.FC<TopbarProps> = ({
  activeTab,
  accountsCount,
  activeCount,
  pendingApprovals,
  isOnboarding,
  updater,
  menuItems,
  onTabChange,
  onToggleAll,
  onOpenCommandPalette,
  onMenuOpenChange,
  onClickUpdater
}) => {
  const isMac = /mac/i.test(navigator.userAgent);

  const onTabsKeyDown = (e: React.KeyboardEvent) => {
    const idx = MAIN_TABS.findIndex(([id]) => id === activeTab);
    const last = MAIN_TABS.length - 1;
    const next =
      e.key === 'ArrowRight' ? (idx + 1) % (last + 1)
      : e.key === 'ArrowLeft' ? (idx + last) % (last + 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : -1;
    if (next < 0) return;
    e.preventDefault();
    onTabChange(MAIN_TABS[next][0]);
    document.getElementById(`tab-${MAIN_TABS[next][0]}`)?.focus();
  };

  return (
    <header className="bar">
      <span className="bar__brand">KyaraPal</span>
      <div className="bar__tabs" role="tablist" aria-label="Sections" onKeyDown={onTabsKeyDown}>
        {!isOnboarding && MAIN_TABS.map(([id, label]) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={activeTab === id}
            aria-controls="main-panel"
            tabIndex={activeTab === id ? 0 : -1}
            onClick={() => onTabChange(id)}
          >
            {label}
            {id === 'approvals' && pendingApprovals > 0 && <span className="tab__count">{pendingApprovals}</span>}
          </button>
        ))}
      </div>
      {updater.status !== 'idle' && <UpdateTopbarPill updater={updater} onClick={onClickUpdater} />}
      {!isOnboarding && (
        <button type="button" className="bar__search" onClick={onOpenCommandPalette}>
          <span>Rechercher</span>
          <span className="bar__hint">{isMac ? '⌘K' : 'Ctrl K'}</span>
        </button>
      )}
      {!isOnboarding && accountsCount >= 2 && (
        <button type="button" className="btn" onClick={onToggleAll}>
          {activeCount > 0 ? 'Tout mettre en pause' : 'Tout relancer'}
        </button>
      )}
      <Menu label="Plus d'options" items={menuItems} onOpenChange={onMenuOpenChange} />
    </header>
  );
};
