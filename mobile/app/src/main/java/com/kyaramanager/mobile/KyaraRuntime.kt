package com.kyaramanager.mobile

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.kyaramanager.mobile.core.AccountMode
import com.kyaramanager.mobile.core.AccountSnapshot
import com.kyaramanager.mobile.core.AccountStore
import com.kyaramanager.mobile.core.AutoTradeStore
import com.kyaramanager.mobile.core.DiscordConfig
import com.kyaramanager.mobile.core.DiscordDropNotifier
import com.kyaramanager.mobile.core.ExtensionMigrationResult
import com.kyaramanager.mobile.core.MobileAutoTradeConfig
import com.kyaramanager.mobile.core.MobileAutoTradeStatus
import com.kyaramanager.mobile.core.MobilePrefs
import com.kyaramanager.mobile.core.MobileTransferCodec
import com.kyaramanager.mobile.core.MobileTransferImportResult
import com.kyaramanager.mobile.core.MobileUpdateCoordinator
import com.kyaramanager.mobile.core.PriceHistoryStore
import com.kyaramanager.mobile.service.KyaraForegroundService
import com.kyaramanager.mobile.service.KyaraKeepAliveScheduler
import com.kyaramanager.mobile.service.KyaraNotificationHelper
import com.kyaramanager.mobile.service.NativeAutoTrader
import com.kyaramanager.mobile.service.NativeKyaraEngine
import com.kyaramanager.mobile.service.QuickJsKyaraEngine
import com.kyaramanager.mobile.webview.AccountWebViewPool
import com.kyaramanager.mobile.webview.BridgeWebViewHooks
import com.kyaramanager.mobile.webview.ChromeBridge
import com.kyaramanager.mobile.webview.CockpitWebViewHelper
import com.kyaramanager.mobile.webview.ShellBridge
import android.content.MutableContextWrapper
import android.webkit.WebView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CompletableFuture
import java.util.concurrent.atomic.AtomicBoolean

