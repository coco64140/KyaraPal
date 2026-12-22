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
import { ACTION_COMMANDS, describeResult, type AccountAction } from './account-actions';
import { AccountSettings, type SettingsSection } from './AccountSettings';
import { AccountsView } from './AccountsView';
import { ActivityPanel, type ActivityView } from './ActivityPanel';
import { CollectionsPanel } from './CollectionsPanel';
import { DealsPanel } from './DealsPanel';
import { ApprovalsPanel } from './ApprovalsPanel';
import { listApprovals } from './approvals-report';
import { AgendaPanel } from './AgendaPanel';
import { GoalsPanel } from './GoalsPanel';
import { LotModal } from './LotModal';
import { useAwayReport } from './useAwayReport';
import { useReleaseNotes } from './useReleaseNotes';
import { ReleaseNotesModal } from './ReleaseNotesModal';
import { HybridViewport } from './HybridViewport';
import { extractAccountMetrics } from './dashboard-metrics';
import { UpdateOverlay } from './UpdateOverlay';
import { DiscordModal } from './DiscordModal';
import { TelegramModal } from './TelegramModal';
import { MobileTransferModal } from './MobileTransferModal';
import { QuickGuideModal } from './QuickGuideModal';
import { MAIN_TABS, Rail, Topbar, type MainTab } from './Topbar';
import { CardImages, toInspectable, type MenuItem } from './ui';
import { PreferencesModal } from './PreferencesModal';
import { AddAccountModal, DeleteAccountModal, RenameAccountModal } from './AccountModals';
import { OnboardingHero } from './OnboardingHero';
import { MiniCompanionView } from './MiniCompanionView';
import { CardSheet, type InspectableCard, type SendCardCommand } from './CardSheet';
import { DropToastHost } from './DropToastHost';
import type { PriceAlertInput, PriceHistoryResult } from './PriceHistoryPanel';
import { buildCommandItems, CommandPalette } from './CommandPalette';
import type { CommandResponse } from '../../../src/types/messages';
import { isSoundEnabled, setSoundEnabled } from './sound-fx';
import { isAndroid } from './android-host';
import { saveHomeStyle, saveUi, storedHomeStyle, storedUi, type HomeStyle, type UiChoice } from './ui-choice';
import { listTodo } from './next/HomeScreen';
import { NextScreens } from './next/NextScreens';
import { PAGE_OF_TAB, type NextApp, type NextPage } from './next/parts';
import { PAGES, Sidebar } from './next/Sidebar';

const RELEASES_FALLBACK_URL = 'https://github.com/coco64140/KyaraPal/releases/tag/desktop-latest';

