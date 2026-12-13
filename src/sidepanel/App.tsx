import React, { useState, useEffect } from 'react';
import type { TabId } from './components/Navigation';
import { Header } from './components/Header';
import { KpiGrid } from './components/KpiGrid';
import { Navigation } from './components/Navigation';
import { Toast } from './components/Toast';
import { AutopilotTab } from './components/tabs/AutopilotTab';
import { DuplicatesTab } from './components/tabs/DuplicatesTab';
import { MarketTab } from './components/tabs/MarketTab';
import { WishlistTab } from './components/tabs/WishlistTab';
import { BoostersTab } from './components/tabs/BoostersTab';
import { SettingsTab } from './components/tabs/SettingsTab';
import { useDashboard } from './hooks/useDashboard';
import { useSettings } from './hooks/useSettings';
import { useJournal, useCumulativeStats } from './hooks/useJournal';
import { useWishlist } from './hooks/useWishlist';
import { useBestPulls } from './hooks/useBestPulls';
import { UpdateNotice } from './components/UpdateNotice';
import { DesktopPromoBanner, openDesktopReleaseUrl } from './components/DesktopPromoBanner';

const VALID_TABS: readonly TabId[] = ['autopilot', 'duplicates', 'market', 'wishlist', 'boosters', 'settings'];

/** KyaraPal Desktop shows this panel beside the site: its own window already has the pilot, the figures and the settings. */
const TOOLS_ONLY = new URLSearchParams(window.location.search).has('tools');
const TOOL_TABS: readonly TabId[] = ['duplicates', 'market', 'wishlist', 'boosters'];
const TABS = TOOLS_ONLY ? TOOL_TABS : VALID_TABS;

