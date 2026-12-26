import { kyaraApi } from '../api';
import { errorStatus, errorText } from '../errors';
import { state } from '../state';
import { appendJournal } from '../journal';
import { notifyDesktop } from '../utils';
import type { AdventCache } from '../../types/kyara';

/** Cadeau d'une case du calendrier, tel que l'API le renvoie. */
interface AdventGift {
  chakra?: number;
  bonusPacks?: number;
  grant?: { count?: number; pack?: string; name?: string };
  tickets?: number;
  regen?: { pct?: number; hours?: number };
  stock?: { plus?: number; hours?: number };
  replays?: number;
  noDup?: number;
  title?: unknown;
  badge?: { label?: string; kanji?: string };
  frame?: { label?: string };
  cardBack?: unknown;
}

interface AdventDoor {
  day?: number;
  state?: string;
  choice?: unknown[];
  gift?: AdventGift;
}

interface AdventInfo {
  id?: string;
  endsAt?: unknown;
  nextAt?: unknown;
  blocked?: boolean;
  doors?: unknown;
}

export function formatAdventGift(gift: AdventGift | null | undefined): string {
  if (!gift || typeof gift !== 'object') return 'Bonus du Calendrier de l’Avent';
  const parts: string[] = [];
  if (Number(gift.chakra) > 0) parts.push(`+${Number(gift.chakra)} ◆`);
  if (Number(gift.bonusPacks) > 0) parts.push(`Boosters bonus ×${Number(gift.bonusPacks)}`);
  if (gift.grant && typeof gift.grant === 'object') {
    const count = Math.max(1, Number(gift.grant.count) || 1);
    const label = gift.grant.pack === 'golden'
      ? 'Booster doré'
      : String(gift.grant.name || gift.grant.pack || 'Booster spécial');
    parts.push(`${count}× ${label}`);
  }
  if (Number(gift.tickets) > 0) parts.push(`${Number(gift.tickets)} tickets arcade`);
  if (gift.regen && typeof gift.regen === 'object') {
    parts.push(`Régén. +${gift.regen.pct ?? 0}% (${gift.regen.hours ?? 0}h)`);
  }
  if (gift.stock && typeof gift.stock === 'object') {
    parts.push(`Stock +${gift.stock.plus ?? 0} (${gift.stock.hours ?? 0}h)`);
  }
  if (Number(gift.replays) > 0) parts.push(`Relance gratuite ×${Number(gift.replays)}`);
  if (Number(gift.noDup) > 0) parts.push(`Anti-doublon ×${Number(gift.noDup)}`);
  if (typeof gift.title === 'string' && gift.title.trim()) parts.push(`Titre « ${gift.title.trim()} »`);
  if (gift.badge && typeof gift.badge === 'object') parts.push(`Badge ${gift.badge.label || gift.badge.kanji || ''}`.trim());
  if (gift.frame && typeof gift.frame === 'object') parts.push(`Cadre ${gift.frame.label || ''}`.trim());
  if (typeof gift.cardBack === 'string' && gift.cardBack.trim()) parts.push(`Dos de carte ${gift.cardBack.trim()}`);
  return parts.length > 0 ? parts.join(', ') : 'Cadeau de l’Avent';
}

