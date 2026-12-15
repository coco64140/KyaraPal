package com.kyaramanager.mobile.webview

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.kyaramanager.mobile.BuildConfig
import com.kyaramanager.mobile.KyaraRuntime
import com.kyaramanager.mobile.core.AccountMode
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lets the desktop screens (assets/shell, built from desktop/src/renderer) run on the phone:
 * desktop/src/renderer/android-host.ts turns these calls into the API the shell expects from Electron.
 */
class ShellBridge(
    private val runtime: KyaraRuntime,
    private val onOpenSite: (accountId: String, url: String) -> Unit,
    private val onOpenNative: (screen: String) -> Unit,
    private val onOpenExternal: (url: String) -> Unit,
    private val evaluate: (js: String) -> Unit
) {
    private val main = Handler(Looper.getMainLooper())
    private val store get() = runtime.store

    @JavascriptInterface
    fun state(keysJson: String): String {
        val keys = runCatching { JSONArray(keysJson) }.getOrDefault(JSONArray())
        val prefs = store.getPrefs()
        val accounts = JSONArray()
        for (acc in store.getAccounts()) {
            val meta = runtime.webViewPool.getMeta(acc.id)
            accounts.put(
                JSONObject()
                    .put("account", accountJson(acc.id))
                    .put("raw", store.storageGet(acc.id, "local", keys))
                    .put("meta", JSONObject().put("url", meta.url).put("loading", meta.loading).put("gamesTabOpen", false).put("lastError", meta.lastError ?: JSONObject.NULL))
                    .put("busy", runtime.bridge.isGamesRunActive(acc.id))
            )
        }
        return JSONObject()
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("selectedAccountId", prefs.selectedAccountId)
            .put("theme", if (prefs.lightTheme) "light" else "dark")
            .put("accounts", accounts)
            .toString()
    }

    /** The most recent card list any account fetched. */
    @JavascriptInterface
    fun catalog(): String {
        var best: JSONObject? = null
        for (acc in store.getAccounts()) {
            val cached = store.storageGet(acc.id, "local", "kmCatalogCache").optJSONObject("kmCatalogCache") ?: continue
            val list = cached.optJSONArray("list") ?: continue
            if (list.length() > 0 && cached.optLong("at") > (best?.optLong("at") ?: -1L)) best = cached
        }
        return JSONObject().put("updatedAt", best?.optLong("at") ?: 0L).put("items", best?.optJSONArray("list") ?: JSONArray()).toString()
    }

    @JavascriptInterface
    fun command(reqId: String, accountId: String, commandJson: String) {
        val message = runCatching { JSONObject(commandJson) }.getOrNull()
        if (message == null || store.getAccount(accountId) == null) return reply(reqId, null, "Commande invalide.")
        runtime.bridge.sendToAccountRole(accountId, "kyara", message, 90_000L).whenComplete { res, err ->
            reply(reqId, res, err?.let { it.cause?.message ?: it.message ?: "Échec." })
        }
    }

    @JavascriptInterface
    fun select(id: String) = main.post { runtime.selectAccount(id) }.let {}

    @JavascriptInterface
    fun create(name: String): String {
        val created = store.createAccount(name)
        main.post { runtime.webViewPool.setVisibleAccount(created.id, liveInteractive = false); runtime.refreshState() }
        return accountJson(created.id).toString()
    }

    @JavascriptInterface
    fun update(id: String, patchJson: String): String {
        val patch = runCatching { JSONObject(patchJson) }.getOrDefault(JSONObject())
        val name = patch.optString("name").trim()
        if (name.isNotEmpty()) store.updateAccount(id, name = name)
        if (patch.has("mode")) main.post { runtime.updateAccountMode(id, AccountMode.fromWire(patch.optString("mode"))) }
        main.post { runtime.refreshState() }
        return if (store.getAccount(id) == null) "null" else accountJson(id).toString()
    }

    @JavascriptInterface
    fun remove(id: String) = main.post { runtime.deleteAccount(id) }.let {}

    @JavascriptInterface
    fun patch(id: String, patchJson: String) {
        val patch = runCatching { JSONObject(patchJson) }.getOrNull() ?: return
        main.post { runtime.patchAccountSettings(id, patch) }
    }

    @JavascriptInterface
    fun pauseAll() = main.post { runtime.pauseAllPilots() }.let {}

    @JavascriptInterface
    fun resumeAll() = main.post {
        store.getAccounts().filter { it.mode != AccountMode.MANUAL }.forEach { runtime.setAccountMasterEnabled(it.id, true) }
    }.let {}

    @JavascriptInterface
    fun openSite(id: String, url: String) = main.post { onOpenSite(id, url) }.let {}

    @JavascriptInterface
    fun reload(id: String) = main.post { runtime.webViewPool.reload(id) }.let {}

    @JavascriptInterface
    fun openExternal(url: String) {
        if (url.startsWith("https://") || url.startsWith("http://")) main.post { onOpenExternal(url) }
    }

    @JavascriptInterface
    fun openNative(screen: String) = main.post { onOpenNative(screen) }.let {}

    @JavascriptInterface
    fun setTheme(theme: String) = main.post { runtime.updatePrefs { it.copy(lightTheme = theme == "light") } }.let {}

    private fun accountJson(id: String): JSONObject {
        val acc = store.getAccount(id) ?: return JSONObject()
        return JSONObject().put("id", acc.id).put("name", acc.name).put("mode", acc.mode.wire).put("createdAt", acc.createdAt)
    }

    private fun reply(reqId: String, result: String?, error: String?) {
        val js = "window.__kpReply&&window.__kpReply(${JSONObject.quote(reqId)},${JSONObject.quote(result ?: "null")},${JSONObject.quote(error ?: "")})"
        main.post { evaluate(js) }
    }

    companion object {
        private const val BASE_URL = "${ChromeShimScript.ASSET_ORIGIN}/assets/shell/"

        /** Built once per activity and kept across tabs, so coming back to it is instant. */
        @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
        fun createWebView(context: Context, makeBridge: (WebView) -> ShellBridge): WebView {
            val wv = WebView(context)
            wv.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            CockpitWebViewHelper.configureCommonSettings(wv)
            wv.settings.setSupportMultipleWindows(false)
            wv.setBackgroundColor(0xFF0B0A0F.toInt())
            wv.addJavascriptInterface(makeBridge(wv), "KyaraPalHost")
            wv.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                    Log.i("KyaraShell", "${msg.messageLevel()}: ${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                    return true
                }
            }
            wv.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    val url = request.url.toString()
                    if (!url.startsWith(BASE_URL)) return null
                    val rel = url.substringBefore("?").substringBefore("#").removePrefix(BASE_URL).trimStart('/').ifEmpty { "index.html" }
                    if (rel.contains("..")) return null
                    return runCatching {
                        WebResourceResponse(CockpitWebViewHelper.guessMimeType(rel), "UTF-8", 200, "OK", mapOf("Cache-Control" to "no-store"), context.applicationContext.assets.open("shell/$rel"))
                    }.getOrNull()
                }

                // Links never replace the shell: kyara.games opens in the site screen, the rest in the browser.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    !request.url.toString().startsWith(BASE_URL)
            }
            wv.loadUrl("${BASE_URL}index.html")
            return wv
        }
    }
}
