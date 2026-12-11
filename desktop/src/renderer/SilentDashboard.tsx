import React, { useMemo } from 'react';
import { Activity, BarChart3, Layers, LayoutDashboard } from 'lucide-react';
import type { AccountSnapshot, AutoTradeConfig, AutoTradeStatus, CatalogPayload, CockpitDrawerBounds, SharedHubStats } from '../shared/types';
import { AccountCard } from './AccountCard';
import { ConnectionGuide } from './ConnectionGuide';
import { MultiAccountSummary } from './MultiAccountSummary';
import { CockpitDrawer } from './CockpitDrawer';
import { CollectionsPanel } from './CollectionsPanel';
import { ActivityPanel } from './ActivityPanel';
import { EconomyPanel } from './EconomyPanel';
import { TrophyShowcase } from './TrophyShowcase';
import { NextRewardRadar } from './NextRewardRadar';
import type { InspectableCard } from './CardFoilModal';
import { useSlidingTabIndicator } from './useUiPolish';
import type { AccountMode } from '../shared/types';

export type SilentTab = 'accounts' | 'collections' | 'activity' | 'economy';
const TAB_ORDER: SilentTab[] = ['accounts', 'collections', 'activity', 'economy'];

interface Props {
  accounts: AccountSnapshot[];
  activeTab: SilentTab;
  selectedAccountId: string | null;
  settingsDrawerAccountId: string | null;
  modalOpen: boolean;
  sharedHub?: SharedHubStats;
  autoTradeConfig?: AutoTradeConfig;
  autoTradeStatus?: AutoTradeStatus;
  onTabChange: (tab: SilentTab) => void;
  onInspectCard: (card: InspectableCard) => void;
  onSelectAccount: (id: string) => void;
  onChangeMode: (id: string, mode: AccountMode) => void;
  onPatchSettings: (id: string, patch: Record<string, unknown>) => void;
  onSendCommand: (id: string, command: Record<string, unknown>) => void;
  onOpenSettings: (accountId: string) => void;
  onCloseSettings: () => void;
  onConnectAccount: (accountId: string) => void;
  onDrawerBounds: (drawer: CockpitDrawerBounds | null) => void;
  onLoadCatalog: () => Promise<CatalogPayload>;
  onUpdateAutoTrade: (patch: Partial<AutoTradeConfig>) => void;
  onRunAutoTrades: () => void;
}

