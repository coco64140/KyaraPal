import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  AccountMode,
  CatalogPayload,
  CockpitDrawerBounds,
  DesktopConfigPatch,
  DesktopStatePayload,
  DiscordConfig,
  MobileTransferQrPayload,
  UpdaterStatus,
  ViewportBounds
} from '../shared/types';

export const kyaraDesktopApi = {
  getState: (): Promise<DesktopStatePayload> => ipcRenderer.invoke('km:desktop:get-state'),
  getCatalog: (): Promise<CatalogPayload> => ipcRenderer.invoke('km:desktop:get-catalog'),
  runAutoTrades: () => ipcRenderer.invoke('km:desktop:run-auto-trades'),
  sendChakra: (fromId: string, toId: string, amount: number): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('km:desktop:send-chakra', { fromId, toId, amount }),
  createAccount: (name: string, mode?: AccountMode) => ipcRenderer.invoke('km:desktop:create-account', { name, mode }),
  updateAccount: (id: string, patch: { name?: string; mode?: AccountMode }) =>
    ipcRenderer.invoke('km:desktop:update-account', { id, patch }),
  deleteAccount: (id: string) => ipcRenderer.invoke('km:desktop:delete-account', { id }),
  selectAccount: (id: string) => ipcRenderer.invoke('km:desktop:select-account', { id }),
  updateConfig: (patch: DesktopConfigPatch) => ipcRenderer.invoke('km:desktop:update-config', { patch }),
  patchAccountSettings: (accountId: string, patch: Record<string, unknown>) =>
    ipcRenderer.invoke('km:desktop:patch-settings', { accountId, patch }),
  sendAccountCommand: (accountId: string, command: Record<string, unknown>) =>
    ipcRenderer.invoke('km:desktop:account-command', { accountId, command }),
  navigateAccount: (accountId: string, url: string) =>
    ipcRenderer.invoke('km:desktop:navigate-account', { accountId, url }),
  reloadAccount: (accountId: string) =>
    ipcRenderer.invoke('km:desktop:reload-account', { accountId }),
  pauseAllAccounts: () => ipcRenderer.invoke('km:desktop:pause-all'),
  resumeAllAccounts: () => ipcRenderer.invoke('km:desktop:resume-all'),
  setViewportBounds: (bounds: ViewportBounds | null) =>
    ipcRenderer.invoke('km:desktop:set-viewport-bounds', bounds),
  setCockpitDrawer: (drawer: CockpitDrawerBounds | null) =>
    ipcRenderer.invoke('km:desktop:set-cockpit-drawer', drawer),
  checkUpdates: (): Promise<UpdaterStatus> => ipcRenderer.invoke('km:desktop:check-updates'),
  installUpdateNow: (opts?: { force?: boolean }): Promise<boolean> =>
    ipcRenderer.invoke('km:desktop:install-update', opts),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('km:desktop:open-external', url),
  testDiscordWebhook: (config?: Partial<DiscordConfig>): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('km:desktop:test-discord', config),
  connectTelegram: (token: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('km:desktop:telegram-connect', { token }),
  disconnectTelegram: (): Promise<void> => ipcRenderer.invoke('km:desktop:telegram-disconnect'),
  setMiniMode: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke('km:desktop:set-mini-mode', { enabled }),
  importExtensionConfig: (accountId: string, rawJson: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('km:desktop:import-extension-config', { accountId, rawJson }),
  getPriceHistory: (characterId: number, days?: number) =>
    ipcRenderer.invoke('km:desktop:price-history', { characterId, days }),
  setPriceAlert: (alert: { characterId: number; name: string; below?: number | null; above?: number | null }) =>
    ipcRenderer.invoke('km:desktop:set-price-alert', alert),
  exportBackup: (password: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('km:desktop:backup-export', { password }),
  importBackup: (password: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('km:desktop:backup-import', { password }),
  buildMobileTransferQr: (opts?: { includeDiscord?: boolean }): Promise<MobileTransferQrPayload> =>
    ipcRenderer.invoke('km:desktop:build-mobile-transfer-qr', opts),
  onStateChanged: (cb: (payload: DesktopStatePayload) => void) => {
    const fn = (_ev: IpcRendererEvent, payload: DesktopStatePayload) => cb(payload);
    ipcRenderer.on('km:desktop:state', fn);
    return () => ipcRenderer.removeListener('km:desktop:state', fn);
  },
  onUpdaterChanged: (cb: (status: UpdaterStatus) => void) => {
    const fn = (_ev: IpcRendererEvent, status: UpdaterStatus) => cb(status);
    ipcRenderer.on('km:desktop:updater', fn);
    return () => ipcRenderer.removeListener('km:desktop:updater', fn);
  }
};

contextBridge.exposeInMainWorld('kyaraDesktop', kyaraDesktopApi);
