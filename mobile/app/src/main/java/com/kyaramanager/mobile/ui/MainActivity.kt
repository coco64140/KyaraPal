package com.kyaramanager.mobile.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import com.kyaramanager.mobile.webview.ShellBridge
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.kyaramanager.mobile.KyaraApp
import com.kyaramanager.mobile.KyaraRuntime
import com.kyaramanager.mobile.MobileTab
import com.kyaramanager.mobile.service.KyaraNotificationHelper
import com.kyaramanager.mobile.ui.components.AnimatedAuroraBackdrop
import com.kyaramanager.mobile.ui.components.ExpressiveMotion
import com.kyaramanager.mobile.ui.components.LiquidGlassSurface
import com.kyaramanager.mobile.ui.components.MultiAccountWarningDialog
import com.kyaramanager.mobile.ui.components.UpdateModalDialog
import com.kyaramanager.mobile.ui.screens.ActivityScreen
import com.kyaramanager.mobile.ui.screens.CockpitScreen
import com.kyaramanager.mobile.ui.screens.KyaraLiveScreen
import com.kyaramanager.mobile.ui.screens.SettingsScreen
import com.kyaramanager.mobile.ui.theme.KyaraObsidianTheme
import com.kyaramanager.mobile.webview.AccountWebViewPool

class MainActivity : ComponentActivity() {
    private val runtime: KyaraRuntime
        get() = (application as KyaraApp).runtime

    private val requestNotifPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        runtime.refreshState()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        requestNotificationPermissionIfNeeded()
        handleIntentExtra(intent)

