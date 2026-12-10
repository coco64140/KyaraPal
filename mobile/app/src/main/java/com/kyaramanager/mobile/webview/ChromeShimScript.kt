package com.kyaramanager.mobile.webview

import org.json.JSONObject

object ChromeShimScript {
    const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
    const val EXT_BASE_URL = "$ASSET_ORIGIN/assets/extension/"

    fun buildShimBootstrap(accountId: String, role: String, appVersion: String): String {
        val accJson = JSONObject.quote(accountId)
        val roleJson = JSONObject.quote(role)
        val verJson = JSONObject.quote(appVersion)
        val baseUrlJson = JSONObject.quote(EXT_BASE_URL)
        return """
(() => {
  if (globalThis.__kmAndroidShimReady && globalThis.__kmAndroidAccountId === $accJson && globalThis.__kmAndroidRole === $roleJson) {
    return;
  }
  globalThis.__kmAndroidShimReady = true;
  globalThis.__kmAndroidAccountId = $accJson;
  globalThis.__kmAndroidRole = $roleJson;
  if (typeof globalThis.__kmMobileLiveVisible !== 'boolean') {
    globalThis.__kmMobileLiveVisible = false;
  }

  const storageListeners = new Set();
  const messageListeners = new Set();
  const pendingNative = new Map();
  let reqSeq = 0;
  let lastErrorValue = undefined;

  function syncSiteAuthToNative() {
    if ($roleJson !== 'kyara' || typeof window.__kmNative?.syncSiteAuth !== 'function') return;
    try {
      const token = localStorage.getItem('kyara_token') || '';
      const deviceId = localStorage.getItem('kyara_device') || '';
      let pass = '';
      let passExpiresAt = 0;
      const rawPass = localStorage.getItem('kyara_pass');
      if (rawPass) {
        try {
          const parsedPass = JSON.parse(rawPass);
          if (parsedPass && typeof parsedPass.pass === 'string') {
            pass = parsedPass.pass;
            passExpiresAt = Number(parsedPass.expiresAt) || 0;
          }
        } catch {}
      }
      if (token || deviceId || pass) {
        window.__kmNative.syncSiteAuth(JSON.stringify({
          token,
          deviceId,
          pass,
          passExpiresAt,
          userAgent: navigator.userAgent || ''
        }));
      }
    } catch {}
  }

  globalThis.__kmNativeCallback = function(reqId, resultJson, errorMsg) {
    const entry = pendingNative.get(reqId);
    if (!entry) return;
    pendingNative.delete(reqId);
    if (errorMsg) {
      entry.reject(new Error(String(errorMsg)));
    } else {
      let parsed = undefined;
      if (resultJson !== null && resultJson !== undefined && resultJson !== '') {
        try { parsed = JSON.parse(String(resultJson)); } catch { parsed = resultJson; }
      }
      entry.resolve(parsed);
    }
  };

  globalThis.__kmOnStorageChanged = function(area, changesJson) {
    let changes = {};
    try { changes = JSON.parse(String(changesJson || '{}')); } catch {}
    for (const fn of Array.from(storageListeners)) {
      try { fn(changes, area || 'local'); } catch {}
    }
  };

  globalThis.__kmDeliverMessage = function(reqId, msgJson) {
    syncSiteAuthToNative();
    let message = {};
    try { message = JSON.parse(String(msgJson || '{}')); } catch {}
    let replied = false;
    const reply = (res) => {
      if (replied) return;
      replied = true;
      try {
        window.__kmNative.runtimeReply(String(reqId), res === undefined ? '' : JSON.stringify(res), '');
      } catch {}
    };
    const dispatch = (attempt) => {
      if (replied) return;
      if (messageListeners.size === 0) {
        if (attempt < 35) {
          setTimeout(() => dispatch(attempt + 1), 100);
        } else {
          reply(undefined);
        }
        return;
      }
      let wantsAsync = false;
      const sender = { id: 'kyara-manager-mobile' };
      for (const fn of Array.from(messageListeners)) {
        try {
          const ret = fn(message, sender, reply);
          if (ret === true) wantsAsync = true;
        } catch (err) {
          if (!replied) {
            replied = true;
            try { window.__kmNative.runtimeReply(String(reqId), '', String(err?.message || 'listener_error')); } catch {}
          }
        }
      }
      if (!wantsAsync && !replied) {
        setTimeout(() => { if (!replied) reply(undefined); }, 25);
      }
    };
    dispatch(0);
  };

  function callNative(fn) {
    const reqId = 'nat-' + (++reqSeq) + '-' + Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingNative.delete(reqId)) {
          reject(new Error('Native bridge timeout'));
        }
      }, 240000);
      pendingNative.set(reqId, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      try {
        fn(reqId);
      } catch (e) {
        clearTimeout(timer);
        pendingNative.delete(reqId);
        reject(e);
      }
    });
  }

  function makeArea(area) {
    return {
      get(keys, cb) {
        const keyArg = (keys === undefined || keys === null) ? 'null' : JSON.stringify(keys);
        const p = callNative((id) => window.__kmNative.storageGet(id, area, keyArg)).then((v) => v || {});
        if (typeof cb === 'function') {
          p.then((res) => cb(res)).catch(() => cb({}));
          return undefined;
        }
        return p;
      },
      set(items, cb) {
        const itemsArg = JSON.stringify(items || {});
        const p = callNative((id) => window.__kmNative.storageSet(id, area, itemsArg)).then(() => undefined);
        if (typeof cb === 'function') {
          p.then(() => cb()).catch(() => cb());
          return undefined;
        }
        return p;
      },
      remove(keys, cb) {
        const keysArg = JSON.stringify(keys === undefined ? [] : keys);
        const p = callNative((id) => window.__kmNative.storageRemove(id, area, keysArg)).then(() => undefined);
        if (typeof cb === 'function') {
          p.then(() => cb()).catch(() => cb());
          return undefined;
        }
        return p;
      }
    };
  }

  const manifest = {
    name: 'KyaraPal',
    version: $verJson,
    side_panel: { default_path: 'sidepanel/index.html' }
  };

  const shim = {
    runtime: {
      id: 'kyara-manager-mobile',
      get lastError() { return lastErrorValue; },
      getManifest: () => manifest,
      getURL: (rel = '') => $baseUrlJson + String(rel || '').replace(/^\/+/, ''),
      sendMessage(message, cb) {
        const p = callNative((id) => window.__kmNative.runtimeSendMessage(id, JSON.stringify(message || {})))
          .then((res) => { lastErrorValue = undefined; return res; })
          .catch((err) => { lastErrorValue = { message: String(err?.message || 'sendMessage_failed') }; throw err; });
        if (typeof cb === 'function') {
          p.then((res) => cb(res)).catch(() => cb(undefined));
          return undefined;
        }
        return p;
      },
      onMessage: {
        addListener(fn) { messageListeners.add(fn); },
        removeListener(fn) { messageListeners.delete(fn); },
        hasListener(fn) { return messageListeners.has(fn); }
      }
    },
    storage: {
      local: makeArea('local'),
      session: makeArea('session'),
      onChanged: {
        addListener(fn) { storageListeners.add(fn); },
        removeListener(fn) { storageListeners.delete(fn); },
        hasListener(fn) { return storageListeners.has(fn); }
      }
    },
    tabs: {
      create(opts) {
        try { window.__kmNative.tabsCreate(String(opts?.url || '')); } catch {}
        return Promise.resolve({ ok: true });
      }
    },
    notifications: {
      create(_id, opts) {
        const msg = { type: 'km:notify', title: opts?.title || 'KyaraPal', message: opts?.message || '' };
        return callNative((id) => window.__kmNative.runtimeSendMessage(id, JSON.stringify(msg)));
      }
    }
  };

  globalThis.chrome = Object.assign(globalThis.chrome || {}, shim);
  globalThis.__kmDesktopHub = {
    getSharedCache(apiPath) {
      return callNative((id) => window.__kmNative.sharedCacheGet(id, String(apiPath || ''))).catch(() => ({ hit: false }));
    },
    putSharedCache(apiPath, data) {
      try {
        if (data !== undefined && data !== null) {
          window.__kmNative.sharedCachePut(String(apiPath || ''), JSON.stringify(data));
        }
      } catch {}
      return Promise.resolve();
    }
  };
  globalThis.__kmSharedRateLimit = {
    getCooldownUntil() {
      try { return Number(window.__kmNative.getGlobalCooldownUntil() || 0); } catch { return 0; }
    },
    reportCooldown(untilMs) {
      try { window.__kmNative.reportGlobalCooldown(Math.round(Number(untilMs) || 0)); } catch {}
    }
  };
  syncSiteAuthToNative();
})();
        """.trimIndent()
    }

    fun buildCockpitHeadHtmlPatch(accountId: String, appVersion: String): String {
        val bootstrap = buildShimBootstrap(accountId, "cockpit", appVersion)
        return """
<script>$bootstrap</script>
<style>
.km-desktop-promo, .desktop-promo-card, .desktop-promo-mini { display: none !important; }
html, body { max-width: 100vw !important; overflow-x: hidden !important; background: #0B0A0F !important; }
</style>
        """.trimIndent()
    }

    fun buildDeliverMessageJs(reqId: String, messageJson: String): String =
        "(function(){if(typeof window.__kmDeliverMessage==='function'){window.__kmDeliverMessage(${JSONObject.quote(reqId)},${JSONObject.quote(messageJson)});return 'ok';}return 'missing';})();"

    fun buildCssInjectionScript(styleId: String, cssText: String): String {
        val idJson = JSONObject.quote(styleId)
        val cssJson = JSONObject.quote(cssText)
        return """
(() => {
  const id = $idJson;
  if (document.getElementById(id)) return;
  const st = document.createElement('style');
  st.id = id;
  st.textContent = $cssJson;
  (document.head || document.documentElement).appendChild(st);
})();
        """.trimIndent()
    }
}
