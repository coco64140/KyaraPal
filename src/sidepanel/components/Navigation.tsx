import React from 'react';
import { t } from '../../lib/i18n';

export type TabId = 'autopilot' | 'duplicates' | 'market' | 'wishlist' | 'boosters' | 'settings';

export interface NavigationProps {
  tabIds: readonly TabId[];
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  duplicatesCount: number;
  dealsCount: number;
  wishlistCount: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  tabIds,
  activeTab,
  onTabChange,
  duplicatesCount,
  dealsCount,
  wishlistCount
}) => {
  const allTabs: Array<{ id: TabId; labelKey: string; badge?: number }> = [
    { id: 'autopilot', labelKey: 'tabAutopilot' },
    { id: 'duplicates', labelKey: 'tabDuplicates', badge: duplicatesCount },
    { id: 'market', labelKey: 'tabMarket', badge: dealsCount },
    { id: 'wishlist', labelKey: 'tabWishlist', badge: wishlistCount },
    { id: 'boosters', labelKey: 'tabBoosters' },
    { id: 'settings', labelKey: 'tabSettings' }
  ];
  const tabs = allTabs.filter((tab) => tabIds.includes(tab.id));

  const handleKeyDown = (event: React.KeyboardEvent) => {
    const index = tabs.findIndex((tab) => tab.id === activeTab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length : null;
    if (next === null) return;
    event.preventDefault();
    onTabChange(tabs[next].id);
    document.getElementById(`km-tab-${tabs[next].id}`)?.focus();
  };

  return (
    <nav onKeyDown={handleKeyDown} className="tab-nav" role="tablist" aria-label="Sections de KyaraPal">
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`km-tab-${tab.id}`}
            aria-controls={`km-panel-${tab.id}`}
            tabIndex={isActive ? 0 : -1}
            aria-selected={isActive}
            className={`tab-btn ${isActive ? 'is-active' : ''}`}
            onClick={() => onTabChange(tab.id)}
          >
            <span className="tab-label">{t(tab.labelKey)}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="tab-badge">{tab.badge > 99 ? '99+' : tab.badge}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
};