declare global {
  interface Window {
    kyaraDesktop: {
      getState: () => Promise<DesktopStatePayload>;
      getCatalog: () => Promise<CatalogPayload>;
      runAutoTrades: () => Promise<AutoTradeStatus>;
      sendChakra: (fromId: string, toId: string, amount: number) => Promise<{ ok: boolean; error?: string }>;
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
      connectTelegram: (token: string) => Promise<{ ok: boolean; message: string }>;
      disconnectTelegram: () => Promise<void>;
      setMiniMode: (enabled: boolean) => Promise<boolean>;
      importExtensionConfig: (accountId: string, rawJson: string) => Promise<{ ok: boolean; message: string }>;
      exportBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
      getPriceHistory: (characterId: number, days?: number) => Promise<PriceHistoryResult>;
      setPriceAlert: (alert: PriceAlertInput) => Promise<PriceAlertInput | null>;
      importBackup: (password: string) => Promise<{ ok: boolean; message: string }>;
      buildMobileTransferQr: (opts?: { includeDiscord?: boolean }) => Promise<MobileTransferQrPayload>;
      onStateChanged: (cb: (payload: DesktopStatePayload) => void) => () => void;
      onUpdaterChanged: (cb: (status: UpdaterStatus) => void) => () => void;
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
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [showMobileTransferModal, setShowMobileTransferModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showLotModal, setShowLotModal] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('accounts');
  const [activityView, setActivityView] = useState<ActivityView>('journal');
  const [menuOpen, setMenuOpen] = useState(false);
  const [inspectedCard, setInspectedCard] = useState<InspectableCard | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());
  const [ui, setUi] = useState<UiChoice>(() => storedUi() ?? 'classic');
  const [isUiOffered, setIsUiOffered] = useState(() => storedUi() === null);
  const [page, setPage] = useState<NextPage>('home');
  const [homeStyle, setHomeStyleState] = useState<HomeStyle>(storedHomeStyle);
  const [pilotSection, setPilotSection] = useState<SettingsSection>('boosters');
  const isNew = ui === 'new';

  const chooseUi = useCallback((next: UiChoice) => {
    saveUi(next);
    setUi(next);
    setIsUiOffered(false);
  }, []);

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
    return () => {
      unsubState();
      unsubUpd();
    };
  }, [dismissedVersion]);

  const news = useReleaseNotes(data?.appVersion);
  const away = useAwayReport(data?.accounts);

  const theme = data?.config.theme;
  useEffect(() => {
    if (data) document.documentElement.dataset.theme = theme || 'dark';
  }, [theme, Boolean(data)]);

  const setBounds = useCallback((b: ViewportBounds | null) => {
    void window.kyaraDesktop?.setViewportBounds(b);
  }, []);

  const setToolsBounds = useCallback((drawer: CockpitDrawerBounds | null) => {
    void window.kyaraDesktop?.setCockpitDrawer(drawer);
  }, []);

  const patchSettings = useCallback((id: string, patch: Record<string, unknown>) => {
    void window.kyaraDesktop.patchAccountSettings(id, patch);
  }, []);

  const loadCatalog = useCallback(() => window.kyaraDesktop.getCatalog(), []);

  const [cardImages, setCardImages] = useState<ReadonlyMap<number, string>>(new Map());
  const hasSynced = Boolean(data?.accounts.some((a) => a.dashboard?.authenticated));
  useEffect(() => {
    if (!hasSynced) return;
    void loadCatalog()
      .then((c) => setCardImages(new Map(c.items.flatMap((card) => (card.image ? [[Number(card.id), card.image] as const] : [])))))
      .catch(() => {});
  }, [hasSynced, loadCatalog]);

  const closeSettings = useCallback(() => setSettingsSection(null), []);

  const runAction = useCallback(async (id: string, action: AccountAction): Promise<string> => {
    try {
      return describeResult(action, (await window.kyaraDesktop.sendAccountCommand(id, ACTION_COMMANDS[action])) as CommandResponse | null);
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, []);

  const sendCardCommand = useCallback<SendCardCommand>(async (id, command) => {
    try {
      const res = (await window.kyaraDesktop.sendAccountCommand(id, command)) as CommandResponse | null;
      return res?.ok ? null : res?.error || "L'action n'a pas abouti.";
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, []);

  const selected =
    data?.accounts.find((a) => a.account.id === data.config.selectedAccountId) || data?.accounts[0];

  const rareGallery = useMemo<InspectableCard[]>(() => {
    const accountsList = data?.accounts || [];
    const seen = new Set<number>();
    const list: Array<InspectableCard & { pulledAt: number }> = [];
    for (const snap of accountsList) {
      const pulls = snap.bestPulls.length ? snap.bestPulls : snap.dashboard?.bestPulls || [];
      for (const p of pulls) {
        const card = p.rarity === 'M' || p.rarity === 'L' ? toInspectable(p, null) : null;
        if (!card || seen.has(card.characterId)) continue;
        seen.add(card.characterId);
        list.push({ ...card, pulledAt: Number(p.pulledAt || 0) });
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

  /** Leaves the embedded site, if open, and shows a tab. */
  const goToTab = useCallback((tab: MainTab) => {
    if (selected && selected.account.mode !== 'silent') {
      void window.kyaraDesktop.updateAccount(selected.account.id, { mode: 'silent' });
    }
    setSettingsSection(null);
    setActiveTab(tab);
    setPage(PAGE_OF_TAB[tab]);
  }, [selected]);

  /** Same in the new interface, which has its own screens. */
  const goToPage = useCallback((next: NextPage) => {
    goToTab(MAIN_TABS.find(([tab]) => PAGE_OF_TAB[tab] === next)?.[0] ?? 'accounts');
    setPage(next);
  }, [goToTab]);

  const openAccountPage = useCallback((id: string, section?: SettingsSection) => {
    goToPage('account');
    void window.kyaraDesktop.selectAccount(id);
    if (section) setPilotSection(section);
  }, [goToPage]);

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
      } else if (!data.miniMode && isNew && PAGES[Number(key) - 1]) {
        e.preventDefault();
        goToPage(PAGES[Number(key) - 1][0]);
      } else if (!data.miniMode && !isNew && MAIN_TABS[Number(key) - 1]) {
        e.preventDefault();
        goToTab(MAIN_TABS[Number(key) - 1][0]);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [data, goToTab, goToPage, isNew]);

  const openAccountLogin = useCallback((id: string) => {
    setSettingsSection(null);
    void window.kyaraDesktop.selectAccount(id);
    void window.kyaraDesktop.updateAccount(id, { mode: 'hybrid' });
  }, []);

  const openAdvent = useCallback((id: string) => {
    openAccountLogin(id);
    void window.kyaraDesktop.navigateAccount(id, 'https://kyara.games/avent');
  }, [openAccountLogin]);

  const commandItems = useMemo(() => {
    if (!data) return [];
    const active = data.accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
    return buildCommandItems({
      accounts: data.accounts,
      rareGallery,
      activeCount: active,
      soundEnabled,
      onNavigateTab: goToTab,
      onToggleMiniMode: isAndroid() ? undefined : () => void window.kyaraDesktop.setMiniMode(!data.miniMode),
      onToggleAllActive: () => {
        if (active > 0) void window.kyaraDesktop.pauseAllAccounts();
        else void window.kyaraDesktop.resumeAllAccounts();
      },
      onRunAutoTrades: () => void window.kyaraDesktop.runAutoTrades(),
      onOpenPreferences: () => (isNew ? goToPage('settings') : setShowPrefsModal(true)),
      onOpenDiscord: () => setShowDiscordModal(true),
      onOpenLot: () => setShowLotModal(true),
      onAddAccount: () => setShowAddModal(true),
      onCheckUpdates: () => {
        setDismissedVersion(null);
        setUpdateModalOpen(true);
        void window.kyaraDesktop.checkUpdates();
      },
      onToggleSound: toggleSound,
      onConnectAccount: openAccountLogin,
      onOpenAccountSettings: (id) => {
        if (isNew) return openAccountPage(id, 'boosters');
        goToTab('accounts');
        void window.kyaraDesktop.selectAccount(id);
        setSettingsSection('boosters');
      },
      onRefreshAccount: (id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' }),
      onInspectCard: (card) => setInspectedCard(card),
      onOpenAdvent: selected ? () => openAdvent(selected.account.id) : undefined
    });
  }, [data, rareGallery, soundEnabled, selected, toggleSound, openAccountLogin, openAdvent, goToTab, goToPage, openAccountPage, isNew]);

  if (!data) {
    return <p className="loading">Chargement de KyaraPal…</p>;
  }

  const updater = data.updater;
  const activeCount = data.accounts.filter((a) => a.settings?.masterEnabled && a.account.mode !== 'manual').length;
  const isFirstTimeOnboarding =
    data.accounts.length === 0 ||
    data.accounts.every((a) => a.needsLogin && !extractAccountMetrics(a).synced);
  const isNewsOpen = news.notes.length > 0 && !isFirstTimeOnboarding && !updateModalOpen && updater.status !== 'installing';
  const anyModalOpen =
    isNewsOpen ||
    showAddModal ||
    Boolean(renamingAcc) ||
    Boolean(deletingAcc) ||
    showPrefsModal ||
    showDiscordModal ||
    showTelegramModal ||
    showMobileTransferModal ||
    showGuideModal ||
    showLotModal ||
    menuOpen ||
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
    setSettingsSection(null);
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

  const isSiteOpen = Boolean(selected && selected.account.mode !== 'silent');
  const toggleAll = () => void (activeCount > 0 ? window.kyaraDesktop.pauseAllAccounts() : window.kyaraDesktop.resumeAllAccounts());
  const openUpdates = () => {
    setDismissedVersion(null);
    setUpdateModalOpen(true);
  };
  const decide: NextApp['decide'] = (row, decision) => sendCardCommand(row.accountId, {
    type: 'km:cmd:decide-approval', kind: row.kind, characterId: row.characterId, amount: row.amount, decision
  });
  const nextApp: NextApp | null = isNew && selected && !isFirstTimeOnboarding ? {
    data,
    selected,
    section: pilotSection,
    away: away.report,
    isSoundOn: soundEnabled,
    goTo: goToPage,
    openAccount: openAccountPage,
    setSection: setPilotSection,
    select: (id) => void window.kyaraDesktop.selectAccount(id),
    connect: openAccountLogin,
    addAccount: () => setShowAddModal(true),
    rename: setRenamingAcc,
    remove: setDeletingAcc,
    patch: patchSettings,
    refresh: (id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' }),
    run: runAction,
    decide,
    toggleAll,
    closeAway: away.close,
    inspect: setInspectedCard,
    openAdvent,
    openLot: () => setShowLotModal(true),
    openSearch: () => setShowCommandPalette(true),
    openTelegram: () => setShowTelegramModal(true),
    openDiscord: () => setShowDiscordModal(true),
    openGuide: () => setShowGuideModal(true),
    openTransfer: () => setShowMobileTransferModal(true),
    openNews: news.open,
    openMini: () => void window.kyaraDesktop.setMiniMode(true),
    openUpdates,
    checkUpdates: () => {
      openUpdates();
      void window.kyaraDesktop.checkUpdates();
    },
    toggleSound,
    updateConfig: (patch) => void window.kyaraDesktop.updateConfig(patch),
    loadCatalog,
    runAutoTrades: () => void window.kyaraDesktop.runAutoTrades(),
    setUi: chooseUi,
    homeStyle,
    setHomeStyle: (style) => { saveHomeStyle(style); setHomeStyleState(style); }
  } : null;

  const menuItems: MenuItem[] = [
    { label: 'Interface', hint: isNew ? 'Nouvelle' : 'Classique', run: () => chooseUi(isNew ? 'classic' : 'new') },
    {
      label: 'Thème',
      hint: theme === 'light' ? 'Clair' : 'Sombre',
      run: () => void window.kyaraDesktop.updateConfig({ theme: theme === 'light' ? 'dark' : 'light' })
    },
    ...(isFirstTimeOnboarding || isAndroid() ? [] : [
      { label: 'Fenêtre compacte', hint: 'Ctrl M', run: () => void window.kyaraDesktop.setMiniMode(true) }
    ]),
    { label: 'Son des tirages rares', hint: soundEnabled ? 'Oui' : 'Non', run: toggleSound },
    { label: 'Aide', run: () => setShowGuideModal(true) },
    { label: 'Nouveautés', run: news.open },
    { label: 'Préférences', run: () => setShowPrefsModal(true) }
  ];

  return (
    <CardImages value={cardImages}>
    <div className="shell">
      {nextApp && <Sidebar app={nextApp} page={page} todoCount={listTodo(data.accounts).count} />}
      {!isFirstTimeOnboarding && !nextApp && (
        <Rail
          activeTab={activeTab}
          pendingApprovals={listApprovals(data.accounts).pending.length}
          menuItems={menuItems}
          onTabChange={goToTab}
          onMenuOpenChange={setMenuOpen}
        />
      )}
      <div className="shell__page">
      {(isFirstTimeOnboarding || (!isSiteOpen && !nextApp)) && <Topbar
        title={MAIN_TABS.find(([id]) => id === activeTab)![1]}
        accountsCount={data.accounts.length}
        activeCount={activeCount}
        isOnboarding={isFirstTimeOnboarding}
        updater={updater}
        onToggleAll={toggleAll}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
        onMenuOpenChange={setMenuOpen}
        onClickUpdater={openUpdates}
        menuItems={menuItems}
      />}
      {isUiOffered && !isFirstTimeOnboarding && !isSiteOpen && (
        <div className="notice offer">
          <span className="grow"><b>Une nouvelle interface est prête.</b> Mêmes comptes, mêmes réglages, et tu reviens à celle-ci quand tu veux.</span>
          <button type="button" className="btn" onClick={() => chooseUi('classic')}>Garder celle-ci</button>
          <button type="button" className="btn btn--primary" onClick={() => chooseUi('new')}>Essayer</button>
        </div>
      )}

      <main id="main-panel" className="shell__main">
        {selected && isSiteOpen ? (
          <HybridViewport
            accounts={data.accounts}
            snapshot={selected}
            modalOpen={anyModalOpen}
            onChangeMode={(id, mode) => void window.kyaraDesktop.updateAccount(id, { mode })}
            onPatchSettings={patchSettings}
            onReload={(id) => void window.kyaraDesktop.reloadAccount(id)}
            onRefresh={(id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' })}
            onSwitchAccount={(id) => {
              void window.kyaraDesktop.updateAccount(selected.account.id, { mode: 'silent' });
              openAccountLogin(id);
            }}
            onBounds={setBounds}
            onToolsBounds={setToolsBounds}
          />
        ) : isFirstTimeOnboarding || !selected ? (
          <OnboardingHero onConnectFirstAccount={() => void handleConnectFirstAccount()} />
        ) : nextApp ? (
          <NextScreens app={nextApp} page={page} />
        ) : activeTab === 'accounts' && settingsSection ? (
          <AccountSettings
            accounts={data.accounts}
            snap={selected}
            section={settingsSection}
            modalOpen={anyModalOpen}
            onSection={setSettingsSection}
            onSelect={(id) => void window.kyaraDesktop.selectAccount(id)}
            onPatch={(patch) => patchSettings(selected.account.id, patch)}
            onRun={(action) => runAction(selected.account.id, action)}
            onOpenGoals={() => goToTab('goals')}
            onClose={closeSettings}
          />
        ) : activeTab === 'accounts' ? (
          <AccountsView
            accounts={data.accounts}
            selected={selected}
            onSelect={(id) => void window.kyaraDesktop.selectAccount(id)}
            onConnect={openAccountLogin}
            onAdd={() => setShowAddModal(true)}
            onRename={setRenamingAcc}
            onDelete={setDeletingAcc}
            onPatchSettings={patchSettings}
            onRefresh={(id) => void window.kyaraDesktop.sendAccountCommand(id, { type: 'km:cmd:refresh' })}
            onRun={runAction}
            onOpenSettings={setSettingsSection}
            onInspectCard={setInspectedCard}
            onOpenGoals={(id) => {
              void window.kyaraDesktop.selectAccount(id);
              goToTab('goals');
            }}
            away={away.report}
            onCloseAway={away.close}
            onOpenJournal={() => {
              setActivityView('journal');
              setActiveTab('activity');
            }}
            onOpenActivity={() => {
              setActivityView('cards');
              setActiveTab('activity');
            }}
          />
        ) : activeTab === 'collections' ? (
          <CollectionsPanel
            accounts={data.accounts}
            selectedAccountId={selected.account.id}
            autoTradeConfig={data.config.autoTrade}
            autoTradeStatus={data.autoTradeStatus}
            onLoadCatalog={() => window.kyaraDesktop.getCatalog()}
            onUpdateAutoTrade={(patch) =>
              void window.kyaraDesktop.updateConfig({ autoTrade: { ...(data.config.autoTrade || {}), ...patch } })
            }
            onRunAutoTrades={() => void window.kyaraDesktop.runAutoTrades()}
            onInspectCard={setInspectedCard}
          />
        ) : activeTab === 'deals' ? (
          <DealsPanel accounts={data.accounts} snap={selected} onSelect={(id) => void window.kyaraDesktop.selectAccount(id)} onPatch={patchSettings} onInspectCard={setInspectedCard} onOpenLot={() => setShowLotModal(true)} />
        ) : activeTab === 'agenda' ? (
          <AgendaPanel accounts={data.accounts} onInspectCard={setInspectedCard} onOpenAdvent={openAdvent} />
        ) : activeTab === 'approvals' ? (
          <ApprovalsPanel
            accounts={data.accounts}
            snap={selected}
            onSelect={(id) => void window.kyaraDesktop.selectAccount(id)}
            telegram={data.telegram}
            onOpenTelegram={() => setShowTelegramModal(true)}
            onPatch={patchSettings}
            onDecide={decide}
            onInspectCard={setInspectedCard}
          />
        ) : activeTab === 'goals' ? (
          <GoalsPanel
            accounts={data.accounts}
            snap={selected}
            onSelect={(id) => void window.kyaraDesktop.selectAccount(id)}
            onPatch={(patch) => patchSettings(selected.account.id, patch)}
            onRefresh={() => void window.kyaraDesktop.sendAccountCommand(selected.account.id, { type: 'km:cmd:refresh' })}
            onRun={(action) => runAction(selected.account.id, action)}
            onLoadCatalog={() => window.kyaraDesktop.getCatalog()}
            onInspectCard={setInspectedCard}
          />
        ) : (
          <ActivityPanel
            accounts={data.accounts}
            sharedHub={data.sharedHub}
            view={activityView}
            onChangeView={setActivityView}
            onInspectCard={setInspectedCard}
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
          telegram={data.telegram}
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
          onOpenTelegram={() => {
            setShowPrefsModal(false);
            setShowTelegramModal(true);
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
      {showLotModal && selected && (
        <LotModal accounts={data.accounts} accountId={selected.account.id} onLoadCatalog={loadCatalog} onClose={() => setShowLotModal(false)} />
      )}
      {isNewsOpen && (
        <ReleaseNotesModal
          notes={news.notes}
          pictures={rareGallery.flatMap((c) => c.image || cardImages.get(c.characterId) || []).slice(0, 3)}
          canTryNewUi={!isNew}
          onTryNewUi={() => { chooseUi('new'); goToPage('home'); news.close(); }}
          onClose={news.close}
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
      {showTelegramModal && (
        <TelegramModal
          status={data.telegram}
          onConnect={(token) => window.kyaraDesktop.connectTelegram(token)}
          onDisconnect={() => void window.kyaraDesktop.disconnectTelegram()}
          onClose={() => setShowTelegramModal(false)}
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
      {inspectedCard && (
        <CardSheet
          card={inspectedCard}
          accounts={data.accounts}
          gallery={rareGallery}
          onSelectCard={setInspectedCard}
          onCommand={sendCardCommand}
          onClose={() => setInspectedCard(null)}
        />
      )}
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
    </CardImages>
  );
};
