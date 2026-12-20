package com.kyaramanager.mobile

import android.app.Application
import com.kyaramanager.mobile.core.AccountSnapshot
import com.kyaramanager.mobile.core.MobileAutoTradeStatus
import com.kyaramanager.mobile.core.MobilePrefs
import com.kyaramanager.mobile.core.UpdateInfo

data class MobileUiState(
    val selectedAccountId: String = "acc-1",
    val snapshots: List<AccountSnapshot> = emptyList(),
    val prefs: MobilePrefs = MobilePrefs(),
    val autoTradeStatus: MobileAutoTradeStatus = MobileAutoTradeStatus(),
    val serviceRunning: Boolean = false,
    val ignoringBatteryOptimizations: Boolean = true,
    val hasNotificationPermission: Boolean = true,
    val updateInfo: UpdateInfo? = null,
    val checkingUpdate: Boolean = false,
    val downloadProgress: Int? = null,
    val statusBanner: String? = null,
    val settingsRevision: Int = 0
)

class KyaraApp : Application() {
    lateinit var runtime: KyaraRuntime
        private set

    override fun onCreate() {
        super.onCreate()
        runtime = KyaraRuntime(applicationContext)
    }
}
