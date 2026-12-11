/**
 * Headless engine: the automation cycle of the content script, without any page or DOM.
 * Either the host sets `__kmNative` (QuickJS on Android, see native-host.ts) or it provides these globals itself:
 *   chrome.storage.local/session (get/set/remove, onChanged), chrome.runtime (id, sendMessage, onMessage),
 *   fetch (relative "/api/..." URLs resolved against https://kyara.games), localStorage (kyara_token, kyara_pass),
 *   setTimeout/clearTimeout, crypto.randomUUID, performance.now, console.
 * navigator.locks is polyfilled here when the host has none.
 */
import './install';

import { runAutomationCycle } from '../content/automation/cycle';
import { refreshDashboardSnapshot } from '../content/snapshot';
import { loadSettings } from '../content/state';

export async function runCycle(manual = false): Promise<unknown> {
  return runAutomationCycle({ manual });
}

export async function refresh(): Promise<unknown> {
  await loadSettings();
  return refreshDashboardSnapshot({ forcePrices: false, scanMarketDeals: false });
}