function resolveInitialTab(): TabId {
  const raw = new URLSearchParams(window.location.search).get('tab');
  return TABS.find((tab) => tab === raw) ?? TABS[0];
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>(resolveInitialTab);
  const [visitedTabs, setVisitedTabs] = useState<Set<TabId>>(() => new Set([resolveInitialTab()]));
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const { dashboard, pinnedCards, loading, error, refresh, scanDeals, togglePin } = useDashboard();
  const { settings, updateSettings } = useSettings();
  const { journal, buyHistory, clearJournal, clearBuyHistory } = useJournal();
  const { stats, resetRoi } = useCumulativeStats();
  const { wishlist, addWish, removeWish } = useWishlist();
  const { bestPulls, clearBestPulls } = useBestPulls();

  useEffect(() => {
    const search = window.location.search;
    if (TOOLS_ONLY) document.documentElement.classList.add('km-mode-tools');
    const isOverlay = search.includes('mode=overlay');
    if (isOverlay) {
      document.documentElement.classList.add('km-mode-overlay', 'km-mode-full');
    } else if (search.includes('mode=full')) {
      document.documentElement.classList.add('km-mode-full');
    }
    if (!isOverlay) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
          (event.target as HTMLElement).blur();
          return;
        }
        window.parent.postMessage({ type: 'km:close-overlay' }, '*');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleTabChange = (tab: TabId) => {
    setVisitedTabs((visited) => new Set([...visited, tab]));
    setActiveTab(tab);
  };

  const toastTimerRef = React.useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 3200);
  };

  const duplicates = dashboard?.duplicates || [];
  const deals = dashboard?.deals || [];
  const trades = dashboard?.trades || [];
  const suggestions = dashboard?.wishlistSuggestions || [];

  return (
    <div className="app-shell">
      <header className="app-header">
        {!TOOLS_ONLY && (
          <>
            <Header
              dashboard={dashboard}
              loading={loading}
              onRefresh={() => refresh(true)}
            />

            <KpiGrid
              dashboard={dashboard}
              maxListings={settings.autoSellMaxListings || 10}
            />
          </>
        )}

        <Navigation
          tabIds={TABS}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          duplicatesCount={duplicates.length}
          dealsCount={deals.length}
          wishlistCount={wishlist.length}
        />
        {TOOLS_ONLY && (
          <div className="tools-sync">
            <span>
              {dashboard?.updatedAt
                ? `Actualisé à ${new Date(dashboard.updatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                : 'Pas encore actualisé'}
            </span>
            <button type="button" disabled={loading} onClick={() => void refresh(true)}>{loading ? 'Actualisation…' : 'Actualiser'}</button>
          </div>
        )}
      </header>

      <main className="app-main">
        {!TOOLS_ONLY && <UpdateNotice />}
        {!TOOLS_ONLY && <DesktopPromoBanner />}
        {(error || dashboard?.error) && <div className="connection-notice" role="alert">
          <p>{error || dashboard?.error}</p>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button className="btn btn--ghost btn--xs" onClick={() => void chrome.runtime.sendMessage({ type: 'km:open-kyara-tab' })}>Ouvrir Kyara</button>
            {chrome.runtime?.id !== 'kyara-manager-desktop' && (
              <button className="btn btn--ghost btn--xs" onClick={openDesktopReleaseUrl}>
                Ou utiliser l'app Desktop sans onglet →
              </button>
            )}
          </div>
        </div>}
        {settings.dryRun && <p className="connection-notice" role="status">Mode simulation actif : aucune modification envoyée à Kyara.</p>}
        {visitedTabs.has('autopilot') && (
          <div
            key="autopilot"
            role="tabpanel"
            id="km-panel-autopilot"
            aria-labelledby="km-tab-autopilot"
            className={`tab-panel ${activeTab === 'autopilot' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'autopilot'}
            inert={activeTab !== 'autopilot' ? true : undefined}
          >
            <AutopilotTab
              dashboard={dashboard}
              settings={settings}
              stats={stats}
              journal={journal}
              buyHistory={buyHistory}
              bestPulls={bestPulls}
              onUpdateSettings={(partial) => { void updateSettings(partial).catch((err) => showToast(err.message)); }}
              onResetRoi={resetRoi}
              onClearJournal={clearJournal}
              onClearBuyHistory={clearBuyHistory}
              onClearBestPulls={clearBestPulls}
              onNavigateTab={handleTabChange}
              onToast={showToast}
            />
          </div>
        )}

        {visitedTabs.has('duplicates') && (
          <div
            key="duplicates"
            role="tabpanel"
            id="km-panel-duplicates"
            aria-labelledby="km-tab-duplicates"
            className={`tab-panel ${activeTab === 'duplicates' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'duplicates'}
            inert={activeTab !== 'duplicates' ? true : undefined}
          >
            <DuplicatesTab
              duplicates={duplicates}
              stats={dashboard?.collectionStats}
              activeListings={dashboard?.activeListings || []}
              maxSlots={settings.autoSellMaxListings || 10}
              pinnedCards={pinnedCards}
              settings={settings}
              onTogglePin={togglePin}
              onToast={showToast}
              onRefresh={() => refresh(false)}
            />
          </div>
        )}

        {visitedTabs.has('market') && (
          <div
            key="market"
            role="tabpanel"
            id="km-panel-market"
            aria-labelledby="km-tab-market"
            className={`tab-panel ${activeTab === 'market' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'market'}
            inert={activeTab !== 'market' ? true : undefined}
          >
            <MarketTab
              deals={deals}
              trades={trades}
              dashboard={dashboard}
              settings={settings}
              onUpdateSettings={(partial) => { void updateSettings(partial).catch((err) => showToast(err.message)); }}
              onToast={showToast}
              onRefresh={() => refresh(true)}
              onScanDeals={scanDeals}
            />
          </div>
        )}

        {visitedTabs.has('wishlist') && (
          <div
            key="wishlist"
            role="tabpanel"
            id="km-panel-wishlist"
            aria-labelledby="km-tab-wishlist"
            className={`tab-panel ${activeTab === 'wishlist' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'wishlist'}
            inert={activeTab !== 'wishlist' ? true : undefined}
          >
            <WishlistTab
              wishlist={wishlist.map((wish) => {
                const matching = deals.filter((deal) => deal.characterId === wish.characterId).sort((a, b) => a.buyPrice - b.buyPrice);
                return { ...wish, lowestMarketPrice: matching[0]?.buyPrice ?? null, bestListingId: matching[0]?.listingId ?? null };
              })}
              suggestions={suggestions}
              duplicates={duplicates}
              deals={deals}
              onAddWish={addWish}
              onRemoveWish={removeWish}
              onToast={showToast}
              onRefresh={() => refresh(false, true)}
            />
          </div>
        )}

        {visitedTabs.has('boosters') && (
          <div
            key="boosters"
            role="tabpanel"
            id="km-panel-boosters"
            aria-labelledby="km-tab-boosters"
            className={`tab-panel ${activeTab === 'boosters' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'boosters'}
            inert={activeTab !== 'boosters' ? true : undefined}
          >
            <BoostersTab
              boosters={dashboard?.boosters}
              settings={settings}
              renaissance={dashboard?.renaissance}
              onToast={showToast}
              onRefresh={() => refresh(false)}
            />
          </div>
        )}

        {visitedTabs.has('settings') && (
          <div
            key="settings"
            role="tabpanel"
            id="km-panel-settings"
            aria-labelledby="km-tab-settings"
            className={`tab-panel ${activeTab === 'settings' ? 'is-active' : 'is-inactive'}`}
            aria-hidden={activeTab !== 'settings'}
            inert={activeTab !== 'settings' ? true : undefined}
          >
            <SettingsTab
              settings={settings}
              onUpdateSettings={updateSettings}
              onToast={showToast}
            />
          </div>
        )}
      </main>

      <Toast message={toastMessage} />
    </div>
  );
};
