import React from 'react';
import type { KyaraSettings } from '../../../../src/types/settings';
import type { AccountSnapshot, CatalogPayload, DesktopConfigPatch, DesktopStatePayload } from '../../shared/types';
import type { AccountAction } from '../account-actions';
import type { SettingsSection } from '../AccountSettings';
import type { Decision } from '../ApprovalsPanel';
import type { ApprovalRow } from '../approvals-report';
import type { AwayReport } from '../away-report';
import type { InspectableCard } from '../CardSheet';
import { extractAccountMetrics } from '../dashboard-metrics';
import type { MainTab } from '../Topbar';
import type { HomeStyle, UiChoice } from '../ui-choice';

export type NextPage = 'home' | 'account' | 'collection' | 'market' | 'journal' | 'settings';

/** Where each screen of the classic interface lives here, for the search and the shortcuts. */
export const PAGE_OF_TAB: Record<MainTab, NextPage> = {
  accounts: 'home', collections: 'collection', activity: 'journal', deals: 'market', goals: 'account', approvals: 'home', agenda: 'journal'
};

/** Everything the screens read and do. The app owns it and shares it with the classic interface. */
export interface NextApp {
  data: DesktopStatePayload;
  selected: AccountSnapshot;
  section: SettingsSection;
  away: AwayReport | null;
  isSoundOn: boolean;
  goTo: (page: NextPage) => void;
  openAccount: (id: string, section?: SettingsSection) => void;
  setSection: (section: SettingsSection) => void;
  select: (id: string) => void;
  connect: (id: string) => void;
  addAccount: () => void;
  rename: (acc: { id: string; name: string }) => void;
  remove: (acc: { id: string; name: string }) => void;
  patch: (id: string, patch: Partial<KyaraSettings>) => void;
  refresh: (id: string) => void;
  run: (id: string, action: AccountAction) => Promise<string>;
  decide: (row: ApprovalRow, decision: Decision) => Promise<string | null>;
  toggleAll: () => void;
  closeAway: () => void;
  inspect: (card: InspectableCard) => void;
  openAdvent: (id: string) => void;
  openLot: () => void;
  openSearch: () => void;
  openTelegram: () => void;
  openDiscord: () => void;
  openGuide: () => void;
  openTransfer: () => void;
  openNews: () => void;
  openMini: () => void;
  openUpdates: () => void;
  checkUpdates: () => void;
  toggleSound: () => void;
  updateConfig: (patch: DesktopConfigPatch) => void;
  loadCatalog: () => Promise<CatalogPayload>;
  runAutoTrades: () => void;
  setUi: (ui: UiChoice) => void;
  homeStyle: HomeStyle;
  setHomeStyle: (style: HomeStyle) => void;
}

/** What an account is doing, in a few words. */
export function accountState(snap: AccountSnapshot): { text: string; tone: 'ok' | 'warn' | 'mut' } {
  if (snap.needsLogin) return { text: extractAccountMetrics(snap).synced ? 'Session expirée' : 'Connexion à faire', tone: 'warn' };
  if (!snap.settings.masterEnabled) return { text: 'En pause', tone: 'mut' };
  if (snap.pilotIssue?.isDown) return { text: 'Pilote bloqué', tone: 'warn' };
  if (snap.settings.dryRun) return { text: 'Simulation', tone: 'warn' };
  return { text: 'Le pilote joue', tone: 'ok' };
}

export const AccountAvatar: React.FC<{ snap: AccountSnapshot; isBig?: boolean }> = ({ snap, isBig }) => {
  const { avatar, pseudo } = extractAccountMetrics(snap);
  return (
    <span className={`nx-avatar ${isBig ? 'is-big' : ''}`} data-tone={accountState(snap).tone} aria-hidden="true">
      {avatar ? <img src={avatar} alt="" /> : (pseudo || snap.account.name || 'K').trim().charAt(0).toUpperCase()}
    </span>
  );
};

export const PageHead: React.FC<{ title: string; intro: string; children?: React.ReactNode }> = ({ title, intro, children }) => (
  <div className="nx-head">
    <div className="grow"><h1>{title}</h1><p>{intro}</p></div>
    {children}
  </div>
);

export const AccountSelect: React.FC<{
  accounts: AccountSnapshot[];
  value: string;
  label: string;
  /** Adds a first choice covering every account, with the value "ALL". */
  hasAll?: boolean;
  onChange: (id: string) => void;
}> = ({ accounts, value, label, hasAll, onChange }) => (
  <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {hasAll && <option value="ALL">Tous les comptes</option>}
    {accounts.map((a) => <option key={a.account.id} value={a.account.id}>{a.account.name}</option>)}
  </select>
);
