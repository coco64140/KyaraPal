import type { UpdateState } from '../types/updates';

// Tags, not /releases/latest: the latest release is always the Windows app.
const EXTENSION_TAG = 'extension-v';
const GITHUB_TAGS_API = `https://api.github.com/repos/coco64140/KyaraPal/git/matching-refs/tags/${EXTENSION_TAG}`;
const GITHUB_RELEASE_PAGE = 'https://github.com/coco64140/KyaraPal/releases/tag/';
const REMOTE_POLL_INTERVAL_MS = 15 * 60 * 1000;
const CWS_AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const CWS_PENDING_AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const STAGED_UPDATE_WAIT_MS = 8000;
const RELOAD_MODAL_DELAY_MS = 2000;

let applying: Promise<void> | null = null;
let checking: Promise<void> | null = null;
let remotePolling: Promise<void> | null = null;
let crxReadyVersion: string | null = null;
const stagedWaiters = new Set<() => void>();

function notifyStagedWaiters(): void {
  for (const resolve of stagedWaiters) {
    resolve();
  }
  stagedWaiters.clear();
}

function waitForStagedUpdate(timeoutMs = STAGED_UPDATE_WAIT_MS): Promise<boolean> {
  if (crxReadyVersion) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onReady = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stagedWaiters.delete(onReady);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stagedWaiters.delete(onReady);
      resolve(Boolean(crxReadyVersion));
    }, timeoutMs);
    stagedWaiters.add(onReady);
  });
}

export function isCwsManaged(): boolean {
  return Boolean(chrome.runtime?.getManifest?.()?.update_url);
}

export function getCwsStoreUrl(): string | undefined {
  return chrome.runtime?.id ? `https://chromewebstore.google.com/detail/${chrome.runtime.id}` : undefined;
}

async function readUpdate(): Promise<{ kmUpdate?: UpdateState }> {
  return await chrome.storage.local.get('kmUpdate') as { kmUpdate?: UpdateState };
}

async function storeUpdate(patch: Partial<UpdateState>): Promise<void> {
  const { kmUpdate } = await readUpdate();
  const cwsManaged = isCwsManaged();
  const next: UpdateState = {
    status: 'idle',
    cwsInstall: cwsManaged,
    cwsUrl: getCwsStoreUrl(),
    ...kmUpdate,
    currentVersion: chrome.runtime.getManifest().version,
    ...patch
  };
  if (cwsManaged && patch.cwsInstall === undefined) {
    next.cwsInstall = true;
  }
  if (!next.cwsUrl && patch.cwsUrl === undefined) {
    next.cwsUrl = getCwsStoreUrl();
  }
  await chrome.storage.local.set({ kmUpdate: next });
}