function parseIsoMs(raw: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Opens the ready doors when the player asked for it, and announces the ones left to them.
 * A door with a bonus to choose always stays the player's. Resolves to true when a door was opened.
 */
export async function handleAdventDoors(): Promise<boolean> {
  const { autoOpenAdventEnabled: canOpen, autoClaimAdventEnabled, dryRun } = state.currentSettings;
  const canRemind = autoClaimAdventEnabled !== false;
  if (!canOpen && !canRemind) return false;

  const now = Date.now();
  const { kmAdventCache } = (await chrome.storage.local.get('kmAdventCache')) as { kmAdventCache?: AdventCache };
  const cache: AdventCache = kmAdventCache && typeof kmAdventCache === 'object' ? { ...kmAdventCache } : {};

  if (cache.endsAt && now > cache.endsAt) {
    return false;
  }
  if (cache.nextAt && now < cache.nextAt) {
    return false;
  }
  if (cache.lastErrorAt && now - cache.lastErrorAt < 6 * 3600 * 1000) {
    return false;
  }

  let data: { advent?: AdventInfo } | null;
  try {
    data = await kyaraApi<{ advent?: AdventInfo } | null>('/me/advent');
  } catch (err) {
    if (errorStatus(err) === 404 || errorStatus(err) === 410) {
      await chrome.storage.local.set({ kmAdventCache: { ...cache, endsAt: now + 24 * 3600 * 1000 } });
    } else {
      await chrome.storage.local.set({ kmAdventCache: { ...cache, lastErrorAt: now } });
    }
    return false;
  }

  const advent = data?.advent;
  if (!advent || typeof advent !== 'object') {
    await chrome.storage.local.set({ kmAdventCache: { ...cache, endsAt: now + 6 * 3600 * 1000 } });
    return false;
  }

  const endsAt = parseIsoMs(advent.endsAt);
  let nextAt = parseIsoMs(advent.nextAt);
  const adventId = String(advent.id || 'avent');
  if ((endsAt > 0 && now > endsAt) || advent.blocked) {
    await chrome.storage.local.set({
      kmAdventCache: { ...cache, adventId, ...(endsAt > 0 ? { endsAt } : {}), ...(nextAt > 0 ? { nextAt } : {}) }
    });
    return false;
  }

  const doors = (Array.isArray(advent.doors) ? advent.doors : []) as Array<AdventDoor | null>;
  let hasOpened = false;
  let hasFailed = false;
  let waitingDay = 0;
  for (const door of doors) {
    const day = Number(door?.day);
    if (door?.state !== 'open' || !(day > 0)) continue;
    if (!canOpen || (Array.isArray(door.choice) && door.choice.length > 0)) {
      waitingDay = Math.max(waitingDay, day);
      continue;
    }
    if (dryRun) {
      await appendJournal('claim', `[SIMULATION] Ouvrirait la case #${day} du Calendrier de l’Avent`);
      continue;
    }
    try {
      const res = await kyaraApi<{ gift?: AdventGift; steps?: unknown[]; advent?: AdventInfo } | null>('/me/advent/claim', {
        method: 'POST',
        priority: 'high',
        body: { day }
      });
      hasOpened = true;
      const milestones = Array.isArray(res?.steps) && res.steps.length > 0 ? ' · Palier(s) assiduité débloqué(s) !' : '';
      await appendJournal('claim', `Calendrier de l’Avent (Jour ${day}) : ${formatAdventGift(res?.gift ?? door.gift)}${milestones}`);
      nextAt = parseIsoMs(res?.advent?.nextAt) || nextAt;
    } catch (err) {
      hasFailed = true;
      await appendJournal('warn', `Calendrier de l’Avent (Jour ${day}) : ${errorText(err) || 'échec'}`);
    }
  }

  const doorKey = `${adventId}:${waitingDay}`;
  if (canRemind && waitingDay > 0 && cache.notifiedChoiceKey !== doorKey) {
    await appendJournal('info', `Calendrier de l’Avent (Jour ${waitingDay}) : ta case t’attend sur kyara.games/avent.`);
    notifyDesktop('Calendrier de l’Avent', `Case #${waitingDay} : ouvre-la sur kyara.games/avent !`, 'km-guard');
  }

  const nextCache: AdventCache = {
    adventId,
    ...(nextAt > 0 && waitingDay === 0 && !hasFailed ? { nextAt } : {}),
    ...(endsAt > 0 ? { endsAt } : {}),
    // A door that failed to open is tried again after the pause above, not on every pass.
    ...(hasFailed ? { lastErrorAt: now } : {}),
    ...(waitingDay > 0 ? { notifiedChoiceKey: doorKey } : {})
  };
  await chrome.storage.local.set({ kmAdventCache: nextCache });
  return hasOpened;
}
