package com.kyaramanager.mobile.core

enum class AccountMode(val wire: String) {
    SILENT("silent"),
    HYBRID("hybrid"),
    MANUAL("manual");

    companion object {
        fun fromWire(value: String?): AccountMode =
            entries.firstOrNull { it.wire.equals(value, ignoreCase = true) } ?: SILENT
    }
}

data class AccountRecord(
    val id: String,
    val name: String,
    val mode: AccountMode = AccountMode.SILENT,
    val createdAt: Long = System.currentTimeMillis()
)

data class AccountSummaryStats(
    val chakra: Int = 0,
    val boostersCount: Int = 0,
    val boostersMax: Int = 10,
    val bonusPacks: Int = 0,
    val marketActive: Int = 0,
    val marketMax: Int = 10,
    val pity: Int = 0,
    val ownedCount: Int = 0,
    val totalCatalog: Int = 0,
    val pseudo: String? = null,
    val authenticated: Boolean = false,
    val isGuest: Boolean = false,
    val masterEnabled: Boolean = false,
    val lastAction: String = "",
    val lastCycleAt: Long = 0L
)

data class AccountSnapshot(
    val account: AccountRecord,
    val stats: AccountSummaryStats,
    val url: String = "https://kyara.games/",
    val loading: Boolean = false,
    val lastError: String? = null,
    val needsLogin: Boolean = true,
    val activeLoops: Int = 0
)

data class PullEntry(
    val accountId: String,
    val accountName: String,
    val characterId: Int,
    val name: String,
    val rarity: String,
    val series: String,
    val packName: String,
    val medianPrice: Int,
    val isNew: Boolean,
    val image: String?,
    val pulledAt: Long,
    val pullId: String? = null,
    val pullFingerprint: String? = null,
    val occurrenceIndex: Int = 0,
    val isManual: Boolean = false
)

data class JournalEntry(
    val id: String,
    val accountId: String,
    val accountName: String,
    val at: Long,
    val kind: String,
    val text: String,
    val detail: String = ""
)

data class DiscordConfig(
    val enabled: Boolean = false,
    val mode: String = "webhook",
    val webhookUrl: String = "",
    val relayUrl: String = "",
    val relayMemberKey: String = "",
    val displayName: String = "",
    val mentionUserId: String = "",
    val botUsername: String = "KyaraPal Mobile ✨",
    val rarities: List<String> = listOf("M", "L"),
    val onlyNewCards: Boolean = false,
    val largeImage: Boolean = false,
    val template: String = DEFAULT_DISCORD_TEMPLATE
) {
    companion object {
        const val DEFAULT_DISCORD_TEMPLATE =
            "✨ Coucou ! **{pseudo}** vient de drop une **{rarity}** : **{card}** ({series}) dans *{pack}* !"
    }
}

data class MobilePrefs(
    val selectedAccountId: String = "acc-1",
    val backgroundServiceEnabled: Boolean = false,
    val batteryEcoMode: Boolean = true,
    val keepWakeLock: Boolean = false,
    val localDropAlerts: Boolean = true,
    val localMarketAlerts: Boolean = false,
    val autoCheckUpdates: Boolean = true,
    val multiProfileSupported: Boolean = true,
    val dynamicColor: Boolean = false,
    val dynamicBackground: Boolean = true,
    val lightTheme: Boolean = false,
    /** Background cycle runs the shared TypeScript engine in QuickJS instead of NativeKyaraEngine (experimental). */
    val quickJsEngine: Boolean = false,
    val lastNotifiedUpdateVersion: String = ""
)

data class UpdateInfo(
    val hasUpdate: Boolean,
    val currentVersion: String,
    val latestVersion: String,
    val downloadUrl: String?,
    val releaseNotesUrl: String?,
    val apkSizeBytes: Long? = null,
    val releaseNotes: List<String> = emptyList(),
    val checkedAt: Long = System.currentTimeMillis()
)

data class ExtensionMigrationResult(
    val ok: Boolean,
    val error: String? = null,
    val settingsJson: String? = null,
    val pinnedCount: Int = 0,
    val wishlistCount: Int = 0
)