/** Main Arrière-plan workspace with adaptive 1-account/multi-account tabs and docked CockpitDrawer. */
export const SilentDashboard: React.FC<Props> = ({
  accounts,
  activeTab,
  selectedAccountId,
  settingsDrawerAccountId,
  modalOpen,
  sharedHub,
  autoTradeConfig,
  autoTradeStatus,
  onTabChange,
  onInspectCard,
  onSelectAccount,
  onChangeMode,
  onPatchSettings,
  onSendCommand,
  onOpenSettings,
  onCloseSettings,
  onConnectAccount,
  onDrawerBounds,
  onLoadCatalog,
  onUpdateAutoTrade,
  onRunAutoTrades
}) => {
  const tabsNavRef = useSlidingTabIndicator(activeTab);

  const drawerAccount = useMemo(
    () => (settingsDrawerAccountId ? accounts.find((a) => a.account.id === settingsDrawerAccountId) || null : null),
    [accounts, settingsDrawerAccountId]
  );

  const isMulti = accounts.length >= 2;
  const isFullHeightTab = activeTab === 'collections' || activeTab === 'activity' || activeTab === 'economy';

  const handleTabsKeyDown = (e: React.KeyboardEvent) => {
    const idx = TAB_ORDER.indexOf(activeTab);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    const target = TAB_ORDER[nextIdx];
    onTabChange(target);
    document.getElementById(`tab-${target}`)?.focus();
  };

  return (
    <div className="silent-layout">
      <div className={`silent-scroll ${isFullHeightTab ? 'silent-scroll--fullheight' : ''}`}>
        <div className="silent-tabs">
          <div
            ref={tabsNavRef}
            className="silent-tabs__nav"
            role="tablist"
            aria-label="Sections principales"
            onKeyDown={handleTabsKeyDown}
          >
            <button
              id="tab-accounts"
              type="button"
              role="tab"
              aria-selected={activeTab === 'accounts'}
              aria-controls="panel-accounts"
              tabIndex={activeTab === 'accounts' ? 0 : -1}
              className={`silent-tab ${activeTab === 'accounts' ? 'is-active' : ''}`}
              onClick={() => onTabChange('accounts')}
            >
              <LayoutDashboard size={14} aria-hidden="true" />
              <span>{isMulti ? `Mes comptes (${accounts.length})` : 'Mon compte'}</span>
            </button>

            <button
              id="tab-collections"
              type="button"
              role="tab"
              aria-selected={activeTab === 'collections'}
              aria-controls="panel-collections"
              tabIndex={activeTab === 'collections' ? 0 : -1}
              className={`silent-tab ${activeTab === 'collections' ? 'is-active' : ''}`}
              onClick={() => onTabChange('collections')}
            >
              <Layers size={14} aria-hidden="true" />
              <span>{isMulti ? 'Collections' : 'Ma collection'}</span>
            </button>

            <button
              id="tab-activity"
              type="button"
              role="tab"
              aria-selected={activeTab === 'activity'}
              aria-controls="panel-activity"
              tabIndex={activeTab === 'activity' ? 0 : -1}
              className={`silent-tab ${activeTab === 'activity' ? 'is-active' : ''}`}
              onClick={() => onTabChange('activity')}
            >
              <Activity size={14} aria-hidden="true" />
              <span>Drops &amp; Activité</span>
            </button>

            <button
              id="tab-economy"
              type="button"
              role="tab"
              aria-selected={activeTab === 'economy'}
              aria-controls="panel-economy"
              tabIndex={activeTab === 'economy' ? 0 : -1}
              className={`silent-tab ${activeTab === 'economy' ? 'is-active' : ''}`}
              onClick={() => onTabChange('economy')}
            >
              <BarChart3 size={14} aria-hidden="true" />
              <span>Économie</span>
            </button>

            <span className="silent-tabs__indicator" aria-hidden="true" />
          </div>
        </div>

        <div
          key={activeTab}
          role="tabpanel"
          id={`panel-${activeTab}`}
          aria-labelledby={`tab-${activeTab}`}
          className="km-panel-enter"
          style={
            isFullHeightTab
              ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }
              : { display: 'flex', flexDirection: 'column', gap: 14 }
          }
        >
          {activeTab === 'accounts' && (
            <>
              <ConnectionGuide accounts={accounts} onConnect={onConnectAccount} />
              <MultiAccountSummary accounts={accounts} sharedHub={sharedHub} />
              <TrophyShowcase
                accounts={accounts}
                onInspectCard={onInspectCard}
                onOpenActivity={() => onTabChange('activity')}
              />
              <NextRewardRadar
                accounts={accounts}
                onConnectAccount={onConnectAccount}
                onOpenCollections={() => onTabChange('collections')}
              />

              <div className={`accounts-grid ${!isMulti ? 'accounts-grid--single' : ''}`}>
                {accounts.map((snap, idx) => (
                  <AccountCard
                    key={snap.account.id}
                    snap={snap}
                    staggerIndex={idx}
                    isSelected={snap.account.id === selectedAccountId}
                    isSettingsOpen={snap.account.id === settingsDrawerAccountId}
                    onSelect={onSelectAccount}
                    onPatchSettings={onPatchSettings}
                    onSendCommand={onSendCommand}
                    onOpenSettings={onOpenSettings}
                    onConnect={onConnectAccount}
                  />
                ))}
              </div>
            </>
          )}

          {activeTab === 'collections' && (
            <CollectionsPanel
              accounts={accounts}
              selectedAccountId={selectedAccountId}
              autoTradeConfig={autoTradeConfig}
              autoTradeStatus={autoTradeStatus}
              onLoadCatalog={onLoadCatalog}
              onUpdateAutoTrade={onUpdateAutoTrade}
              onRunAutoTrades={onRunAutoTrades}
              onInspectCard={onInspectCard}
            />
          )}

          {activeTab === 'activity' && <ActivityPanel accounts={accounts} onInspectCard={onInspectCard} />}

          {activeTab === 'economy' && <EconomyPanel accounts={accounts} onInspectCard={onInspectCard} />}
        </div>
      </div>

      {drawerAccount && (
        <CockpitDrawer
          account={drawerAccount}
          accounts={accounts}
          modalOpen={modalOpen}
          onSelectAccount={(id) => {
            onSelectAccount(id);
            onOpenSettings(id);
          }}
          onOpenHybrid={(id) => {
            onCloseSettings();
            onSelectAccount(id);
            onChangeMode(id, 'hybrid');
          }}
          onClose={onCloseSettings}
          onDrawerBounds={onDrawerBounds}
        />
      )}
    </div>
  );
};
