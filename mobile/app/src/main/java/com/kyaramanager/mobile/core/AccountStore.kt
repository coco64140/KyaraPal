package com.kyaramanager.mobile.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

typealias StorageChangesMap = Map<String, Pair<Any?, Any?>>
typealias StorageChangeListener = (accountId: String, area: String, changes: StorageChangesMap) -> Unit

class AccountStore(
    private val baseDir: File,
    private val asyncLocalPersist: Boolean = false
) {
    val rootDir: File get() = baseDir
    private val persistExecutor by lazy {
        Executors.newSingleThreadExecutor { r -> Thread(r, "km-store-io").apply { isDaemon = true } }
    }
    private val lock = Any()
    private val accountsFile = File(baseDir, "accounts.json")
    private val prefsFile = File(baseDir, "mobile-prefs.json")
    private val discordFile = File(baseDir, "discord.json")
    private val accountsDir = File(baseDir, "accounts")

    private val accounts = mutableListOf<AccountRecord>()
    private var prefs = MobilePrefs()
    private var discord = DiscordConfig()
    private val localCache = mutableMapOf<String, JSONObject>()
    private val sessionCache = mutableMapOf<String, JSONObject>()
    private val listeners = CopyOnWriteArraySet<StorageChangeListener>()

    init {
        baseDir.mkdirs()
        accountsDir.mkdirs()
        load()
    }

    fun addStorageListener(listener: StorageChangeListener): () -> Unit {
        listeners.add(listener)
        return { listeners.remove(listener) }
    }

    private fun load() = synchronized(lock) {
        val rawAcc = readJsonArray(accountsFile)
        accounts.clear()
        if (rawAcc != null && rawAcc.length() > 0) {
            for (i in 0 until rawAcc.length()) {
                val obj = rawAcc.optJSONObject(i) ?: continue
                val id = obj.optString("id").trim()
                if (id.isNotEmpty()) {
                    accounts.add(
                        AccountRecord(
                            id = id,
                            name = obj.optString("name").ifBlank { "Compte Kyara" },
                            mode = AccountMode.fromWire(obj.optString("mode")),
                            createdAt = obj.optLong("createdAt", System.currentTimeMillis())
                        )
                    )
                }
            }
        }
        if (accounts.isEmpty()) {
            accounts.add(AccountRecord(id = "acc-1", name = "Compte principal", mode = AccountMode.SILENT))
            persistAccountsLocked()
            seedDefaultSettingsLocked("acc-1")
        }

        readJsonObject(prefsFile)?.let { obj ->
            prefs = MobilePrefs(
                selectedAccountId = obj.optString("selectedAccountId").ifBlank { accounts.first().id },
                backgroundServiceEnabled = obj.optBoolean("backgroundServiceEnabled", false),
                batteryEcoMode = obj.optBoolean("batteryEcoMode", true),
                keepWakeLock = obj.optBoolean("keepWakeLock", false),
                localDropAlerts = obj.optBoolean("localDropAlerts", true),
                localMarketAlerts = obj.optBoolean("localMarketAlerts", false),
                autoCheckUpdates = obj.optBoolean("autoCheckUpdates", true),
                multiProfileSupported = obj.optBoolean("multiProfileSupported", true),
                dynamicColor = obj.optBoolean("dynamicColor", false),
                dynamicBackground = obj.optBoolean("dynamicBackground", true),
                lightTheme = obj.optBoolean("lightTheme", false),
                quickJsEngine = obj.optBoolean("quickJsEngine", false),
                lastNotifiedUpdateVersion = obj.optString("lastNotifiedUpdateVersion", "")
            )
        }
        if (accounts.none { it.id == prefs.selectedAccountId }) {
            prefs = prefs.copy(selectedAccountId = accounts.first().id)
            persistPrefsLocked()
        }

        readJsonObject(discordFile)?.let { obj ->
            discord = DiscordDropNotifier.normalizeConfig(ExtensionMigration.discordFromJson(obj))
        }
    }

    fun getAccounts(): List<AccountRecord> = synchronized(lock) { accounts.toList() }
    fun getAccount(id: String): AccountRecord? = synchronized(lock) { accounts.firstOrNull { it.id == id } }
    fun getPrefs(): MobilePrefs = synchronized(lock) { prefs }

    fun updatePrefs(transform: (MobilePrefs) -> MobilePrefs): MobilePrefs = synchronized(lock) {
        val updated = transform(prefs)
        val validSel = if (accounts.any { it.id == updated.selectedAccountId }) updated.selectedAccountId else accounts.first().id
        prefs = updated.copy(selectedAccountId = validSel)
        persistPrefsLocked()
        prefs
    }

    fun getDiscordConfig(): DiscordConfig = synchronized(lock) { discord }

    fun updateDiscordConfig(cfg: DiscordConfig): DiscordConfig = synchronized(lock) {
        discord = DiscordDropNotifier.normalizeConfig(cfg)
        atomicWriteText(discordFile, ExtensionMigration.discordToJson(discord).toString(2))
        discord
    }

    fun createAccount(name: String, mode: AccountMode = AccountMode.SILENT): AccountRecord = synchronized(lock) {
        val label = name.trim().ifBlank { "Compte ${accounts.size + 1}" }
        val acc = AccountRecord(
            id = "acc-${UUID.randomUUID().toString().take(8)}",
            name = label,
            mode = mode,
            createdAt = System.currentTimeMillis()
        )
        accounts.add(acc)
        seedDefaultSettingsLocked(acc.id)
        prefs = prefs.copy(selectedAccountId = acc.id)
        persistAccountsLocked()
        persistPrefsLocked()
        acc
    }

    fun updateAccount(id: String, name: String? = null, mode: AccountMode? = null): AccountRecord? = synchronized(lock) {
        val idx = accounts.indexOfFirst { it.id == id }
        if (idx < 0) return null
        val cur = accounts[idx]
        val updated = cur.copy(
            name = name?.trim()?.takeIf { it.isNotEmpty() } ?: cur.name,
            mode = mode ?: cur.mode
        )
        accounts[idx] = updated
        persistAccountsLocked()
        updated
    }

    fun deleteAccount(id: String): Boolean = synchronized(lock) {
        if (accounts.size <= 1) return false
        val removed = accounts.removeAll { it.id == id }
        if (!removed) return false
        localCache.remove(id)
        sessionCache.remove(id)
        File(accountsDir, id).deleteRecursively()
        if (prefs.selectedAccountId == id) {
            prefs = prefs.copy(selectedAccountId = accounts.first().id)
            persistPrefsLocked()
        }
        persistAccountsLocked()
        true
    }

    fun storageGet(accountId: String, area: String, keysSpec: Any?): JSONObject {
        val result = JSONObject()
        val areaMap = synchronized(lock) { getAreaLocked(accountId, area) }
        when (keysSpec) {
            null, JSONObject.NULL -> {
                synchronized(lock) {
                    val it = areaMap.keys()
                    while (it.hasNext()) {
                        val k = it.next()
                        result.put(k, cloneJsonValue(areaMap.opt(k)))
                    }
                }
            }
            is String -> {
                synchronized(lock) {
                    if (areaMap.has(keysSpec)) {
                        result.put(keysSpec, cloneJsonValue(areaMap.opt(keysSpec)))
                    }
                }
            }
            is JSONArray -> {
                synchronized(lock) {
                    for (i in 0 until keysSpec.length()) {
                        val k = keysSpec.optString(i)
                        if (k.isNotEmpty() && areaMap.has(k)) {
                            result.put(k, cloneJsonValue(areaMap.opt(k)))
                        }
                    }
                }
            }
            is Collection<*> -> {
                synchronized(lock) {
                    for (rawK in keysSpec) {
                        val k = rawK?.toString() ?: continue
                        if (areaMap.has(k)) {
                            result.put(k, cloneJsonValue(areaMap.opt(k)))
                        }
                    }
                }
            }
            is JSONObject -> {
                synchronized(lock) {
                    val it = keysSpec.keys()
                    while (it.hasNext()) {
                        val k = it.next()
                        val v = if (areaMap.has(k)) areaMap.opt(k) else keysSpec.opt(k)
                        result.put(k, cloneJsonValue(v))
                    }
                }
            }
        }
        return result
    }

    fun storageSet(accountId: String, area: String, items: JSONObject): StorageChangesMap {
        val changes = linkedMapOf<String, Pair<Any?, Any?>>()
        synchronized(lock) {
            val map = getAreaLocked(accountId, area)
            val keys = items.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val rawNew = items.opt(k)
                if (rawNew == null || rawNew === JSONObject.NULL) continue
                val oldVal = if (map.has(k)) map.opt(k) else null
                val newVal = cloneJsonValue(rawNew)
                val oldSerialized = oldVal?.toString()
                val newSerialized = newVal?.toString()
                if (oldSerialized != newSerialized) {
                    map.put(k, newVal)
                    changes[k] = Pair(cloneJsonValue(oldVal), cloneJsonValue(newVal))
                }
            }
            if (changes.isNotEmpty() && area == "local") {
                persistLocalLocked(accountId, map)
            }
        }
        if (changes.isNotEmpty()) {
            emitChanges(accountId, area, changes)
        }
        return changes
    }

    fun storageRemove(accountId: String, area: String, keysSpec: Any?): StorageChangesMap {
        val keys = when (keysSpec) {
            is String -> listOf(keysSpec)
            is JSONArray -> (0 until keysSpec.length()).mapNotNull { keysSpec.optString(it).takeIf { s -> s.isNotEmpty() } }
            is Collection<*> -> keysSpec.mapNotNull { it?.toString() }
            else -> emptyList()
        }
        val changes = linkedMapOf<String, Pair<Any?, Any?>>()
        synchronized(lock) {
            val map = getAreaLocked(accountId, area)
            for (k in keys) {
                if (map.has(k)) {
                    val oldVal = cloneJsonValue(map.opt(k))
                    map.remove(k)
                    changes[k] = Pair(oldVal, null)
                }
            }
            if (changes.isNotEmpty() && area == "local") {
                persistLocalLocked(accountId, map)
            }
        }
        if (changes.isNotEmpty()) {
            emitChanges(accountId, area, changes)
        }
        return changes
    }

    fun readSummaryStats(accountId: String): AccountSummaryStats = synchronized(lock) {
        AccountSnapshotReader.readSummaryStats(getAreaLocked(accountId, "local"))
    }

    fun readPulls(accountId: String, accountName: String): List<PullEntry> = synchronized(lock) {
        AccountSnapshotReader.readPulls(getAreaLocked(accountId, "local"), accountId, accountName)
    }

    fun readJournal(accountId: String, accountName: String): List<JournalEntry> = synchronized(lock) {
        AccountSnapshotReader.readJournal(getAreaLocked(accountId, "local"), accountId, accountName)
    }

    fun importExtensionMigration(accountId: String, rawJson: String): ExtensionMigrationResult {
        val (result, bundle, _) = ExtensionMigration.parseAndPrepare(rawJson)
        if (result.ok && bundle != null) {
            storageSet(accountId, "local", bundle)
        }
        return result
    }

    fun exportAccountMigrationJson(accountId: String): String = synchronized(lock) {
        ExtensionMigration.exportBundle(getAreaLocked(accountId, "local"))
    }

    fun importMobileTransferBundle(bundle: MobileTransferBundle): MobileTransferImportResult {
        val existing = getAccounts()
        var pinnedTotal = 0
        var wishlistTotal = 0
        bundle.accounts.forEachIndexed { idx, acc ->
            val target = if (idx < existing.size) {
                updateAccount(existing[idx].id, name = acc.name, mode = acc.mode) ?: existing[idx]
            } else {
                createAccount(acc.name, acc.mode)
            }
            val curSettings = storageGet(target.id, "local", "settings").optJSONObject("settings") ?: JSONObject()
            val merged = JSONObject(acc.settings.toString()).apply {
                put("masterEnabled", curSettings.optBoolean("masterEnabled", false))
            }
            val patch = JSONObject().put("settings", merged)
            if (acc.pinnedCards.isNotEmpty()) {
                patch.put("kmPinnedCards", JSONArray(acc.pinnedCards))
                pinnedTotal += acc.pinnedCards.size
            }
            if (acc.wishlist.length() > 0) {
                patch.put("kmWishlist", acc.wishlist)
                wishlistTotal += acc.wishlist.length()
            }
            storageSet(target.id, "local", patch)
        }
        getAccounts().firstOrNull()?.id?.let { firstId ->
            updatePrefs { it.copy(selectedAccountId = firstId) }
        }
        val discordOk = bundle.discord?.let { updateDiscordConfig(it); true } ?: false
        return MobileTransferImportResult(
            ok = true,
            accountsImported = bundle.accounts.size,
            pinnedCount = pinnedTotal,
            wishlistCount = wishlistTotal,
            discordImported = discordOk
        )
    }

    private fun getAreaLocked(accountId: String, area: String): JSONObject {
        if (area == "session") {
            return sessionCache.getOrPut(accountId) { JSONObject() }
        }
        return localCache.getOrPut(accountId) {
            val file = File(File(accountsDir, accountId), "local.json")
            readJsonObject(file) ?: JSONObject()
        }
    }

    private fun seedDefaultSettingsLocked(accountId: String) {
        val map = getAreaLocked(accountId, "local")
        if (!map.has("settings")) {
            map.put("settings", JSONObject().apply { put("masterEnabled", false) })
            persistLocalLocked(accountId, map)
        }
    }

    private fun emitChanges(accountId: String, area: String, changes: StorageChangesMap) {
        for (listener in listeners) {
            try {
                listener(accountId, area, changes)
            } catch (_: Exception) {
            }
        }
    }

    private fun persistAccountsLocked() {
        val arr = JSONArray()
        for (acc in accounts) {
            arr.put(JSONObject().apply {
                put("id", acc.id)
                put("name", acc.name)
                put("mode", acc.mode.wire)
                put("createdAt", acc.createdAt)
            })
        }
        atomicWriteText(accountsFile, arr.toString(2))
    }

    private fun persistPrefsLocked() {
        val obj = JSONObject().apply {
            put("selectedAccountId", prefs.selectedAccountId)
            put("backgroundServiceEnabled", prefs.backgroundServiceEnabled)
            put("batteryEcoMode", prefs.batteryEcoMode)
            put("keepWakeLock", prefs.keepWakeLock)
            put("localDropAlerts", prefs.localDropAlerts)
            put("localMarketAlerts", prefs.localMarketAlerts)
            put("autoCheckUpdates", prefs.autoCheckUpdates)
            put("multiProfileSupported", prefs.multiProfileSupported)
            put("dynamicColor", prefs.dynamicColor)
            put("dynamicBackground", prefs.dynamicBackground)
            put("lightTheme", prefs.lightTheme)
            put("quickJsEngine", prefs.quickJsEngine)
            put("lastNotifiedUpdateVersion", prefs.lastNotifiedUpdateVersion)
        }
        atomicWriteText(prefsFile, obj.toString(2))
    }

    private fun persistLocalLocked(accountId: String, map: JSONObject) {
        val file = File(File(accountsDir, accountId), "local.json")
        val payload = map.toString()
        if (asyncLocalPersist) {
            persistExecutor.execute { atomicWriteText(file, payload) }
        } else {
            atomicWriteText(file, payload)
        }
    }

    companion object {
        fun cloneJsonValue(v: Any?): Any? = when (v) {
            null, JSONObject.NULL -> null
            is JSONObject -> JSONObject(v.toString())
            is JSONArray -> JSONArray(v.toString())
            else -> v
        }

        private fun readJsonObject(file: File): JSONObject? = try {
            if (!file.exists()) null else JSONObject(file.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            null
        }

        private fun readJsonArray(file: File): JSONArray? = try {
            if (!file.exists()) null else JSONArray(file.readText(Charsets.UTF_8))
        } catch (_: Exception) {
            null
        }

        fun atomicWriteText(target: File, content: String) {
            target.parentFile?.mkdirs()
            val tmp = File(target.parentFile, "${target.name}.tmp")
            tmp.writeText(content, Charsets.UTF_8)
            if (!tmp.renameTo(target)) {
                target.writeText(content, Charsets.UTF_8)
                tmp.delete()
            }
        }
    }
}
