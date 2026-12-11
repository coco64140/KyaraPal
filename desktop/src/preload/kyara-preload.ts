import { contextBridge, ipcRenderer, webFrame } from 'electron';
import { createChromeShim } from './chrome-shim';

interface PreloadInfo {
  accountId: string;
  role: 'kyara' | 'games' | 'cockpit';
  version: string;
  /** content.js source, provided by main because sandboxed preloads cannot read files. */
  contentScript: string;
}

const info = ipcRenderer.sendSync('km:preload:get-context') as PreloadInfo | null;

if (info && info.accountId) {
  const shim = createChromeShim(ipcRenderer, {
    accountId: info.accountId,
    role: info.role,
    version: info.version
  });

  const proto = typeof location !== 'undefined' ? location.protocol : '';
  const host = typeof location !== 'undefined' ? location.hostname : '';

  // For embedded overlay iframes served on km-ext://bundle/*, expose the shim to MAIN world React.
  if (proto === 'km-ext:') {
    contextBridge.exposeInMainWorld('__kmDesktopChrome', shim);
    void webFrame.executeJavaScript(
      'globalThis.chrome = Object.assign(globalThis.chrome || {}, globalThis.__kmDesktopChrome);'
    );
  } else if (window === window.top && (host === 'kyara.games' || host.endsWith('.kyara.games'))) {
    // Run content.js strictly inside the isolated preload world so kyara.games page JS cannot inspect chrome shim.
    // Isolated-world globals read by the bundled content script; not part of the page's typings.
    const g = globalThis as unknown as {
      chrome?: unknown;
      __kmDesktopHub?: unknown;
      __kyaraManagerRuntime?: { dispose?: () => void };
    };
    g.chrome = shim;
    g.__kmDesktopHub = {
      getSharedCache: (apiPath: string) =>
        ipcRenderer.invoke('km:hub:get-cache', { accountId: info.accountId, path: apiPath }),
      putSharedCache: (apiPath: string, data: unknown) =>
        ipcRenderer.invoke('km:hub:put-cache', { accountId: info.accountId, path: apiPath, data })
    };
    const injectContentScript = () => {
      try {
        if (!info.contentScript) return;
        // oxlint-disable-next-line no-eval -- runs the bundled extension content script in the isolated world
        (0, eval)(info.contentScript);
      } catch (err) {
        console.warn('[Kyara Desktop] Content injection error:', err);
      }
    };

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectContentScript, { once: true });
      } else {
        injectContentScript();
      }
      window.addEventListener('beforeunload', () => {
        try {
          g.__kyaraManagerRuntime?.dispose?.();
        } catch {}
      });
    }
  }
}