export function isNewerVersion(remote: string, current: string): boolean {
  const parse = (v: string) =>
    v.replace(/^v/i, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const a = parse(remote);
  const b = parse(current);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

async function checkLatestExtensionRelease(): Promise<{ version: string; releaseUrl: string } | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const res = await fetch(GITHUB_TAGS_API, {
        headers: { Accept: 'application/vnd.github+json' },
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) return null;
      const refs = (await res.json()) as { ref?: unknown }[];
      const versions = refs
        .map((r) => String(r?.ref ?? '').replace(`refs/tags/${EXTENSION_TAG}`, ''))
        .filter((v) => /^\d+\.\d+\.\d+$/.test(v));
      if (versions.length === 0) return null;
      const version = versions.reduce((best, v) => (isNewerVersion(v, best) ? v : best));
      return { version, releaseUrl: `${GITHUB_RELEASE_PAGE}${EXTENSION_TAG}${version}` };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function storeGithubRelease(
  remote: { version: string; releaseUrl: string },
  remoteCheckedAt?: number,
  lastCheckStatus?: UpdateState['lastCheckStatus']
): Promise<void> {
  const cwsManaged = isCwsManaged();
  await storeUpdate({
    status: 'available',
    availableVersion: remote.version,
    source: 'github',
    cwsPending: cwsManaged,
    cwsReady: false,
    cwsInstall: cwsManaged,
    cwsUrl: getCwsStoreUrl(),
    releaseUrl: remote.releaseUrl,
    notes: undefined,
    ...(remoteCheckedAt !== undefined ? { remoteCheckedAt } : {}),
    ...(lastCheckStatus !== undefined ? { lastCheckStatus } : {}),
    error: undefined
  });
}

export function applyPendingUpdate(): Promise<void> {
  if (applying) return applying;
  applying = (async () => {
    const { kmUpdate } = await readUpdate();
    if (!kmUpdate?.availableVersion || !['available', 'waiting', 'installing'].includes(kmUpdate.status)) return;
    if (kmUpdate.source === 'github' && !crxReadyVersion && kmUpdate.cwsReady !== true) {
      // GitHub release detected before CWS CRX rollout: check Chrome Web Store CRX readiness first.
      const res = await chrome.runtime.requestUpdateCheck().catch(() => null);
      const latest = await readUpdate();
      const stagedNow = Boolean(crxReadyVersion) || latest.kmUpdate?.cwsReady === true;

      if (!stagedNow && res?.status === 'update_available') {
        const targetVersion = res.version || kmUpdate.availableVersion;
        await storeUpdate({
          status: 'waiting',
          availableVersion: targetVersion,
          source: 'cws',
          cwsPending: false,
          cwsReady: false,
          lastCheckStatus: 'update_available',
          dismissedVersion: undefined,
          error: undefined
        });
        await waitForStagedUpdate(STAGED_UPDATE_WAIT_MS);
        const afterWait = await readUpdate();
        const readyVersion =
          crxReadyVersion ||
          (afterWait.kmUpdate?.availableVersion ?? targetVersion);
        await storeUpdate({
          status: 'waiting',
          availableVersion: readyVersion,
          source: 'cws',
          cwsPending: false,
          cwsReady: true,
          lastCheckStatus: 'update_available',
          dismissedVersion: undefined,
          error: undefined
        });
      } else if (stagedNow || latest.kmUpdate?.source === 'cws') {
        const readyVersion =
          crxReadyVersion ||
          (res?.status === 'update_available' ? res.version : undefined) ||
          latest.kmUpdate?.availableVersion ||
          kmUpdate.availableVersion;
        await storeUpdate({
          status: 'available',
          availableVersion: readyVersion,
          source: 'cws',
          cwsPending: false,
          cwsReady: true,
          lastCheckStatus: 'update_available',
          dismissedVersion: undefined,
          error: undefined
        });
      } else {
        const checkStatus: UpdateState['lastCheckStatus'] =
          res?.status === 'throttled' || res?.status === 'no_update' ? res.status : 'error';
        await storeUpdate({
          cwsPending: isCwsManaged(),
          cwsReady: false,
          status: 'available',
          source: 'github',
          lastCheckStatus: checkStatus,
          checkedAt: Date.now()
        });
        return;
      }
    } else if (kmUpdate.source === 'cws' && kmUpdate.status === 'waiting' && !crxReadyVersion && kmUpdate.cwsReady === false) {
      await waitForStagedUpdate(STAGED_UPDATE_WAIT_MS);
      await storeUpdate({ cwsReady: true, cwsPending: false });
    }

    const tabs = await chrome.tabs.query({ url: ['https://kyara.games/*', 'https://*.kyara.games/*'] });
    const results = await Promise.all(tabs.filter((tab) => tab.id !== undefined).map(async (tab) => {
      try { return await chrome.tabs.sendMessage(tab.id!, { type: 'km:prepare-update' }); }
      catch { return null; } // A closed or uninjected tab has no extension operation to finish.
    }));
    if (results.some((result) => result?.busy)) {
      await storeUpdate({ status: 'waiting' });
      return;
    }
    await storeUpdate({ status: 'installing', cwsPending: false, cwsReady: true });
    // Keep the "KyaraPal se met à jour" modal visible before reloading extension contexts.
    await new Promise((resolve) => setTimeout(resolve, RELOAD_MODAL_DELAY_MS));
    chrome.runtime.reload();
  })().finally(() => { applying = null; });
  return applying;
}

export async function updateAvailable(version: string): Promise<void> {
  crxReadyVersion = version;
  notifyStagedWaiters();
  const { kmUpdate } = await readUpdate();
  const alreadyApplying = Boolean(
    applying &&
    kmUpdate?.availableVersion === version &&
    kmUpdate?.cwsReady === true &&
    (kmUpdate.status === 'waiting' || kmUpdate.status === 'installing')
  );
  if (!alreadyApplying) {
    await storeUpdate({
      status: 'available',
      availableVersion: version,
      source: 'cws',
      cwsPending: false,
      cwsReady: true,
      lastCheckStatus: 'update_available',
      dismissedVersion: undefined,
      error: undefined
    });
  }
  await applyPendingUpdate();
}

export async function dismissUpdateNotification(): Promise<void> {
  const { kmUpdate } = await readUpdate();
  if (!kmUpdate) return;
  if (kmUpdate.status === 'updated' || kmUpdate.status === 'error') {
    await storeUpdate({ status: 'idle', error: undefined });
    return;
  }
  if (kmUpdate.availableVersion) {
    await storeUpdate({ dismissedVersion: kmUpdate.availableVersion });
  }
}

export async function pollForUpdateSilently(force = false): Promise<void> {
  if (remotePolling) return remotePolling;
  remotePolling = (async () => {
    const { kmUpdate } = await readUpdate();
    if (kmUpdate?.availableVersion && ['waiting', 'installing'].includes(kmUpdate.status)) {
      if (kmUpdate.source !== 'github') await applyPendingUpdate();
      return;
    }
    const now = Date.now();
    const isPendingCws = Boolean(kmUpdate?.source === 'github' || kmUpdate?.cwsPending);
    const cwsInterval = isPendingCws ? CWS_PENDING_AUTO_CHECK_INTERVAL_MS : CWS_AUTO_CHECK_INTERVAL_MS;
    const throttledRecently =
      kmUpdate?.lastCheckStatus === 'throttled' &&
      now - (kmUpdate?.checkedAt || 0) < CWS_AUTO_CHECK_INTERVAL_MS;
    const shouldCheckCws =
      (force || now - (kmUpdate?.checkedAt || 0) >= cwsInterval) &&
      !(throttledRecently && !force);
    const shouldCheckGithub = force || now - (kmUpdate?.remoteCheckedAt || 0) >= REMOTE_POLL_INTERVAL_MS;

    if (!shouldCheckCws && !shouldCheckGithub) {
      return;
    }
    const currentVersion = chrome.runtime.getManifest().version;

    try {
      if (shouldCheckCws) {
        const cws = await chrome.runtime.requestUpdateCheck().catch(() => null);
        const checkStatus: UpdateState['lastCheckStatus'] =
          cws?.status === 'update_available' || cws?.status === 'no_update' || cws?.status === 'throttled'
            ? cws.status
            : 'error';
        await storeUpdate({ checkedAt: Date.now(), lastCheckStatus: checkStatus });
        if (cws?.status === 'update_available') {
          const targetVersion = cws.version || kmUpdate?.availableVersion || currentVersion;
          if (!crxReadyVersion) {
            await storeUpdate({
              status: 'waiting',
              availableVersion: targetVersion,
              source: 'cws',
              cwsPending: false,
              cwsReady: false,
              lastCheckStatus: 'update_available',
              dismissedVersion: undefined,
              error: undefined
            });
            await waitForStagedUpdate(STAGED_UPDATE_WAIT_MS);
            await storeUpdate({ cwsReady: true });
          }
          await applyPendingUpdate();
          return;
        }
      }

      if (shouldCheckGithub) {
        await storeUpdate({ remoteCheckedAt: Date.now() });
        const remote = await checkLatestExtensionRelease();
        if (remote && isNewerVersion(remote.version, currentVersion)) {
          await storeGithubRelease(remote);
        }
      }
    } catch {}
  })().finally(() => { remotePolling = null; });
  return remotePolling;
}

export function checkForUpdate(options: { includeRemote?: boolean; bypassThrottle?: boolean } = {}): Promise<void> {
  if (checking) return checking;
  checking = (async () => {
    const { kmUpdate } = await readUpdate();
    if (kmUpdate?.availableVersion && ['available', 'waiting', 'installing'].includes(kmUpdate.status) && kmUpdate.source !== 'github') {
      await applyPendingUpdate();
      return;
    }
    const isGithubPending = Boolean(kmUpdate?.availableVersion && kmUpdate.source === 'github');
    if (!options.bypassThrottle && !isGithubPending && Date.now() - (kmUpdate?.checkedAt || 0) < 60000) {
      await storeUpdate({ status: 'throttled', lastCheckStatus: 'throttled' });
      return;
    }
    await storeUpdate({ status: 'checking', checkedAt: Date.now(), error: undefined });
    try {
      const result = await chrome.runtime.requestUpdateCheck();
      if (result.status === 'update_available') {
        const targetVersion = result.version || kmUpdate?.availableVersion || chrome.runtime.getManifest().version;
        if (!crxReadyVersion) {
          await storeUpdate({
            status: 'waiting',
            availableVersion: targetVersion,
            source: 'cws',
            cwsPending: false,
            cwsReady: false,
            lastCheckStatus: 'update_available',
            dismissedVersion: undefined,
            error: undefined
          });
          await waitForStagedUpdate(STAGED_UPDATE_WAIT_MS);
          await storeUpdate({ cwsReady: true });
        }
        await applyPendingUpdate();
        return;
      }
      if (options.includeRemote && (result.status === 'no_update' || result.status === 'throttled')) {
        const remote = await checkLatestExtensionRelease();
        const currentVersion = chrome.runtime.getManifest().version;
        if (remote && isNewerVersion(remote.version, currentVersion)) {
          await storeGithubRelease(remote, Date.now(), result.status);
          return;
        }
      }
      const latest = await readUpdate();
      const currentVersion = chrome.runtime.getManifest().version;
      if (
        latest.kmUpdate?.availableVersion &&
        latest.kmUpdate.source === 'github' &&
        isNewerVersion(latest.kmUpdate.availableVersion, currentVersion)
      ) {
        await storeUpdate({
          status: 'available',
          cwsPending: isCwsManaged() || Boolean(latest.kmUpdate.cwsPending),
          cwsReady: false,
          lastCheckStatus: result.status
        });
      } else {
        await storeUpdate({ status: result.status, lastCheckStatus: result.status });
      }
    } catch (err) {
      await storeUpdate({ status: 'error', lastCheckStatus: 'error', error: (err instanceof Error ? (err instanceof Error ? err.message : String(err)) : String(err)) });
    }
  })().finally(() => { checking = null; });
  return checking;
}
