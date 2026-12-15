import { spentSince, totalSpent } from '../../../src/lib/analytics/spending';
import type { AccountSnapshot, KyaraAccount, PilotIssue, StoredData } from './types';

/** Storage keys an account snapshot is built from, on the desktop and on Android. */
export const SNAPSHOT_KEYS = [
  'settings',
  'kmDashboard',
  'kmBestPulls',
  'kmJournal',
  'kmCumulativeStats',
  'kmDeals',
  'kmApprovals',
  'kmBuySpent',
  'kmBuyHistory',
  'kmRepriceHints',
  'kmAdventCache',
  'kmPinnedCards',
  'kmWishlist',
  'kmOwnedIds',
  'kmOwnedCounts'
] as const;

export interface ViewMeta {
  url: string;
  loading: boolean;
  gamesTabOpen: boolean;
  lastError: string | null;
}

/** What the shell shows of an account, read from its stored data and the state of its page. */
export function buildAccountSnapshot(
  account: KyaraAccount,
  raw: StoredData,
  meta: ViewMeta,
  live: { busy: boolean; pilotIssue: PilotIssue | null },
  now = Date.now()
): AccountSnapshot {
  const dashboard = raw.kmDashboard || null;
  const isGuest = Boolean(dashboard?.isGuest);
  const needsLogin = Boolean(!dashboard || dashboard.authenticated !== true || isGuest || /\/(login|connexion|auth)\b/i.test(meta.url));
  return {
    account,
    settings: raw.settings || {},
    dashboard,
    bestPulls: Array.isArray(raw.kmBestPulls) ? raw.kmBestPulls : [],
    journal: Array.isArray(raw.kmJournal) ? raw.kmJournal : [],
    cumulativeStats: raw.kmCumulativeStats || null,
    deals: Array.isArray(raw.kmDeals) ? raw.kmDeals : [],
    approvals: Array.isArray(raw.kmApprovals) ? raw.kmApprovals : [],
    buySpent: raw.kmBuySpent || null,
    spent: {
      total: totalSpent(raw.kmCumulativeStats, raw.kmBuyHistory),
      last24h: spentSince(raw.kmBuyHistory, now - 86_400_000)
    },
    restUntil: Object.fromEntries(
      Object.entries(raw.kmRepriceHints || {}).flatMap(([id, hint]) => (Number(hint?.evictedUntil) > now ? [[id, Number(hint!.evictedUntil)]] : []))
    ),
    advent: raw.kmAdventCache || null,
    pinnedCards: Array.isArray(raw.kmPinnedCards) ? raw.kmPinnedCards : [],
    wishlist: Array.isArray(raw.kmWishlist) ? raw.kmWishlist : [],
    ownedIds: Array.isArray(raw.kmOwnedIds) ? raw.kmOwnedIds.map(Number).filter(Number.isFinite) : [],
    ownedCounts: raw.kmOwnedCounts && typeof raw.kmOwnedCounts === 'object' ? raw.kmOwnedCounts : {},
    url: meta.url,
    loading: meta.loading,
    busy: live.busy,
    gamesTabOpen: meta.gamesTabOpen,
    needsLogin,
    isGuest,
    lastError: meta.lastError,
    pilotIssue: account.mode === 'manual' ? null : live.pilotIssue
  };
}
