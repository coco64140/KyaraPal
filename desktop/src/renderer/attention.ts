import type { AccountSnapshot } from '../shared/types';
import { buildGoalReport } from './goals-report';
import { extractAccountMetrics } from './dashboard-metrics';

export interface AttentionItem {
  accountId: string;
  title: string;
  detail: string;
  action: 'connect' | 'resume' | 'goal';
}

/** What only the player can unblock, one line per account at most, logins first. */
export function attentionItems(accounts: AccountSnapshot[]): AttentionItem[] {
  const logins: AttentionItem[] = [];
  const full: AttentionItem[] = [];
  const goals: AttentionItem[] = [];
  for (const snap of accounts) {
    const { id: accountId, name } = snap.account;
    const m = extractAccountMetrics(snap);
    if (snap.needsLogin) {
      logins.push({
        accountId, action: 'connect',
        title: m.synced ? `${name} : session expirée` : `${name} : connexion à faire`,
        detail: 'Le pilote ne peut pas jouer tant que le compte est déconnecté.'
      });
    } else if (m.synced && !snap.settings.masterEnabled && m.freePacks >= m.freePacksMax) {
      full.push({
        accountId, action: 'resume',
        title: `${name} : réserve de boosters pleine`,
        detail: 'Tu ne gagnes plus de boosters gratuits et le pilote est en pause.'
      });
    } else if (buildGoalReport(snap)?.done) {
      goals.push({
        accountId, action: 'goal',
        title: `${name} : objectif atteint`,
        detail: 'Les autres achats automatiques restent en pause tant que tu n\'as pas choisi la suite.'
      });
    }
  }
  return [...logins, ...full, ...goals];
}
