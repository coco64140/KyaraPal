import React from 'react';
import { ArrowLeftRight, CalendarDays, CircleCheck, History, LibraryBig, Search, Target, Users, type LucideIcon } from 'lucide-react';
import type { UpdaterStatus } from '../shared/types';
import { UpdateTopbarPill } from './UpdateOverlay';
import { Brand, Menu, type MenuItem } from './ui';

export type MainTab = 'accounts' | 'collections' | 'activity' | 'deals' | 'goals' | 'approvals' | 'agenda';
export const MAIN_TABS: Array<[MainTab, string]> = [
  ['accounts', 'Comptes'],
  ['collections', 'Collection'],
  ['activity', 'Activité'],
  ['deals', 'Trading'],
  ['goals', 'Objectifs'],
  ['approvals', 'À valider'],
  ['agenda', 'Agenda']
];

const ICONS: Record<MainTab, LucideIcon> = {
  accounts: Users, collections: LibraryBig, activity: History, deals: ArrowLeftRight, goals: Target, approvals: CircleCheck, agenda: CalendarDays
};

interface AppMenuProps {
  menuItems: MenuItem[];
  onMenuOpenChange: (open: boolean) => void;
}

/** Where to go, always in view: the screens, then everything rarely used behind one menu. */
export const Rail: React.FC<AppMenuProps & {
  activeTab: MainTab;
  pendingApprovals: number;
  onTabChange: (tab: MainTab) => void;
}> = ({ activeTab, pendingApprovals, menuItems, onTabChange, onMenuOpenChange }) => {
  const onTabsKeyDown = (e: React.KeyboardEvent) => {
    const idx = MAIN_TABS.findIndex(([id]) => id === activeTab);
    const last = MAIN_TABS.length - 1;
    const next =
      e.key === 'ArrowDown' ? (idx + 1) % (last + 1)
      : e.key === 'ArrowUp' ? (idx + last) % (last + 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : -1;
    if (next < 0) return;
    e.preventDefault();
    onTabChange(MAIN_TABS[next][0]);
    document.getElementById(`tab-${MAIN_TABS[next][0]}`)?.focus();
  };

  return (
    <nav className="rail" aria-label="KyaraPal">
      <Brand size={34} />
      <div className="rail__tabs" role="tablist" aria-label="Sections" aria-orientation="vertical" onKeyDown={onTabsKeyDown}>
        {MAIN_TABS.map(([id, label], i) => {
          const Icon = ICONS[id];
          return (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              className="rail__item"
              title={`${label} (${/mac/i.test(navigator.userAgent) ? '⌘' : 'Ctrl '}${i + 1})`}
              aria-selected={activeTab === id}
              aria-controls="main-panel"
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => onTabChange(id)}
            >
              <Icon size={20} aria-hidden="true" />
              {label}
              {id === 'approvals' && pendingApprovals > 0 && <span className="rail__count">{pendingApprovals}</span>}
            </button>
          );
        })}
      </div>
      <Menu label="Plus d'options" text="Plus" items={menuItems} onOpenChange={onMenuOpenChange} />
    </nav>
  );
};

/** Title of the screen, search and global pause. Before the first connection it only holds the name and the menu. */
export const Topbar: React.FC<AppMenuProps & {
  title: string;
  accountsCount: number;
  activeCount: number;
  isOnboarding: boolean;
  updater: UpdaterStatus;
  onToggleAll: () => void;
  onOpenCommandPalette: () => void;
  onClickUpdater: () => void;
}> = ({ title, accountsCount, activeCount, isOnboarding, updater, menuItems, onToggleAll, onOpenCommandPalette, onMenuOpenChange, onClickUpdater }) => (
  <header className="bar">
    {isOnboarding ? <span className="bar__brand"><Brand size={24} /> KyaraPal</span> : <h1>{title}</h1>}
    {updater.status !== 'idle' && <UpdateTopbarPill updater={updater} onClick={onClickUpdater} />}
    {isOnboarding ? <Menu label="Plus d'options" items={menuItems} onOpenChange={onMenuOpenChange} /> : (
      <>
        <button type="button" className="bar__search" onClick={onOpenCommandPalette}>
          <Search size={16} aria-hidden="true" />
          <span>Rechercher</span>
          <span className="bar__hint">{/mac/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</span>
        </button>
        {accountsCount >= 2 && (
          <button type="button" className="btn" onClick={onToggleAll}>
            {activeCount > 0 ? 'Tout mettre en pause' : 'Tout relancer'}
          </button>
        )}
      </>
    )}
  </header>
);
