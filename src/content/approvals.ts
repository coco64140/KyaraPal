import { approvalState, isApprovalLive, isSameSlot, type Approval } from '../lib/approvals';
import { appendJournal } from './journal';
import { state } from './state';
import { notifyDesktop } from './utils';

const KEY = 'kmApprovals';
const SPENT_KEY = 'kmBuySpent';
/** An unchanged request is written again only this often, to show that it still stands. */
const RENEW_MS = 10 * 60_000;
let lastNoticeAt = 0;

type Slot = Pick<Approval, 'kind' | 'characterId'>;

export async function readApprovals(): Promise<Approval[]> {
  const stored = (await chrome.storage.local.get(KEY)) as { kmApprovals?: Approval[] };
  return Array.isArray(stored.kmApprovals) ? stored.kmApprovals : [];
}

/** `change` returns null to leave the list as it is. */
async function updateApprovals(change: (list: Approval[]) => Approval[] | null): Promise<void> {
  await navigator.locks.request('kyara-manager-approvals', async () => {
    const next = change(await readApprovals());
    if (next) await chrome.storage.local.set({ [KEY]: next.filter((a) => isApprovalLive(a)) });
  });
}

/** True when the pilot may act now. Otherwise the request waits for the player's answer. */
export async function mayProceed(request: Omit<Approval, 'at' | 'status'>): Promise<boolean> {
  const verdict = approvalState(await readApprovals(), request, state.currentSettings);
  if (verdict !== 'ask') return verdict === 'go';
  let isNew = false;
  await updateApprovals((list) => {
    const now = Date.now();
    const prev = list.find((a) => isSameSlot(a, request) && a.status === 'pending' && isApprovalLive(a, now));
    const isRecent = prev && now - prev.at < RENEW_MS;
    // Several listings of one card: keep offering the cheapest.
    if (isRecent && prev.kind === 'buy' && prev.amount <= request.amount) return null;
    if (isRecent && prev.kind === request.kind && prev.amount === request.amount && prev.qty === request.qty) return null;
    isNew = !prev;
    return [{ ...request, at: now, status: 'pending' }, ...list.filter((a) => !isSameSlot(a, request))];
  });
  // One notice for a whole batch of requests.
  if (isNew && Date.now() - lastNoticeAt > RENEW_MS) {
    lastNoticeAt = Date.now();
    await appendJournal('info', `Accord demandé pour ${request.name} : le pilote attend ta réponse dans À valider`);
    notifyDesktop('Le pilote attend ton accord', `${request.name} et les autres demandes sont dans À valider.`, 'km-approval');
  }
  return false;
}

/** Forgets a request or an answer, if there is one. */
export function forgetApproval(slot: Slot): Promise<void> {
  return updateApprovals((list) => (list.some((a) => isSameSlot(a, slot)) ? list.filter((a) => !isSameSlot(a, slot)) : null));
}

/** Returns the pending request, or throws if it is no longer the one the player saw. */
export async function findPending(slot: Slot, amount: number): Promise<Approval> {
  const found = (await readApprovals()).find((a) => isSameSlot(a, slot) && a.status === 'pending' && isApprovalLive(a));
  if (!found || found.kind !== slot.kind || found.amount !== amount) throw new Error('Cette demande vient de changer. Vérifie-la avant de répondre.');
  return found;
}

export function answerApproval(request: Approval, status: 'accepted' | 'refused'): Promise<void> {
  return updateApprovals((list) => [{ ...request, at: Date.now(), status }, ...list.filter((a) => !isSameSlot(a, request))]);
}

/** Chakra the pilot spent on purchases since midnight. */
export async function readSpentToday(): Promise<number> {
  const { kmBuySpent } = (await chrome.storage.local.get(SPENT_KEY)) as { kmBuySpent?: { day?: string; amount?: number } };
  return kmBuySpent?.day === new Date().toDateString() ? Number(kmBuySpent.amount) || 0 : 0;
}

export async function addSpentToday(amount: number): Promise<void> {
  await navigator.locks.request('kyara-manager-approvals', async () => {
    await chrome.storage.local.set({ [SPENT_KEY]: { day: new Date().toDateString(), amount: (await readSpentToday()) + amount } });
  });
}
