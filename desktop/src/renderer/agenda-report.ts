import { normalizeSettings } from '../../../src/types/settings';
import type { AccountSnapshot } from '../shared/types';
import { extractAccountMetrics } from './dashboard-metrics';
import { chakra, num } from '../shared/format';

export type AgendaKind = 'booster' | 'listing' | 'tickets' | 'advent';

export interface AgendaEvent {
  key: string;
  accountId: string;
  accountName: string;
  kind: AgendaKind;
  at: number;
  title: string;
  detail: string;
  /** Only the player can do it. */
  needsPlayer?: boolean;
  card?: { characterId: number; name: string; rarity: string };
}

export interface AgendaGroup {
  label: string;
  events: AgendaEvent[];
}

const HOUR_MS = 3_600_000;

/**
 * shortcut: Kyara does not send the hour of its daily reset. The pilot already counts its days in UTC,
 * so this does too; use the real hour if the API ever gives it.
 */
export function nextTicketReset(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

function accountEvents(snap: AccountSnapshot, now: number): AgendaEvent[] {
  if (snap.needsLogin) return [];
  const s = normalizeSettings(snap.settings);
  const m = extractAccountMetrics(snap, now);
  const base = { accountId: snap.account.id, accountName: snap.account.name };
  const byPilot = (isOn: boolean) =>
    isOn && s.masterEnabled && !s.dryRun && snap.account.mode !== 'manual' ? 'Le pilote s\'en charge' : 'À ouvrir toi-même';
  const events: AgendaEvent[] = [];

  if (m.nextFreeAt) {
    events.push({
      ...base, key: `${base.accountId}-booster`, kind: 'booster', at: m.nextFreeAt, title: 'Booster gratuit',
      detail: `${num(m.freePacks)} sur ${num(m.freePacksMax)} en réserve. ${byPilot(s.autoBoosterEnabled)}`
    });
  }

  for (const [i, listing] of (snap.dashboard?.activeListings || []).entries()) {
    const at = Date.parse(String(listing?.endsAt));
    if (!(at > now)) continue;
    const name = listing!.name || 'Carte';
    events.push({
      ...base, key: `${base.accountId}-listing-${listing!.id ?? i}`, kind: 'listing', at, title: 'Fin d\'annonce',
      detail: `En vente à ${chakra(Number(listing!.price) || 0)}. Revient dans tes doublons si personne ne l'achète`,
      card: { characterId: Number(listing!.characterId), name, rarity: listing!.rarity || 'C' }
    });
  }

  const arcade = snap.dashboard?.arcade;
  if (arcade && arcade.enabled !== false && !arcade.blocked) {
    const left = Math.max(0, m.ticketsDayCap - m.ticketsToday);
    events.push({
      ...base, key: `${base.accountId}-tickets`, kind: 'tickets', at: nextTicketReset(now), title: 'Remise à zéro des tickets du jour',
      detail: left > 0 ? `Encore ${num(left)} à gagner avant, sur ${num(m.ticketsDayCap)}. Heure estimée` : 'Maximum du jour atteint. Heure estimée'
    });
  }

  const { nextAt, endsAt, notifiedChoiceKey } = snap.advent || {};
  const isOver = Boolean(endsAt && endsAt <= now);
  if (!isOver && nextAt && nextAt > now && (!endsAt || nextAt < endsAt)) {
    events.push({
      ...base, key: `${base.accountId}-advent`, kind: 'advent', at: nextAt, title: 'Nouvelle case de l\'Avent',
      detail: byPilot(s.autoClaimAdventEnabled !== false)
    });
  } else if (!isOver && !nextAt && notifiedChoiceKey) {
    // The pilot drops the next date as long as a door waits for the player's choice.
    events.push({
      ...base, key: `${base.accountId}-advent`, kind: 'advent', at: now, needsPlayer: true,
      title: `Case ${notifiedChoiceKey.split(':').at(-1)} de l'Avent`, detail: 'Un bonus à choisir toi-même'
    });
  }
  return events;
}

export const listAgenda = (accounts: AccountSnapshot[], now = Date.now()): AgendaEvent[] =>
  accounts.flatMap((snap) => accountEvents(snap, now)).sort((a, b) => a.at - b.at || Number(b.needsPlayer ?? 0) - Number(a.needsPlayer ?? 0));

function groupLabel(at: number, now: number): string {
  if (at <= now) return 'Maintenant';
  if (at - now < HOUR_MS) return 'Dans l\'heure';
  const midnight = new Date(now);
  const isBefore = (days: number) => at < new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() + days).getTime();
  if (isBefore(1)) return 'Aujourd\'hui';
  if (isBefore(2)) return 'Demain';
  const label = new Date(at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return label[0].toUpperCase() + label.slice(1);
}

/** Events must be sorted by date. */
export function groupAgenda(events: AgendaEvent[], now = Date.now()): AgendaGroup[] {
  const groups: AgendaGroup[] = [];
  for (const event of events) {
    const label = groupLabel(event.at, now);
    if (groups.at(-1)?.label === label) groups.at(-1)!.events.push(event);
    else groups.push({ label, events: [event] });
  }
  return groups;
}