class KyaraRuntime(private val appContext: Context) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val refreshQueued = AtomicBoolean(false)

    val store = AccountStore(appContext.filesDir, asyncLocalPersist = true)
    val autoTradeStore = AutoTradeStore(store.rootDir)
    val bridge = ChromeBridge(store)
    val nativeEngine = NativeKyaraEngine(store, bridge.sharedHub)
    val quickJsEngine = QuickJsKyaraEngine(
        store = store,
        loadEngineSource = { CockpitWebViewHelper.readAssetText(appContext, "extension/engine/headless.js") },
        onRuntimeMessage = { accountId, message -> bridge.handleRuntimeMessage(accountId, message) }
    )
    val autoTrader = NativeAutoTrader(store, autoTradeStore)
    @Volatile private var lastAutoTradeTickAtMs = 0L
    private val transferAssembler = MobileTransferCodec.ChunkAssembler()

    val discordNotifier = DiscordDropNotifier(
        store = store,
        onLocalDropAlert = { pull -> KyaraNotificationHelper.notifyRareDrop(appContext, pull) },
        seedOnInit = false
    )

    val webViewPool = AccountWebViewPool(
        appContext = appContext,
        store = store,
        bridge = bridge,
        appVersion = BuildConfig.VERSION_NAME,
        onMetaUpdated = { refreshState() }
    )

    private val _uiState = MutableStateFlow(MobileUiState())
    val uiState: StateFlow<MobileUiState> = _uiState.asStateFlow()
    private val updater = MobileUpdateCoordinator(appContext, store, scope, mainHandler, _uiState)
    val priceHistory: PriceHistoryStore? = runCatching { PriceHistoryStore(store.rootDir) }.getOrNull()

    /** The desktop screens (assets/shell). Its context follows the activity so popups work, and falls back to the app. */
    private val shellContext = MutableContextWrapper(appContext)
    private var shell: WebView? = null

    /** Main thread only. */
    fun shellView(): WebView = shell ?: ShellBridge.createWebView(shellContext) { wv ->
        ShellBridge(
            runtime = this,
            onOpenExternal = { url -> startScreen(Intent(Intent.ACTION_VIEW, Uri.parse(url))) },
            evaluate = { js -> wv.evaluateJavascript(js, null) }
        )
    }.also { shell = it }

    /** Where the shell leaves room for the selected account's site, in pixels. Null while it is closed or under a dialog. */
    private val _siteBounds = MutableStateFlow<Rect?>(null)
    val siteBounds: StateFlow<Rect?> = _siteBounds.asStateFlow()
    /** Same for the tools beside the site, with their account. */
    val toolsBounds = MutableStateFlow<Pair<String, Rect>?>(null)
    /** Set by the activity, which owns the camera screen. */
    var onScanTransfer: (() -> Unit)? = null

    fun setSiteBounds(bounds: Rect?) {
        webViewPool.setVisibleAccount(store.getPrefs().selectedAccountId, liveInteractive = bounds != null)
        _siteBounds.value = bounds
    }

    fun startScreen(intent: Intent) {
        runCatching { appContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    fun openBatterySettings() = startScreen(KyaraNotificationHelper.buildIgnoreBatteryIntent(appContext))
    fun openAppSettings() = startScreen(KyaraNotificationHelper.buildAppDetailsIntent(appContext))

    fun attachShellTo(context: Context?) {
        shellContext.baseContext = context ?: appContext
    }

    private fun evalShell(js: String) = mainHandler.post { shell?.evaluateJavascript(js, null) }

    init {
        // The Telegram bot lives in the shell: it must run even when no screen was opened.
        mainHandler.post { shellView() }
        scope.launch { _uiState.collect { evalShell("window.__kpPush&&window.__kpPush()") } }
        store.addStorageListener { accountId, area, changes ->
            val prices = if (area == "local") (changes["kmPriceCache"]?.second as? JSONObject)?.optJSONObject("entries") else null
            if (prices != null && priceHistory != null) scope.launch {
                runCatching {
                    priceHistory.record(prices)
                    for ((title, detail) in priceHistory.checkAlerts(prices)) {
                        KyaraNotificationHelper.notifyGeneric(appContext, title, detail)
                        evalShell("window.__kpAlert&&window.__kpAlert(${JSONObject.quote("$title\n$detail")})")
                    }
                }
            }
            evalShell("window.__kpPush&&window.__kpPush()")
            if (area == "local" && changes.containsKey("kmBestPulls")) {
                val arr = changes["kmBestPulls"]?.second as? JSONArray
                scope.launch { discordNotifier.handleBestPullsChange(accountId, arr) }
            }
            if (area == "local" && (changes.containsKey("settings") || changes.containsKey("kmDashboard"))) {
                mainHandler.post { syncBackgroundServiceState() }
            }
            refreshState()
        }

        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean =
                webViewPool.deliverMessage(accountId, role, reqId, messageJson)

            override fun setCycleWake(accountId: String, active: Boolean) =
                webViewPool.setAccountCycleWake(accountId, active)

            override fun hasAttachedWebViewHost(): Boolean = webViewPool.hasAttachedHost()

            override fun runNativeHeadlessCycle(accountId: String): CompletableFuture<String?> {
                if (store.getPrefs().quickJsEngine) {
                    if (bridge.sharedHub.getCooldownRemainingMs() > 0L) {
                        return CompletableFuture.completedFuture("""{"ok":true,"skipped":true,"reason":"cooldown"}""")
                    }
                    return quickJsEngine.runCycle(accountId)
                }
                val future = CompletableFuture<String?>()
                scope.launch {
                    runCatching { nativeEngine.runCycle(accountId).toString() }
                        .onSuccess { future.complete(it) }
                        .onFailure { future.completeExceptionally(it) }
                }
                return future
            }

            override fun readAccountCookie(accountId: String): String =
                CockpitWebViewHelper.readKyaraCookie(
                    accountId = accountId,
                    isPrimary = webViewPool.isPrimaryAccount(accountId),
                    multiProfileSupported = webViewPool.isMultiProfileSupported
                )

            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) =
                webViewPool.ensureGamesView(accountId, onReady)

            override fun closeGamesView(accountId: String) =
                webViewPool.closeGamesView(accountId)

            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) =
                webViewPool.broadcastStorageChanged(accountId, area, changesJson)

            override fun openKyaraUrl(accountId: String, url: String?) {
                selectAccount(accountId)
                if (!url.isNullOrBlank()) webViewPool.loadUrl(accountId, url)
                evalShell("window.__kpOpenSite&&window.__kpOpenSite(${JSONObject.quote(accountId)})")
            }

            override fun openExternalUrl(url: String) = startScreen(Intent(Intent.ACTION_VIEW, Uri.parse(url)))

            override fun notifyUser(title: String, message: String, idPrefix: String) {
                if (ChromeBridge.shouldShowMobileNotification(idPrefix, store.getPrefs())) {
                    KyaraNotificationHelper.notifyGeneric(appContext, title, message)
                }
            }

            override fun onStateDirty() {
                refreshState()
            }
        })

        // Never block Application.onCreate or start a ForegroundService outside a visible Activity under Battery Saver.
        scope.launch {
            runCatching { discordNotifier.seedFromStore() }
            // Read outside the store lock: the WebView check waits for the main thread, which may be waiting for that lock.
            runCatching { webViewPool.isMultiProfileSupported }.onSuccess { supported -> store.updatePrefs { it.copy(multiProfileSupported = supported) } }
            refreshStateImmediate()
            if (store.getPrefs().autoCheckUpdates) {
                checkForUpdates(silent = true)
            }
        }
    }

    fun hasAnyActiveAuthenticatedPilot(): Boolean = store.getAccounts().any { acc ->
        if (acc.mode == AccountMode.MANUAL) return@any false
        val stats = store.readSummaryStats(acc.id)
        stats.authenticated && stats.masterEnabled
    }

    fun shouldRunBackgroundService(): Boolean =
        store.getPrefs().backgroundServiceEnabled && hasAnyActiveAuthenticatedPilot()

    private fun syncBackgroundServiceState() {
        val shouldRun = shouldRunBackgroundService()
        val isRunning = _uiState.value.serviceRunning
        if (shouldRun && !isRunning) {
            runCatching { KyaraForegroundService.start(appContext) }
        } else if (!shouldRun && isRunning) {
            KyaraKeepAliveScheduler.cancelAll(appContext)
            KyaraForegroundService.stop(appContext)
        }
    }

    fun onAppForegroundChanged(inForeground: Boolean) {
        webViewPool.setAppForeground(inForeground)
        syncBackgroundServiceState()
        if (inForeground && store.getPrefs().autoCheckUpdates) maybeAutoCheckUpdates()
    }

    fun selectAccount(accountId: String) {
        if (store.getAccount(accountId) == null) return
        store.updatePrefs { it.copy(selectedAccountId = accountId) }
        webViewPool.setVisibleAccount(accountId, liveInteractive = _siteBounds.value != null)
        refreshState()
    }

    fun updateAccountMode(accountId: String, mode: AccountMode) {
        store.updateAccount(accountId, mode = mode)
        if (mode == AccountMode.MANUAL) {
            setAccountMasterEnabled(accountId, false)
        } else {
            refreshState()
        }
    }

    fun deleteAccount(accountId: String) {
        if (store.deleteAccount(accountId)) {
            webViewPool.destroyAccount(accountId)
            refreshState()
        }
    }

    fun setAccountMasterEnabled(accountId: String, enabled: Boolean) {
        val existing = store.storageGet(accountId, "local", "settings").optJSONObject("settings") ?: JSONObject()
        val updated = JSONObject(existing.toString()).put("masterEnabled", enabled)
        store.storageSet(accountId, "local", JSONObject().put("settings", updated))
        if (enabled && hasAnyActiveAuthenticatedPilot()) {
            if (!store.getPrefs().backgroundServiceEnabled) {
                store.updatePrefs { it.copy(backgroundServiceEnabled = true) }
            }
            KyaraForegroundService.start(appContext)
        } else if (!shouldRunBackgroundService()) {
            KyaraKeepAliveScheduler.cancelAll(appContext)
            if (_uiState.value.serviceRunning) KyaraForegroundService.stop(appContext)
        }
        refreshState()
    }

    fun pauseAllPilots() {
        for (acc in store.getAccounts()) {
            setAccountMasterEnabled(acc.id, false)
        }
    }

    fun enablePrimaryPilot() {
        val first = store.getAccounts().firstOrNull() ?: return
        setAccountMasterEnabled(first.id, true)
    }

    fun syncAccount(accountId: String) {
        bridge.sendToAccountRole(accountId, "kyara", JSONObject().put("type", "km:cmd:refresh"), 60_000L)
            .exceptionally { null }
    }

    fun readAccountSettings(accountId: String): JSONObject =
        store.storageGet(accountId, "local", "settings").optJSONObject("settings") ?: JSONObject()

    fun patchAccountSettings(accountId: String, patch: JSONObject) {
        val current = JSONObject(readAccountSettings(accountId).toString())
        val keys = patch.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            current.put(k, patch.get(k))
        }
        store.storageSet(accountId, "local", JSONObject().put("settings", current))
        if (patch.has("masterEnabled")) {
            if (current.optBoolean("masterEnabled", false) && hasAnyActiveAuthenticatedPilot() && !store.getPrefs().backgroundServiceEnabled) {
                store.updatePrefs { it.copy(backgroundServiceEnabled = true) }
            }
            syncBackgroundServiceState()
        }
        refreshState()
    }

    fun syncAllAccounts() {
        store.getAccounts().forEachIndexed { idx, acc ->
            val delayMs = idx * 6_000L
            if (delayMs == 0L) {
                syncAccount(acc.id)
            } else {
                mainHandler.postDelayed({ syncAccount(acc.id) }, delayMs)
            }
        }
    }

    fun updatePrefs(transform: (MobilePrefs) -> MobilePrefs) {
        val updated = store.updatePrefs(transform)
        if (updated.backgroundServiceEnabled && hasAnyActiveAuthenticatedPilot() && !_uiState.value.serviceRunning) {
            KyaraForegroundService.start(appContext)
        } else if (!shouldRunBackgroundService()) {
            KyaraKeepAliveScheduler.cancelAll(appContext)
            if (_uiState.value.serviceRunning) KyaraForegroundService.stop(appContext)
        }
        refreshState()
    }

    fun downloadAndInstallUpdate() = updater.downloadAndInstall()

    fun saveDiscordConfig(cfg: DiscordConfig) {
        store.updateDiscordConfig(cfg)
        refreshState()
    }

    fun sendDiscordTest(cfg: DiscordConfig, onResult: (Boolean, String) -> Unit) {
        scope.launch {
            val (ok, msg) = discordNotifier.sendTestDrop(cfg)
            mainHandler.post { onResult(ok, msg) }
        }
    }

    fun importExtensionJson(accountId: String, rawJson: String): ExtensionMigrationResult {
        val res = store.importExtensionMigration(accountId, rawJson)
        syncBackgroundServiceState()
        refreshState()
        return res
    }

    fun copyExtensionJson(accountId: String) {
        val clip = ClipData.newPlainText("KyaraPal", store.exportAccountMigrationJson(accountId))
        appContext.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
        _uiState.value = _uiState.value.copy(statusBanner = "Configuration copiée.")
    }

    fun importTransferCode(rawCode: String): MobileTransferImportResult {
        return when (val step = transferAssembler.accept(rawCode)) {
            is MobileTransferCodec.ChunkAssembler.Result.Incomplete -> {
                _uiState.value = _uiState.value.copy(
                    statusBanner = "QR ${step.collected}/${step.total} scanné — scanne le QR suivant sur ton PC."
                )
                MobileTransferImportResult(
                    ok = true,
                    needsMoreChunks = true,
                    chunkIndex = step.collected,
                    chunkTotal = step.total
                )
            }
            is MobileTransferCodec.ChunkAssembler.Result.Invalid -> {
                _uiState.value = _uiState.value.copy(statusBanner = step.reason)
                MobileTransferImportResult(ok = false, error = step.reason)
            }
            is MobileTransferCodec.ChunkAssembler.Result.Complete -> {
                val res = store.importMobileTransferBundle(step.bundle)
                val multiHint = if (res.accountsImported >= 2) " (Multi-comptes : batterie + sollicitée)" else ""
                val banner = "Transfert réussi : ${res.accountsImported} compte(s), ${res.pinnedCount} favoris, ${res.wishlistCount} envies !$multiHint"
                _uiState.value = _uiState.value.copy(statusBanner = banner)
                syncBackgroundServiceState()
                refreshState()
                res
            }
        }
    }

    fun updateAutoTradeConfig(transform: (MobileAutoTradeConfig) -> MobileAutoTradeConfig) {
        autoTradeStore.updateConfig(transform)
        refreshState()
    }

    fun runAutoTradesNow(onDone: (MobileAutoTradeStatus) -> Unit) {
        scope.launch {
            autoTrader.runCycle(manual = true)
            refreshStateImmediate()
            // Read again: the status of the run itself still says "running".
            onDone(autoTrader.getStatus())
        }
    }

    fun maybeRunBackgroundMaintenance() {
        val now = System.currentTimeMillis()
        if (store.getPrefs().autoCheckUpdates) maybeAutoCheckUpdates()
        if (autoTradeStore.getConfig().enabled && now - lastAutoTradeTickAtMs >= 5 * 60_000L) {
            lastAutoTradeTickAtMs = now
            scope.launch {
                autoTrader.runCycle(manual = false)
                refreshStateImmediate()
            }
        }
    }

    fun maybeAutoCheckUpdates() = updater.maybeCheckPeriodic()
    fun checkForUpdates(silent: Boolean = false) = updater.checkForUpdates(silent)

    fun clearStatusBanner() {
        _uiState.value = _uiState.value.copy(statusBanner = null)
    }

    fun onServiceRunningChanged(running: Boolean) {
        _uiState.value = _uiState.value.copy(serviceRunning = running)
    }

    fun refreshState() {
        if (!refreshQueued.compareAndSet(false, true)) return
        scope.launch {
            delay(140L)
            refreshQueued.set(false)
            refreshStateImmediate()
        }
    }

    private fun refreshStateImmediate() {
        val prefs = store.getPrefs()
        val accounts = store.getAccounts()
        val snapshots = accounts.map { acc ->
            val stats = store.readSummaryStats(acc.id)
            val meta = webViewPool.getMeta(acc.id)
            val needsLogin = !stats.authenticated || stats.isGuest || Regex("/(login|connexion|auth)\\b", RegexOption.IGNORE_CASE).containsMatchIn(meta.url)
            AccountSnapshot(
                account = acc,
                stats = stats,
                url = meta.url,
                loading = meta.loading,
                lastError = meta.lastError,
                needsLogin = needsLogin,
                activeLoops = if (bridge.isGamesRunActive(acc.id)) 1 else 0
            )
        }
        _uiState.value = _uiState.value.copy(
            selectedAccountId = prefs.selectedAccountId,
            snapshots = snapshots,
            prefs = prefs,
            autoTradeStatus = autoTrader.getStatus(),
            ignoringBatteryOptimizations = KyaraNotificationHelper.isIgnoringBatteryOptimizations(appContext),
            hasNotificationPermission = KyaraNotificationHelper.hasNotificationPermission(appContext),
            settingsRevision = _uiState.value.settingsRevision + 1
        )
    }
}