        setContent {
            val uiState by runtime.uiState.collectAsState()
            val lightTheme = uiState.prefs.lightTheme
            LaunchedEffect(lightTheme) {
                enableEdgeToEdge(
                    statusBarStyle = if (lightTheme) {
                        SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                    },
                    navigationBarStyle = if (lightTheme) {
                        SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                    }
                )
            }
            KyaraObsidianTheme(
                dynamicColor = uiState.prefs.dynamicColor,
                lightTheme = lightTheme
            ) {
                KyaraMobileRoot(
                    runtime = runtime,
                    onAttachHostFrame = { frame ->
                        runtime.webViewPool.attachHostContainer(this@MainActivity, frame)
                    },
                    onRequestBatteryExemption = {
                        runCatching {
                            startActivity(KyaraNotificationHelper.buildIgnoreBatteryIntent(this@MainActivity))
                        }
                    },
                    onOpenAppSettings = {
                        runCatching {
                            startActivity(KyaraNotificationHelper.buildAppDetailsIntent(this@MainActivity))
                        }
                    },
                    onOpenExternalUrl = { url ->
                        runCatching {
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        }
                    }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntentExtra(intent)
    }

    private fun handleIntentExtra(intent: Intent?) {
        if (intent?.getBooleanExtra(KyaraNotificationHelper.EXTRA_OPEN_UPDATE_DIALOG, false) == true) {
            runtime.reopenUpdatePopup()
        }
    }

    override fun onStart() {
        super.onStart()
        runtime.onAppForegroundChanged(true)
    }

    override fun onResume() {
        super.onResume()
        runtime.refreshState()
    }

    override fun onStop() {
        runtime.onAppForegroundChanged(false)
        super.onStop()
    }

    override fun onDestroy() {
        runtime.webViewPool.detachHostContainer()
        super.onDestroy()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            if (!granted) {
                requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
}

@Composable
private fun KyaraMobileRoot(
    runtime: KyaraRuntime,
    onAttachHostFrame: (FrameLayout) -> Unit,
    onRequestBatteryExemption: () -> Unit,
    onOpenAppSettings: () -> Unit,
    onOpenExternalUrl: (String) -> Unit
) {
    val state by runtime.uiState.collectAsState()
    var showMultiAccountDialog by remember { mutableStateOf(false) }
    var liveViewportBounds by remember { mutableStateOf<IntRect?>(null) }
    val snackbarHostState = remember { SnackbarHostState() }
    val density = LocalDensity.current
    val cs = MaterialTheme.colorScheme
    val context = LocalContext.current
    // The desktop screens, kept alive across tabs. Opening the site or a phone setting leaves them as they were.
    val shellView = remember {
        ShellBridge.createWebView(context) { wv ->
            ShellBridge(
                runtime = runtime,
                onOpenSite = { id, url ->
                    runtime.selectAccount(id)
                    if (url.isNotBlank()) runtime.webViewPool.loadUrl(id, url)
                    runtime.setActiveTab(MobileTab.KYARA_LIVE)
                },
                onOpenNative = { screen ->
                    when (screen) {
                        "trades" -> runtime.setActiveTab(MobileTab.ACTIVITY, activitySection = 1)
                        "cockpit" -> runtime.setActiveTab(MobileTab.COCKPIT)
                        else -> runtime.setActiveTab(MobileTab.SETTINGS)
                    }
                },
                onOpenExternal = onOpenExternalUrl,
                evaluate = { js -> wv.evaluateJavascript(js, null) }
            )
        }
    }
    DisposableEffect(shellView) {
        onDispose {
            (shellView.parent as? ViewGroup)?.removeView(shellView)
            shellView.destroy()
        }
    }
    LaunchedEffect(state) { shellView.evaluateJavascript("window.__kpPush&&window.__kpPush()", null) }

    val qrLauncher = rememberLauncherForActivityResult(ScanContract()) { scanResult ->
        val contents = scanResult?.contents
        if (!contents.isNullOrBlank()) {
            runtime.importTransferCode(contents)
        }
    }

    LaunchedEffect(state.statusBanner) {
        val msg = state.statusBanner
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            runtime.clearStatusBanner()
        }
    }

    BackHandler(enabled = state.activeTab != MobileTab.DASHBOARD) {
        if (state.activeTab == MobileTab.KYARA_LIVE) {
            if (!runtime.webViewPool.goBack(state.selectedAccountId)) {
                runtime.setActiveTab(MobileTab.DASHBOARD)
            }
        } else {
            runtime.setActiveTab(MobileTab.DASHBOARD)
        }
    }

    val showLiveWebView = state.activeTab == MobileTab.KYARA_LIVE && !showMultiAccountDialog && liveViewportBounds != null
    val hostModifier = if (showLiveWebView) {
        val b = liveViewportBounds!!
        with(density) {
            Modifier
                .offset { IntOffset(b.left, b.top) }
                .size((b.right - b.left).coerceAtLeast(1).toDp(), (b.bottom - b.top).coerceAtLeast(1).toDp())
        }
    } else {
        Modifier
            .fillMaxSize()
            .offset((-10000).dp, (-10000).dp)
    }

    Box(modifier = Modifier.fillMaxSize()) {
        AnimatedAuroraBackdrop(
            enabled = state.prefs.dynamicBackground && state.activeTab != MobileTab.KYARA_LIVE,
            modifier = Modifier.fillMaxSize()
        ) {
            Scaffold(
                modifier = Modifier.fillMaxSize(),
                containerColor = Color.Transparent,
                snackbarHost = {
                    SnackbarHost(snackbarHostState) { data ->
                        Snackbar(
                            snackbarData = data,
                            shape = RoundedCornerShape(14.dp),
                            containerColor = cs.inverseSurface,
                            contentColor = cs.inverseOnSurface
                        )
                    }
                }
            ) { innerPadding ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(top = innerPadding.calculateTopPadding())
                ) {
                    if (state.activeTab == MobileTab.KYARA_LIVE) {
                        KyaraLiveScreen(
                            state = state,
                            onSelectAccount = { runtime.selectAccount(it) },
                            onBack = { runtime.webViewPool.goBack(state.selectedAccountId) },
                            onReload = { runtime.webViewPool.reload(state.selectedAccountId) },
                            onHome = { runtime.webViewPool.loadUrl(state.selectedAccountId, AccountWebViewPool.KYARA_HOME_URL) },
                            onViewportBoundsChanged = { liveViewportBounds = it }
                        )
                    } else {
                        AnimatedContent(
                            targetState = state.activeTab,
                            transitionSpec = {
                                (fadeIn(tween(190)) + scaleIn(initialScale = 0.965f, animationSpec = tween(220)))
                                    .togetherWith(fadeOut(tween(130)))
                                    .using(SizeTransform(clip = false))
                            },
                            label = "mobileTabExpressive"
                        ) { tab ->
                            when (tab) {
                                MobileTab.DASHBOARD -> AndroidView(
                                    factory = {
                                        (shellView.parent as? ViewGroup)?.removeView(shellView)
                                        shellView
                                    },
                                    modifier = Modifier.fillMaxSize().navigationBarsPadding()
                                )

                                MobileTab.COCKPIT -> CockpitScreen(
                                    state = state,
                                    pool = runtime.webViewPool,
                                    readSettings = { runtime.readAccountSettings(it) },
                                    onSelectAccount = { runtime.selectAccount(it) },
                                    onPatchSettings = { id, patch -> runtime.patchAccountSettings(id, patch) },
                                    onRunCommand = { id, cmd, label, onDone -> runtime.runCockpitAction(id, cmd, label, onDone) }
                                )

                                MobileTab.ACTIVITY -> ActivityScreen(
                                    state = state,
                                    onSelectSection = { runtime.setActivitySection(it) },
                                    onUpdateAutoTradeConfig = { runtime.updateAutoTradeConfig(it) },
                                    onRunAutoTrades = { runtime.runAutoTradesNow() }
                                )

                                MobileTab.SETTINGS -> SettingsScreen(
                                    state = state,
                                    onUpdatePrefs = { runtime.updatePrefs(it) },
                                    onRequestBatteryExemption = onRequestBatteryExemption,
                                    onOpenAppSettings = onOpenAppSettings,
                                    onSaveDiscord = { runtime.saveDiscordConfig(it) },
                                    onTestDiscord = { cfg, cb -> runtime.sendDiscordTest(cfg, cb) },
                                    onScanTransferQr = {
                                        val opts = ScanOptions().apply {
                                            setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                                            setPrompt("Scanne le QR code dans Kyara Desktop → Réglages")
                                            setBeepEnabled(false)
                                            setOrientationLocked(true)
                                        }
                                        qrLauncher.launch(opts)
                                    },
                                    onImportTransferCode = { code -> runtime.importTransferCode(code) },
                                    onImportJson = { raw -> runtime.importExtensionJson(state.selectedAccountId, raw) },
                                    onExportJson = { runtime.exportExtensionJson(state.selectedAccountId) },
                                    onCheckUpdates = { runtime.checkForUpdates(silent = false) },
                                    onInstallUpdate = { runtime.downloadAndInstallUpdate() },
                                    onOpenUrl = onOpenExternalUrl
                                )

                                MobileTab.KYARA_LIVE -> Unit
                            }
                        }
                    }
                }
            }

            if (state.activeTab != MobileTab.DASHBOARD) FloatingExpressiveNavBar(
                activeTab = state.activeTab,
                onSelectTab = { tab ->
                    if (tab == MobileTab.ACTIVITY) {
                        runtime.setActiveTab(MobileTab.ACTIVITY, activitySection = 1)
                    } else {
                        runtime.setActiveTab(tab)
                    }
                },
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 10.dp)
            )
        }

        // Render active WebView ABOVE Scaffold in Z-order during Kyara Live so touch, scroll & keyboard work directly.
        AndroidView(
            factory = { ctx ->
                PassThroughWebHostLayout(ctx).apply {
                    interactive = showLiveWebView
                    descendantFocusability = if (showLiveWebView) ViewGroup.FOCUS_AFTER_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
                    onAttachHostFrame(this)
                }
            },
            update = { host ->
                host.interactive = showLiveWebView
                host.descendantFocusability = if (showLiveWebView) ViewGroup.FOCUS_AFTER_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
            },
            modifier = hostModifier
        )

        if (showMultiAccountDialog) {
            MultiAccountWarningDialog(
                defaultAccountName = "Compte ${state.snapshots.size + 1}",
                multiProfileSupported = state.multiProfileSupported,
                onDismiss = { showMultiAccountDialog = false },
                onConfirm = { name ->
                    showMultiAccountDialog = false
                    runtime.addAccount(name)
                }
            )
        }

        val upd = state.updateInfo
        if (upd?.hasUpdate == true && (state.dismissedUpdateVersion != upd.latestVersion || state.downloadProgress != null)) {
            UpdateModalDialog(
                info = upd,
                downloadProgress = state.downloadProgress,
                onInstallClick = { runtime.downloadAndInstallUpdate() },
                onDismiss = { runtime.dismissUpdatePopup() }
            )
        }
    }
}

@Composable
private fun FloatingExpressiveNavBar(
    activeTab: MobileTab,
    onSelectTab: (MobileTab) -> Unit,
    modifier: Modifier = Modifier
) {
    val cs = MaterialTheme.colorScheme
    val haptics = LocalHapticFeedback.current
    val items = listOf(
        Triple(MobileTab.DASHBOARD, "Accueil", Icons.Rounded.Home),
        Triple(MobileTab.ACTIVITY, "Échanges", Icons.Rounded.SwapHoriz),
        Triple(MobileTab.COCKPIT, "Cockpit", Icons.Rounded.Tune),
        Triple(MobileTab.SETTINGS, "Réglages", Icons.Rounded.Settings)
    )
    LiquidGlassSurface(
        shape = RoundedCornerShape(28.dp),
        tintAlpha = 0.84f,
        borderAccent = cs.primary,
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 6.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            items.forEach { (tab, label, icon) ->
                val isSelected = activeTab == tab
                val scale by animateFloatAsState(
                    targetValue = if (isSelected) 1.06f else 0.96f,
                    animationSpec = ExpressiveMotion.spatialFloat,
                    label = "navPillScale"
                )
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(22.dp))
                        .background(if (isSelected) cs.primaryContainer.copy(alpha = 0.88f) else Color.Transparent)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null
                        ) {
                            if (!isSelected || tab == MobileTab.ACTIVITY) {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSelectTab(tab)
                            }
                        }
                        .padding(vertical = 8.dp)
                        .graphicsLayer { scaleX = scale; scaleY = scale }
                ) {
                    Icon(
                        imageVector = icon,
                        contentDescription = label,
                        tint = if (isSelected) cs.primary else cs.onSurfaceVariant,
                        modifier = Modifier.size(21.dp)
                    )
                    Text(
                        text = label,
                        color = if (isSelected) cs.primary else cs.onSurfaceVariant,
                        fontSize = 11.sp,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

private class PassThroughWebHostLayout(context: android.content.Context) : FrameLayout(context) {
    @Volatile
    var interactive: Boolean = false

    override fun dispatchTouchEvent(ev: MotionEvent?): Boolean =
        if (interactive) super.dispatchTouchEvent(ev) else false

    override fun onInterceptTouchEvent(ev: MotionEvent?): Boolean =
        if (interactive) super.onInterceptTouchEvent(ev) else false
}
