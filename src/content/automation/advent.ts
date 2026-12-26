import { kyaraApi } from '../api';
import { errorStatus } from '../errors';
import { state } from '../state';
import { appendJournal } from '../journal';
import { notifyDesktop } from '../utils';
import type { AdventCache } from '../../types/kyara';

interface AdventDoor {
  day?: number;
  state?: string;
}

interface AdventInfo {
  id?: string;
  endsAt?: unknown;
  nextAt?: unknown;
  blocked?: boolean;
  doors?: unknown;
}

function parseIsoMs(raw: unknown): number {
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** Tells the player that a door is ready. Never opens one: that stays the player's own move. */
export async function remindAdventDoor(): Promise<void> {
  if (state.currentSettings.autoClaimAdventEnabled === false) {
    return;
  }

  const now = Date.now();
  const { kmAdventCache } = (await chrome.storage.local.get('kmAdventCache')) as { kmAdventCache?: AdventCache };
  const cache: AdventCache = kmAdventCache && typeof kmAdventCache === 'object' ? { ...kmAdventCache } : {};

  if (cache.endsAt && now > cache.endsAt) {
    return;
  }
  if (cache.nextAt && now < cache.nextAt) {
    return;
  }
  if (cache.lastErrorAt && now - cache.lastErrorAt < 6 * 3600 * 1000) {
    return;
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
    return;
  }

  const advent = data?.advent;
  if (!advent || typeof advent !== 'object') {
    await chrome.storage.local.set({ kmAdventCache: { ...cache, endsAt: now + 6 * 3600 * 1000 } });
    return;
  }

  const endsAt = parseIsoMs(advent.endsAt);
  const nextAt = parseIsoMs(advent.nextAt);
  const adventId = String(advent.id || 'avent');
  if ((endsAt > 0 && now > endsAt) || advent.blocked) {
    await chrome.storage.local.set({
      kmAdventCache: { ...cache, adventId, ...(endsAt > 0 ? { endsAt } : {}), ...(nextAt > 0 ? { nextAt } : {}) }
    });
    return;
  }

  const doors = (Array.isArray(advent.doors) ? advent.doors : []) as Array<AdventDoor | null>;
  const day = Math.max(0, ...doors.map((d) => (d?.state === 'open' && Number(d.day)) || 0));
  const doorKey = `${adventId}:${day}`;
  if (day > 0 && cache.notifiedChoiceKey !== doorKey) {
    await appendJournal('info', `Calendrier de l’Avent (Jour ${day}) : ta case t’attend sur kyara.games/avent.`);
    notifyDesktop('Calendrier de l’Avent', `Case #${day} : ouvre-la sur kyara.games/avent !`, 'km-guard');
  }

  const nextCache: AdventCache = {
    adventId,
    ...(nextAt > 0 && day === 0 ? { nextAt } : {}),
    ...(endsAt > 0 ? { endsAt } : {}),
    ...(day > 0 ? { notifiedChoiceKey: doorKey } : {})
  };
  await chrome.storage.local.set({ kmAdventCache: nextCache });
}
