import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AccountMode,
  AutoTradeStatus,
  CatalogPayload,
  CockpitDrawerBounds,
  DesktopConfig,
  DesktopConfigPatch,
  DesktopStatePayload,
  DiscordConfig,
  KyaraAccount,
  MobileTransferQrPayload,
  UpdaterStatus,
  ViewportBounds
} from '../shared/types';
import { SilentDashboard, type SilentTab } from './SilentDashboard';
import { HybridViewport } from './HybridViewport';
import { extractAccountMetrics } from './dashboard-metrics';
import { UpdateOverlay } from './UpdateOverlay';
import { DiscordModal } from './DiscordModal';
import { MobileTransferModal } from './MobileTransferModal';
import { QuickGuideModal } from './QuickGuideModal';
import { Topbar } from './Topbar';
import { AccountsSidebar } from './AccountsSidebar';
import { PreferencesModal } from './PreferencesModal';
import { AddAccountModal, DeleteAccountModal, RenameAccountModal } from './AccountModals';
import { OnboardingHero } from './OnboardingHero';
import { MiniCompanionView } from './MiniCompanionView';
import { CardFoilModal, type InspectableCard } from './CardFoilModal';
import { DropToastHost } from './DropToastHost';
import type { PriceAlertInput, PriceHistoryResult } from './PriceHistoryPanel';
import { buildCommandItems, CommandPalette } from './CommandPalette';
import { isSoundEnabled, setSoundEnabled } from './sound-fx';

const RELEASES_FALLBACK_URL = 'https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest';

declare global {
  interface Window {
    kyaraDesktop: {
      getState: () => Promise<DesktopStatePayload>;
      getCatalog: () => Promise<CatalogPayload>;
      runAutoTrades: () => Promise<AutoTradeStatus>;
      createAccount: (name: string, mode?: AccountMode) => Promise<KyaraAccount>;
      updateAccount: (id: string, patch: { name?: string; mode?: AccountMode }) => Promise<KyaraAccount | null>;
      deleteAccount: (id: string) => Promise<boolean>;
      selectAccount: (id: string) => Promise<void>;
      updateConfig: (patch: DesktopConfigPatch) => Promise<DesktopConfig>;
      patchAccountSettings: (accountId: string, patch: Record<string, unknown>) => Promise<void>;
      sendAccountCommand: (accountId: string, command: Record<string, unknown>) => Promise<unknown>;
      navigateAccount: (accountId: string, url: string) => Promise<void>;
      reloadAccount: (accountId: string) => Promise<void>;
      pauseAllAccounts: () => Promise<void>;
      resumeAllAccounts: () => Promise<void>;
      setViewportBounds: (bounds: ViewportBounds | null) => Promise<void>;
      setCockpitDrawer: (drawer: CockpitDrawerBounds | null) => Promise<void>;
      checkUpdates: () => Promise<UpdaterStatus>;
      installUpdateNow: (opts?: { force?: boolean }) => Promise<boolean>;
      openExternal: (url: string) => Promise<void>;
      testDiscordWebhook: (config?: Partial<DiscordConfig>) => Promise<{ ok: boolean; message: string }>;
      setMiniMode: (enabled: boolean) => Promise<boolean>;
      importExtensionConfig: (accountId: string, rawJson: string) => Promise<{ ok: boolean; message: string }>;
      exportBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
      getPriceHistory: (characterId: number, days?: number) => Promise<PriceHistoryResult>;
      setPriceAlert: (alert: PriceAlertInput) => Promise<PriceAlertInput | null>;
      importBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
      buildMobileTransferQr: (opts?: { includeDiscord?: boolean }) => Promise<MobileTransferQrPayload>;
      onStateChanged: (cb: (payload: DesktopStatePayload) => void) => () => void;
      onUpdaterChanged: (cb: (status: UpdaterStatus) => void) => () => void;
      onWindowVisibilityChanged: (cb: (visible: boolean) => void) => () => void;
    };
  }
}

