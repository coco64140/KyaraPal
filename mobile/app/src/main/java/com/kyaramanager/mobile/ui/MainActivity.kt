package com.kyaramanager.mobile.ui

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.kyaramanager.mobile.KyaraApp
import com.kyaramanager.mobile.KyaraRuntime
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/** Shows the desktop screens (assets/shell), with the Kyara site and its tools laid over the room they leave. */
class MainActivity : ComponentActivity() {
    private val runtime: KyaraRuntime
        get() = (application as KyaraApp).runtime

    private lateinit var root: FrameLayout
    private lateinit var shell: WebView
    private lateinit var siteFrame: FrameLayout
    private lateinit var toolsFrame: FrameLayout
    private var tools: Pair<String, WebView>? = null

    private val requestNotifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { runtime.refreshState() }
    private val scanQr = registerForActivityResult(ScanContract()) { result ->
        result.contents?.takeIf { it.isNotBlank() }?.let { runtime.importTransferCode(it) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        siteFrame = FrameLayout(this)
        toolsFrame = FrameLayout(this)
        shell = runtime.shellView()
        // The shell outlives the activity (the Telegram bot runs in it): only lend it this context while shown.
        runtime.attachShellTo(this)
        (shell.parent as? ViewGroup)?.removeView(shell)
        for (view in listOf(shell, siteFrame, toolsFrame)) {
            root.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        paintBars(runtime.store.getPrefs().lightTheme)
        setContentView(root)
        runtime.webViewPool.attachHostContainer(this, siteFrame)
        runtime.onScanTransfer = {
            scanQr.launch(
                ScanOptions()
                    .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    .setPrompt("Vise le QR code affiché par KyaraPal sur le PC")
                    .setBeepEnabled(false)
                    .setOrientationLocked(true)
            )
        }
        onBackPressedDispatcher.addCallback(this) {
            if (runtime.siteBounds.value != null && runtime.webViewPool.goBack(runtime.store.getPrefs().selectedAccountId)) return@addCallback
            shell.evaluateJavascript("Boolean(window.__kpBack&&window.__kpBack())") { handled -> if (handled != "true") moveTaskToBack(true) }
        }
        lifecycleScope.launch { runtime.siteBounds.collect { place(siteFrame, it) } }
        lifecycleScope.launch {
            runtime.toolsBounds.collect { wanted ->
                if (wanted != null) showTools(wanted.first)
                place(toolsFrame, wanted?.second)
            }
        }
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { runtime.uiState.map { it.prefs.lightTheme }.distinctUntilChanged().collect { paintBars(runtime.store.getPrefs().lightTheme) } }
                runtime.uiState.map { it.statusBanner }.distinctUntilChanged().collect { text ->
                    if (text.isNullOrBlank()) return@collect
                    Toast.makeText(this@MainActivity, text, Toast.LENGTH_LONG).show()
                    runtime.clearStatusBanner()
                }
            }
        }
        requestNotificationPermissionIfNeeded()
    }

    /** Puts a frame where the shell left room for it. Hidden, it keeps its size so the page is not laid out again. */
    private fun place(frame: FrameLayout, bounds: Rect?) {
        if (bounds != null) {
            frame.layoutParams = FrameLayout.LayoutParams(bounds.width(), bounds.height()).apply { leftMargin = bounds.left; topMargin = bounds.top }
        }
        frame.translationX = if (bounds != null) 0f else OFFSCREEN
        frame.descendantFocusability = if (bounds != null) ViewGroup.FOCUS_AFTER_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
    }

    private fun showTools(accountId: String) {
        if (tools?.first == accountId) return
        closeTools()
        val view = runtime.webViewPool.createCockpitWebView(this, accountId)
        toolsFrame.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        tools = accountId to view
    }

    private fun closeTools() {
        tools?.let { (id, view) -> runtime.webViewPool.releaseCockpitWebView(id, view) }
        tools = null
    }

    /** Same backgrounds as desktop/src/renderer/styles/base.css. */
    private fun paintBars(isLight: Boolean) {
        root.setBackgroundColor(if (isLight) 0xFFFCFAFA.toInt() else 0xFF191516.toInt())
        val style = if (isLight) SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT) else SystemBarStyle.dark(Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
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
        closeTools()
        runtime.onScanTransfer = null
        runtime.webViewPool.detachHostContainer()
        root.removeView(shell)
        runtime.attachShellTo(null)
        super.onDestroy()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private companion object {
        const val OFFSCREEN = -10_000f
    }
}
