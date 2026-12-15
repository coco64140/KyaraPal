package com.kyaramanager.mobile.webview

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.ProfileStore
import java.io.ByteArrayInputStream

object CockpitWebViewHelper {
    fun buildCockpitWebView(
        context: Context,
        appContext: Context,
        accountId: String,
        appVersion: String,
        nativeBridge: NativeJsBridge,
        configureSettings: (WebView) -> Unit,
        onRegister: (WebView) -> Unit,
        onOpenKyaraUrl: (String) -> Unit,
        onOpenExternalUrl: (String) -> Unit
    ): WebView {
        val wv = WebView(context)
        wv.layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        configureSettings(wv)
        wv.setBackgroundColor(0xFF0B0A0F.toInt())
        wv.addJavascriptInterface(nativeBridge, "__kmNative")
        wv.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                Log.i("KyaraCockpit", "${msg.messageLevel()}: ${msg.message()} (${msg.sourceId()}:${msg.lineNumber()})")
                return true
            }
        }
        wv.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url.toString()
                if (!url.startsWith(ChromeShimScript.EXT_BASE_URL)) return null
                val rel = url.substringBefore("?").substringBefore("#")
                    .removePrefix(ChromeShimScript.EXT_BASE_URL)
                    .trimStart('/')
                if (rel.contains("..")) return null
                val corsHeaders = mapOf(
                    "Access-Control-Allow-Origin" to "*",
                    "Cache-Control" to "no-store"
                )
                return runCatching {
                    if (rel == "sidepanel/index.html") {
                        Log.i("KyaraCockpit", "Serving sidepanel/index.html for account=$accountId")
                        val rawHtml = readAssetText(appContext, "extension/sidepanel/index.html")
                        val patch = ChromeShimScript.buildCockpitHeadHtmlPatch(accountId, appVersion)
                        val patched = rawHtml.replaceFirst("<head>", "<head>\n$patch")
                        WebResourceResponse(
                            "text/html",
                            "UTF-8",
                            200,
                            "OK",
                            corsHeaders,
                            ByteArrayInputStream(patched.toByteArray(Charsets.UTF_8))
                        )
                    } else {
                        if (rel.endsWith(".js", true)) {
                            Log.i("KyaraCockpit", "Serving asset $rel")
                        }
                        val stream = appContext.assets.open("extension/$rel")
                        WebResourceResponse(guessMimeType(rel), "UTF-8", 200, "OK", corsHeaders, stream)
                    }
                }.onFailure { err ->
                    Log.e("KyaraCockpit", "Asset load error rel=$rel: ${err.message}")
                }.getOrNull()
            }

            override fun onPageFinished(view: WebView, url: String?) {
                view.evaluateJavascript("document.getElementById('root')?.innerHTML?.length || 0") { len ->
                    Log.i("KyaraCockpit", "onPageFinished url=$url root.innerHTML.length=$len")
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                Log.e("KyaraCockpit", "onReceivedError ${request.url}: ${error.errorCode} ${error.description}")
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.w("KyaraCockpit", "Cockpit renderer crashed/killed (didCrash=${detail.didCrash()}), cleaning up")
                (view.parent as? ViewGroup)?.removeView(view)
                runCatching { view.destroy() }
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url.toString()
                if (target.startsWith("https://kyara.games/")) {
                    onOpenKyaraUrl(target)
                    return true
                }
                if (target.startsWith(ChromeShimScript.ASSET_ORIGIN)) return false
                if (target.startsWith("http")) {
                    onOpenExternalUrl(target)
                    return true
                }
                return false
            }
        }

        // Register before loadUrl so early React chrome.storage calls receive callbacks cleanly.
        onRegister(wv)
        wv.loadUrl("${ChromeShimScript.EXT_BASE_URL}sidepanel/index.html")
        return wv
    }

    fun readAssetText(ctx: Context, assetPath: String): String = try {
        ctx.assets.open(assetPath).bufferedReader(Charsets.UTF_8).use { it.readText() }
    } catch (_: Exception) {
        ""
    }

    fun guessMimeType(relPath: String): String = when {
        relPath.endsWith(".jpg", true) || relPath.endsWith(".jpeg", true) -> "image/jpeg"
        relPath.endsWith(".js", true) || relPath.endsWith(".mjs", true) -> "application/javascript"
        relPath.endsWith(".css", true) -> "text/css"
        relPath.endsWith(".html", true) -> "text/html"
        relPath.endsWith(".json", true) -> "application/json"
        relPath.endsWith(".png", true) -> "image/png"
        relPath.endsWith(".svg", true) -> "image/svg+xml"
        relPath.endsWith(".woff2", true) -> "font/woff2"
        else -> "application/octet-stream"
    }

    fun isInAppAuthOrGameHost(host: String): Boolean {
        val h = host.lowercase()
        val allowed = listOf(
            "kyara.games",
            "discord.com",
            "discordapp.com",
            "supabase.co",
            "google.com",
            "gstatic.com",
            "cloudflare.com",
            "hcaptcha.com",
            "apple.com",
            "github.com",
            "twitch.tv"
        )
        return allowed.any { h == it || h.endsWith(".$it") }
    }

    fun handlePopupWindow(view: WebView, resultMsg: android.os.Message?): Boolean {
        val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
        val popup = WebView(view.context).apply {
            settings.javaScriptEnabled = true
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
                    view.loadUrl(req.url.toString())
                    v.destroy()
                    return true
                }
            }
        }
        transport.webView = popup
        resultMsg.sendToTarget()
        return true
    }

    fun readKyaraCookie(accountId: String, isPrimary: Boolean, multiProfileSupported: Boolean): String {
        if (!isPrimary && multiProfileSupported) {
            val profileCookie = runCatching {
                ProfileStore.getInstance().getProfile("kyara-profile-$accountId")
                    ?.cookieManager
                    ?.getCookie("https://kyara.games")
            }.getOrNull()
            if (!profileCookie.isNullOrBlank()) return profileCookie
        }
        return runCatching { CookieManager.getInstance().getCookie("https://kyara.games") }.getOrNull().orEmpty()
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configureCommonSettings(wv: WebView) {
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = userAgentString.replace("; wv)", ")")
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)
    }

    fun applyLiveState(wv: WebView) {
        wv.evaluateJavascript("globalThis.__kmMobileLiveVisible = true; document.getElementById('km-mobile-bg-freeze')?.remove();", null)
        (wv as? BackgroundSafeWebView)?.setBackgroundKeepAlive(false)
        wv.setInitialScale(0)
        wv.visibility = View.VISIBLE
        wv.alpha = 1f
        wv.translationX = 0f
        wv.isEnabled = true
        wv.isFocusable = true
        wv.isFocusableInTouchMode = true
        wv.resumeTimers()
        wv.onResume()
        wv.requestLayout()
        wv.requestFocus()
        wv.bringToFront()
    }

    fun applyBackgroundCyclingState(wv: WebView) {
        wv.evaluateJavascript("globalThis.__kmMobileLiveVisible = false;", null)
        wv.evaluateJavascript(
            ChromeShimScript.buildCssInjectionScript(
                "km-mobile-bg-freeze",
                "*, *::before, *::after { animation: none !important; transition: none !important; }"
            ),
            null
        )
        wv.alpha = 0f
        wv.translationX = -10_000f
        wv.isEnabled = false
        if (wv is BackgroundSafeWebView) {
            wv.setBackgroundKeepAlive(true)
        } else {
            wv.visibility = View.VISIBLE
            wv.resumeTimers()
            wv.onResume()
        }
    }

    fun applyFrozenIdleState(wv: WebView) {
        wv.evaluateJavascript("globalThis.__kmMobileLiveVisible = false;", null)
        (wv as? BackgroundSafeWebView)?.setBackgroundKeepAlive(false)
        wv.visibility = View.GONE
        wv.alpha = 0f
        wv.translationX = -10_000f
        wv.isEnabled = false
        wv.onPause()
    }

    fun injectExtensionIntoKyara(
        view: WebView,
        accountId: String,
        role: String,
        appVersion: String,
        liveNow: Boolean,
        multiAccount: Boolean,
        pageHookJs: String,
        contentCss: String,
        inPageCss: String,
        contentJs: String
    ) {
        if (pageHookJs.isNotBlank()) view.evaluateJavascript(pageHookJs, null)
        if (contentCss.isNotBlank()) {
            view.evaluateJavascript(ChromeShimScript.buildCssInjectionScript("km-ext-content-css", contentCss), null)
        }
        if (inPageCss.isNotBlank()) {
            view.evaluateJavascript(ChromeShimScript.buildCssInjectionScript("km-ext-inpage-css", inPageCss), null)
        }
        view.evaluateJavascript(
            ChromeShimScript.buildCssInjectionScript(
                "km-mobile-hide-hud",
                "#km-floating-hud, #km-update-toast { display: none !important; }"
            ),
            null
        )
        view.evaluateJavascript(ChromeShimScript.buildShimBootstrap(accountId, role, appVersion), null)
        view.evaluateJavascript(
            "globalThis.__kmMobileLiveVisible = $liveNow; globalThis.__kmAndroidMultiAccount = $multiAccount;",
            null
        )
        if (contentJs.isNotBlank()) {
            val guarded = "if (!globalThis.__kyaraManagerRuntime || globalThis.__kyaraManagerRuntime.version !== ${org.json.JSONObject.quote(appVersion)}) {\n$contentJs\n}"
            view.evaluateJavascript(guarded, null)
        }
    }
}