export const App: React.FC = () => {
  const [data, setData] = useState<DesktopStatePayload | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [renamingAcc, setRenamingAcc] = useState<{ id: string; name: string } | null>(null);
  const [deletingAcc, setDeletingAcc] = useState<{ id: string; name: string } | null>(null);
  const [showPrefsModal, setShowPrefsModal] = useState(false);
  const [showDiscordModal, setShowDiscordModal] = useState(false);
  const [showMobileTransferModal, setShowMobileTransferModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [settingsDrawerAccountId, setSettingsDrawerAccountId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SilentTab>('accounts');
  const [inspectedCard, setInspectedCard] = useState<InspectableCard | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());

  useEffect(() => {
    const api = window.kyaraDesktop;
    if (!api) return;
    void api.getState().then((initial) => {
      setData(initial);
      const st = initial?.updater?.status;
      if (st === 'downloading' || st === 'verifying' || st === 'downloaded' || st === 'waiting' || st === 'installing') {
        setUpdateModalOpen(true);
      }
    });
    const unsubState = api.onStateChanged(setData);
    const unsubUpd = api.onUpdaterChanged((updater) => {
      setData((prev) => (prev ? { ...prev, updater } : prev));
      if (updater.status === 'installing') {
        setUpdateModalOpen(true);
      } else if (
        (updater.status === 'downloading' || updater.status === 'downloaded' || updater.status === 'waiting') &&
        updater.availableVersion &&
        updater.availableVersion !== dismissedVersion
      ) {
        setUpdateModalOpen(true);
      }
    });
    const syncHiddenClass = (visible: boolean) => {
      document.documentElement.classList.toggle('km-window-hidden', !visible);
    };
    const onDocVis = () => syncHiddenClass(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onDocVis);
    const unsubVis = api.onWindowVisibilityChanged?.(syncHiddenClass) || (() => {});
    return () => {
      document.removeEventListener('visibilitychange', onDocVis);
      unsubVis();
      unsubState();
      unsubUpd();
    };
  }, [dismissedVersion]);

  const setBounds = useCallback((b: ViewportBounds | null) => {
    void window.kyaraDesktop?.setViewportBounds(b);
  }, []);

  const setDrawerBounds = useCallback((drawer: CockpitDrawerBounds | null) => {
    void window.kyaraDesktop?.setCockpitDrawer(drawer);
  }, []);

  const selected =
    data?.accounts.find((a) => a.account.id === data.config.selectedAccountId) || data?.accounts[0];

  const rareGallery = useMemo<InspectableCard[]>(() => {
    const accountsList = data?.accounts || [];
    const seen = new Set<string>();
    const list: Array<InspectableCard & { pulledAt: number }> = [];
    for (const snap of accountsList) {
      const pulls = snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || [];
      for (const p of pulls) {
        if (p?.rarity !== 'M' && p?.rarity !== 'L') continue;
        const name = String(p.name || 'Carte rare');
        const key = `${p.rarity}:${name}:${accountsList.length >= 2 ? snap.account.name : ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({
          name,
          rarity: p.rarity,
          image: p.image || null,
          medianPrice: typeof p.medianPrice === 'number' ? p.medianPrice : null,
          packName: p.packName || null,
          series: p.series || null,
          accountName: accountsList.length >= 2 ? snap.account.name : null,
          pulledAt: Number(p.pulledAt || 0)
        });
      }
    }
    return list
      .sort((a, b) => (a.rarity === b.rarity ? b.pulledAt - a.pulledAt : a.rarity === 'M' ? -1 : 1))
      .slice(0, 40)
      .map(({ pulledAt: _ts, ...card }) => card);
  }, [data?.accounts]);

  const toggleSound = useCallback(() => {
    setSoundEnabledState((cur) => {
      const next = !cur;
      setSoundEnabled(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!data) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'k' && !data.miniMode) {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      } else if (key === 'm') {
        e.preventDefault();
        void window.kyaraDesktop?.setMiniMode(!data.miniMode);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [data]);

  const openAccountLogin = useCallback((id: string) => {
    setSettingsDrawerAccountId(null);
    void window.kyaraDesktop.selectAccount(id);
    void window.kyaraDesktop.updateAccount(id, { mode: 'hybrid' });
  }, []);

  const commandItems = useMemo(() => {
    if (!data) return [];
    const active = data.accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
    return buildCommandItems({
      accounts: data.accounts,
      rareGallery,
      activeCount: active,
      soundEnabled,
      onNavigateTab: (tab) => {
        if (selected && selected.account.mode !== 'silent') {
          void window.kyaraDesktop.updateAccount(selected.account.id, { mode: 'silent' });
        }
        setActiveTab(tab);
      },
      onToggleMiniMode: () => void window.kyaraDesktop.setMiniMode(!data.miniMode),
      onToggleAllActive: () => {
        if (active > 0) void window.kyaraDesktop.pauseAllAccounts();
        else void window.kyaraDesktop.resumeAllAccounts();
      },
      onRunAutoTrades: () => void window.kyaraDesktop.runAutoTrades(),
      onOpenPreferences: () => setShowPrefsModal(true),
      onOpenDiscord: () => setShowDiscordModal(true),
      onAddAccount: () => setShowAddModal(true),
      onCheckUpdates: () => {
        setDismissedVersion(null);
        setUpdateModalOpen(true);
        void window.kyaraDesktop.checkUpdates();
      },
      onToggleSound: toggleSound,
      onConnectAccount: openAccountLogin,
      onOpenAccountSettings: (id) => {
        if (selected && selected.account.mode !== 'silent') {
          void window.kyaraDesktop.updateAccount(selected.account.id, { mode: 'silent' });
        }
        setActiveTab('accounts');
        void window.kyaraDesktop.selectAccount(id);
        setSettingsDrawerAccountId(id);
      },
      onRefreshAccount: (id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' }),
      onInspectCard: (card) => setInspectedCard(card),
      onOpenAdvent: selected
        ? () => {
            openAccountLogin(selected.account.id);
            void window.kyaraDesktop.navigateAccount(selected.account.id, 'https://kyara.games/avent');
          }
        : undefined
    });
  }, [data, rareGallery, soundEnabled, selected, toggleSound, openAccountLogin]);

  useEffect(() => {
    if (!data || !settingsDrawerAccountId) return;
    const exists = data.accounts.some((a) => a.account.id === settingsDrawerAccountId);
    if (!exists || (selected && selected.account.mode !== 'silent')) {
      setSettingsDrawerAccountId(null);
    }
  }, [data, selected, settingsDrawerAccountId]);

  if (!data) {
    return <div className="desktop-shell" style={{ padding: 24 }}>Chargement de KyaraPal…</div>;
  }

  const updater = data.updater;
  const activeCount = data.accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
  const isFirstTimeOnboarding =
    data.accounts.length === 0 ||
    data.accounts.every((a) => a.needsLogin && !extractAccountMetrics(a).synced);
  const anyModalOpen =
    showAddModal ||
    Boolean(renamingAcc) ||
    Boolean(deletingAcc) ||
    showPrefsModal ||
    showDiscordModal ||
    showGuideModal ||
    showCommandPalette ||
    Boolean(inspectedCard) ||
    updateModalOpen ||
    updater.status === 'installing';

  const handleConnectFirstAccount = async () => {
    if (data.accounts.length > 0) {
      openAccountLogin(data.accounts[0].account.id);
      return;
    }
    await window.kyaraDesktop.createAccount('Compte 1', 'hybrid');
  };

  const handleCreateAccount = async () => {
    const label = newAccName.trim() || `Compte ${data.accounts.length + 1}`;
    setSettingsDrawerAccountId(null);
    await window.kyaraDesktop.createAccount(label, 'hybrid');
    setNewAccName('');
    setShowAddModal(false);
  };

  if (data.miniMode) {
    return (
      <MiniCompanionView
        accounts={data.accounts}
        activeCount={activeCount}
        onExpand={() => void window.kyaraDesktop.setMiniMode(false)}
        onPauseAll={() => void window.kyaraDesktop.pauseAllAccounts()}
        onResumeAll={() => void window.kyaraDesktop.resumeAllAccounts()}
        onToggleAccountMaster={(id, next) => void window.kyaraDesktop.patchAccountSettings(id, { masterEnabled: next })}
      />
    );
  }

  return (
    <div className="desktop-shell">
      <Topbar
        accountsCount={data.accounts.length}
        activeCount={activeCount}
        isOnboarding={isFirstTimeOnboarding}
        discordEnabled={Boolean(data.config.discord?.enabled)}
        soundEnabled={soundEnabled}
        updater={updater}
        onAddAccount={() => setShowAddModal(true)}
        onResumeAll={() => void window.kyaraDesktop.resumeAllAccounts()}
        onPauseAll={() => void window.kyaraDesktop.pauseAllAccounts()}
        onToggleMiniMode={() => void window.kyaraDesktop.setMiniMode(true)}
        onToggleSound={toggleSound}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
        onOpenGuide={() => setShowGuideModal(true)}
        onOpenPreferences={() => setShowPrefsModal(true)}
        onClickUpdater={() => {
          setDismissedVersion(null);
          setUpdateModalOpen(true);
        }}
      />

      <div className="workspace">
        {!isFirstTimeOnboarding && (
          <AccountsSidebar
            accounts={data.accounts}
            selectedAccountId={selected?.account.id || null}
            onAddAccount={() => setShowAddModal(true)}
            onSelectAccount={(id) => void window.kyaraDesktop.selectAccount(id)}
            onConnectAccount={openAccountLogin}
            onRenameAccount={setRenamingAcc}
            onRequestDeleteAccount={setDeletingAcc}
          />
        )}

        <main className="main-area">
          {selected && selected.account.mode !== 'silent' ? (
            <HybridViewport
              snapshot={selected}
              modalOpen={anyModalOpen}
              onChangeMode={(id, mode) => void window.kyaraDesktop.updateAccount(id, { mode })}
              onPatchSettings={(id, patch) => void window.kyaraDesktop.patchAccountSettings(id, patch)}
              onReload={(id) => void window.kyaraDesktop.reloadAccount(id)}
              onRefresh={(id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' })}
              onBounds={setBounds}
            />
          ) : isFirstTimeOnboarding ? (
            <OnboardingHero onConnectFirstAccount={() => void handleConnectFirstAccount()} />
          ) : (
            <SilentDashboard
              accounts={data.accounts}
              activeTab={activeTab}
              selectedAccountId={selected?.account.id || null}
              settingsDrawerAccountId={settingsDrawerAccountId}
              modalOpen={anyModalOpen}
              sharedHub={data.sharedHub}
              autoTradeConfig={data.config.autoTrade}
              autoTradeStatus={data.autoTradeStatus}
              onTabChange={setActiveTab}
              onInspectCard={setInspectedCard}
              onSelectAccount={(id) => void window.kyaraDesktop.selectAccount(id)}
              onChangeMode={(id, mode) => void window.kyaraDesktop.updateAccount(id, { mode })}
              onPatchSettings={(id, patch) => void window.kyaraDesktop.patchAccountSettings(id, patch)}
              onSendCommand={(id, cmd) => void window.kyaraDesktop.sendAccountCommand(id, cmd)}
              onOpenSettings={(id) => setSettingsDrawerAccountId((cur) => (cur === id ? null : id))}
              onCloseSettings={() => setSettingsDrawerAccountId(null)}
              onConnectAccount={openAccountLogin}
              onDrawerBounds={setDrawerBounds}
              onLoadCatalog={() => window.kyaraDesktop.getCatalog()}
              onUpdateAutoTrade={(patch) =>
                void window.kyaraDesktop.updateConfig({
                  autoTrade: { ...(data.config.autoTrade || {}), ...patch }
                })
              }
              onRunAutoTrades={() => void window.kyaraDesktop.runAutoTrades()}
            />
          )}
        </main>
      </div>

      {showAddModal && (
        <AddAccountModal
          defaultPlaceholder={`Ex. Compte ${data.accounts.length + 1}`}
          value={newAccName}
          onChange={setNewAccName}
          onConfirm={() => void handleCreateAccount()}
          onClose={() => setShowAddModal(false)}
        />
      )}
      {renamingAcc && (
        <RenameAccountModal
          name={renamingAcc.name}
          onChange={(name) => setRenamingAcc({ ...renamingAcc, name })}
          onSave={() => {
            if (renamingAcc.name.trim()) {
              void window.kyaraDesktop.updateAccount(renamingAcc.id, { name: renamingAcc.name.trim() });
            }
            setRenamingAcc(null);
          }}
          onClose={() => setRenamingAcc(null)}
        />
      )}
      {deletingAcc && (
        <DeleteAccountModal
          accountName={deletingAcc.name}
          onConfirm={() => {
            void window.kyaraDesktop.deleteAccount(deletingAcc.id);
            setDeletingAcc(null);
          }}
          onClose={() => setDeletingAcc(null)}
        />
      )}
      {showPrefsModal && (
        <PreferencesModal
          appVersion={data.appVersion}
          config={data.config}
          accounts={data.accounts}
          updater={updater}
          onTogglePreventSleep={(preventSleep) => void window.kyaraDesktop.updateConfig({ preventSleep })}
          onToggleLaunchAtLogin={(launchAtLogin) => void window.kyaraDesktop.updateConfig({ launchAtLogin })}
          onToggleLightBackground={(lightBackgroundViews) => void window.kyaraDesktop.updateConfig({ lightBackgroundViews })}
          onExportBackup={(password) => window.kyaraDesktop.exportBackup(password)}
          onImportBackup={(password) => window.kyaraDesktop.importBackup(password)}
          onImportExtensionConfig={(accountId, rawJson) => window.kyaraDesktop.importExtensionConfig(accountId, rawJson)}
          onOpenDiscord={() => {
            setShowPrefsModal(false);
            setShowDiscordModal(true);
          }}
          onOpenMobileTransfer={() => {
            setShowPrefsModal(false);
            setShowMobileTransferModal(true);
          }}
          onCheckUpdates={() => {
            setShowPrefsModal(false);
            setDismissedVersion(null);
            setUpdateModalOpen(true);
            void window.kyaraDesktop.checkUpdates();
          }}
          onClose={() => setShowPrefsModal(false)}
        />
      )}
      {showGuideModal && <QuickGuideModal onClose={() => setShowGuideModal(false)} />}
      {showDiscordModal && (
        <DiscordModal
          initial={data.config.discord}
          onSave={(discord) => void window.kyaraDesktop.updateConfig({ discord })}
          onTest={(discord) => window.kyaraDesktop.testDiscordWebhook(discord)}
          onClose={() => setShowDiscordModal(false)}
        />
      )}
      {showMobileTransferModal && (
        <MobileTransferModal
          onBuildQr={(opts) => window.kyaraDesktop.buildMobileTransferQr(opts)}
          onClose={() => setShowMobileTransferModal(false)}
        />
      )}
      {(updateModalOpen || updater.status === 'installing') && (
        <UpdateOverlay
          updater={updater}
          autoInstallUpdates={data.config.autoInstallUpdates}
          onToggleAutoInstall={(next) => void window.kyaraDesktop.updateConfig({ autoInstallUpdates: next })}
          onInstallNow={() => void window.kyaraDesktop.installUpdateNow({ force: true })}
          onCheckAgain={() => void window.kyaraDesktop.checkUpdates()}
          onOpenRelease={() => void window.kyaraDesktop.openExternal(updater.releaseUrl || RELEASES_FALLBACK_URL)}
          onDismiss={() => {
            if (updater.availableVersion) setDismissedVersion(updater.availableVersion);
            setUpdateModalOpen(false);
          }}
        />
      )}
      <CardFoilModal
        card={inspectedCard}
        gallery={rareGallery}
        onSelectCard={setInspectedCard}
        onClose={() => setInspectedCard(null)}
      />
      <CommandPalette
        open={showCommandPalette}
        items={commandItems}
        onClose={() => setShowCommandPalette(false)}
      />
      <DropToastHost
        accounts={data.accounts}
        soundEnabled={soundEnabled}
        onInspectCard={setInspectedCard}
      />
    </div>
  );
};
