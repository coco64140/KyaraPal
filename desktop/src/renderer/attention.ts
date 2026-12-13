import type { AccountSnapshot } from '../shared/types';
import { buildGoalReport } from './goals-report';
import { extractAccountMetrics } from './dashboard-metrics';
import { sinceLabel } from './away-report';

export interface AttentionItem {
  accountId: string;
  title: string;
  detail: string;
  action: 'connect' | 'retry' | 'journal' | 'resume' | 'goal';
}

/** What only the player can unblock, one line per account at most, logins first, then stuck pilots. */
export function attentionItems(accounts: AccountSnapshot[]): AttentionItem[] {
  const logins: AttentionItem[] = [];
  const stuck: AttentionItem[] = [];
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
    } else if (snap.pilotIssue && snap.settings.masterEnabled) {
      const { isDown, message, since } = snap.pilotIssue;
      stuck.push({
        accountId, action: isDown ? 'retry' : 'journal',
        title: isDown ? `${name} : pilote bloqué` : `${name} : une tâche échoue à chaque fois`,
        detail: `Depuis ${sinceLabel(since).replace(/^à /, '')}. ${message}`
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
  return [...logins, ...stuck, ...full, ...goals];
}
