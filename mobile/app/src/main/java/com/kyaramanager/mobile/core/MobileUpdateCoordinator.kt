package com.kyaramanager.mobile.core

import android.content.Context
import android.os.Handler
import com.kyaramanager.mobile.BuildConfig
import com.kyaramanager.mobile.MobileUiState
import com.kyaramanager.mobile.service.KyaraNotificationHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

class MobileUpdateCoordinator(
    private val appContext: Context,
    private val store: AccountStore,
    private val scope: CoroutineScope,
    private val mainHandler: Handler,
    private val uiState: MutableStateFlow<MobileUiState>
) {
    val updateChecker = UpdateChecker(BuildConfig.VERSION_NAME)
    val apkSelfUpdater = ApkSelfUpdater(appContext)
    @Volatile private var lastCheckAtMs = 0L

    fun maybeCheckPeriodic() {
        val now = System.currentTimeMillis()
        if (now - lastCheckAtMs < 4 * 3600_000L) return
        checkForUpdates(silent = true)
    }

    fun checkForUpdates(silent: Boolean = false) {
        lastCheckAtMs = System.currentTimeMillis()
        scope.launch {
            val info = updateChecker.checkForUpdate()
            if (info.hasUpdate && info.latestVersion != store.getPrefs().lastNotifiedUpdateVersion) {
                store.updatePrefs { it.copy(lastNotifiedUpdateVersion = info.latestVersion) }
                KyaraNotificationHelper.notifyUpdateAvailable(appContext, info)
            }
            mainHandler.post {
                val msg = if (!info.hasUpdate && !silent) "KyaraPal Mobile est à jour (v${BuildConfig.VERSION_NAME})." else uiState.value.statusBanner
                uiState.value = uiState.value.copy(
                    updateInfo = info,
                    dismissedUpdateVersion = if (!silent && info.hasUpdate) null else uiState.value.dismissedUpdateVersion,
                    statusBanner = msg
                )
            }
        }
    }

    fun downloadAndInstall() {
        val upd = uiState.value.updateInfo ?: return
        val dlUrl = upd.downloadUrl ?: return
        if (uiState.value.downloadProgress != null) return

        uiState.value = uiState.value.copy(downloadProgress = 0)
        scope.launch {
            val res = apkSelfUpdater.downloadApk(dlUrl, upd.apkSizeBytes) { pct ->
                mainHandler.post { uiState.value = uiState.value.copy(downloadProgress = pct) }
            }
            mainHandler.post {
                uiState.value = uiState.value.copy(downloadProgress = null)
                res.onSuccess { file ->
                    when (val outcome = apkSelfUpdater.triggerInstall(file)) {
                        ApkSelfUpdater.InstallOutcome.LaunchedInstaller -> Unit
                        ApkSelfUpdater.InstallOutcome.NeedsUnknownSourcesPermission -> {
                            uiState.value = uiState.value.copy(statusBanner = "Autorisez « Sources inconnues » pour KyaraPal puis réessayez.")
                        }
                        is ApkSelfUpdater.InstallOutcome.Failed -> {
                            uiState.value = uiState.value.copy(statusBanner = outcome.reason)
                        }
                    }
                }.onFailure { err ->
                    uiState.value = uiState.value.copy(statusBanner = err.message ?: "Téléchargement impossible.")
                }
            }
        }
    }

    fun dismissPopup() {
        uiState.value = uiState.value.copy(dismissedUpdateVersion = uiState.value.updateInfo?.latestVersion)
    }

    fun reopenPopup() {
        uiState.value = uiState.value.copy(dismissedUpdateVersion = null)
    }
}
