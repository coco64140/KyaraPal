package com.kyaramanager.mobile.service

import android.util.Log
import com.kyaramanager.mobile.core.AccountStore
import com.whl.quickjs.android.QuickJSLoader
import com.whl.quickjs.wrapper.JSCallFunction
import com.whl.quickjs.wrapper.QuickJSContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * Runs the shared TypeScript engine (assets/extension/engine/headless.js, built from src/engine/headless.ts)
 * in an embedded QuickJS runtime, without any WebView, so the background cycle on Android is the same code
 * as the extension and the desktop app. One QuickJS context per account, all on one JS thread: QuickJS
 * contexts must be used from the thread that created them, and the engine is async so one thread is enough.
 *
 * The native API it exposes is documented in src/engine/native-host.ts and tested there against the fake
 * kyara.games (tests/headless-engine.test.ts).
 */
class QuickJsKyaraEngine(
    private val store: AccountStore,
    private val loadEngineSource: () -> String,
    private val onRuntimeMessage: (accountId: String, message: JSONObject) -> Unit,
    private val httpClient: OkHttpClient = NativeKyaraEngine.defaultClient()
) {
    private val jsThread = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "kyara-quickjs").apply { isDaemon = true } }
    private val contexts = HashMap<String, QuickJSContext>()
    private val timers = ConcurrentHashMap<String, ScheduledFuture<*>>()
    private val pendingRuns = ConcurrentHashMap<String, CompletableFuture<String?>>()
    private var runSeq = 0
    private val engineSource by lazy { loadEngineSource() }

    /** Runs one automatic cycle for the account; completes with the engine's JSON result. */
    fun runCycle(accountId: String): CompletableFuture<String?> {
        val future = CompletableFuture<String?>()
        jsThread.execute {
            try {
                val ctx = contextFor(accountId)
                val runId = "$accountId#${++runSeq}"
                pendingRuns[runId] = future
                ctx.evaluate(
                    "KyaraEngine.runCycle(false).then(" +
                        "function (r) { __kmDone(${JSONObject.quote(runId)}, JSON.stringify(r === undefined ? null : r)); }," +
                        "function (e) { __kmDone(${JSONObject.quote(runId)}, JSON.stringify({ ok: false, error: String((e && e.message) || e) })); });"
                )
            } catch (t: Throwable) {
                future.completeExceptionally(t)
            }
        }
        // A cycle never legitimately takes this long; drop it so the scheduler can move on (orTimeout needs API 31).
        val watchdog = jsThread.schedule({ future.completeExceptionally(java.util.concurrent.TimeoutException("Cycle QuickJS trop long")) }, CYCLE_TIMEOUT_MIN, TimeUnit.MINUTES)
        return future.whenComplete { _, _ -> watchdog.cancel(false); pendingRuns.values.remove(future) }
    }

    fun dispose() {
        jsThread.execute {
            timers.values.forEach { it.cancel(false) }
            timers.clear()
            contexts.values.forEach { runCatching { it.destroy() } }
            contexts.clear()
        }
        jsThread.shutdown()
    }

    private fun contextFor(accountId: String): QuickJSContext = contexts.getOrPut(accountId) {
        ensureLoaded()
        val ctx = QuickJSContext.create()
        val native = ctx.createNewJSObject()
        native.setProperty("storageGet", JSCallFunction { args ->
            store.storageGet(accountId, args[0] as String, null).toString()
        })
        native.setProperty("storageSet", JSCallFunction { args ->
            store.storageSet(accountId, args[0] as String, JSONObject(args[1] as String)); null
        })
        native.setProperty("storageRemove", JSCallFunction { args ->
            val keys = JSONArray(args[1] as String)
            store.storageRemove(accountId, args[0] as String, (0 until keys.length()).map { keys.getString(it) }); null
        })
        native.setProperty("auth", JSCallFunction {
            (store.storageGet(accountId, "local", "kmNativeAuth").optJSONObject("kmNativeAuth") ?: JSONObject()).toString()
        })
        native.setProperty("fetch", JSCallFunction { args ->
            startFetch(accountId, (args[0] as Number).toInt(), args[1] as String, JSONObject(args[2] as String)); null
        })
        native.setProperty("setTimer", JSCallFunction { args ->
            val id = (args[0] as Number).toInt()
            val ms = (args[1] as Number).toLong()
            timers["$accountId:$id"] = jsThread.schedule({
                timers.remove("$accountId:$id")
                evaluateIn(accountId, "__kmHost.fireTimer($id)")
            }, ms, TimeUnit.MILLISECONDS)
            null
        })
        native.setProperty("clearTimer", JSCallFunction { args ->
            timers.remove("$accountId:${(args[0] as Number).toInt()}")?.cancel(false); null
        })
        native.setProperty("sendMessage", JSCallFunction { args ->
            runCatching { onRuntimeMessage(accountId, JSONObject(args[0] as String)) }; null
        })
        native.setProperty("log", JSCallFunction { args ->
            val text = "[$accountId] ${args.getOrNull(1)}"
            when (args.getOrNull(0)) { "error" -> Log.e(TAG, text); "warn" -> Log.w(TAG, text); else -> Log.d(TAG, text) }
            null
        })
        ctx.globalObject.setProperty("__kmNative", native)
        ctx.globalObject.setProperty("__kmDone", JSCallFunction { args ->
            pendingRuns.remove(args[0] as String)?.complete(args.getOrNull(1) as String?); null
        })
        ctx.evaluate(engineSource, "headless.js")
        ctx
    }

    /** Called back on the JS thread; a context destroyed meanwhile is ignored. */
    private fun evaluateIn(accountId: String, script: String) {
        val ctx = contexts[accountId] ?: return
        try {
            ctx.evaluate(script)
        } catch (t: Throwable) {
            Log.w(TAG, "QuickJS callback failed for $accountId", t)
        }
    }

    private fun startFetch(accountId: String, id: Int, url: String, init: JSONObject) {
        val auth = store.storageGet(accountId, "local", "kmNativeAuth").optJSONObject("kmNativeAuth") ?: JSONObject()
        // Only kyara.games: the engine never needs another host, and the session must not leak elsewhere.
        if (!url.startsWith("https://kyara.games/")) {
            jsThread.execute { resolve(accountId, id, JSONObject().put("error", "Hôte refusé")) }
            return
        }
        val builder = Request.Builder().url(url)
            .header("User-Agent", auth.optString("userAgent").ifBlank { NativeKyaraEngine.DEFAULT_USER_AGENT })
        auth.optString("cookie").takeIf { it.isNotBlank() }?.let { builder.header("Cookie", it) }
        init.optJSONObject("headers")?.let { h -> h.keys().forEach { k -> builder.header(k, h.optString(k)) } }
        val method = init.optString("method", "GET").uppercase()
        val body = if (init.isNull("body")) null else init.optString("body")
        builder.method(method, body?.toRequestBody("application/json".toMediaTypeOrNull()) ?: if (method == "GET" || method == "HEAD") null else ByteArray(0).toRequestBody(null))
        httpClient.newCall(builder.build()).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                jsThread.execute { resolve(accountId, id, JSONObject().put("error", e.message ?: "Réseau indisponible")) }
            }

            override fun onResponse(call: Call, response: Response) {
                val result = response.use { r ->
                    val headers = JSONObject()
                    for (name in r.headers.names()) headers.put(name.lowercase(), r.header(name))
                    JSONObject().put("status", r.code).put("headers", headers).put("body", r.body?.string() ?: "")
                }
                jsThread.execute { resolve(accountId, id, result) }
            }
        })
    }

    private fun resolve(accountId: String, id: Int, result: JSONObject) =
        evaluateIn(accountId, "__kmHost.resolveFetch($id, ${JSONObject.quote(result.toString())})")

    companion object {
        private const val TAG = "KyaraQuickJs"
        private const val CYCLE_TIMEOUT_MIN = 5L
        @Volatile private var loaded = false

        private fun ensureLoaded() {
            if (!loaded) { QuickJSLoader.init(); loaded = true }
        }
    }
}
