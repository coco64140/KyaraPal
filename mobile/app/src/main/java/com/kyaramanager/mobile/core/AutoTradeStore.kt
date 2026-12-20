package com.kyaramanager.mobile.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.max
import kotlin.math.min

data class MobileAutoTradeConfig(
    val enabled: Boolean = false,
    val allowGifts: Boolean = true,
    val protectSisterDuplicates: Boolean = true,
    val priorityAccountId: String? = null,
    val safeGiftLimit48h: Int = 2800,
    val minCounterChakra: Int = 1,
    val maxTradesPerCycle: Int = 6,
    val rarities: List<String> = listOf("C", "U", "R", "E", "L", "M")
)

data class MobileGiftLedgerEntry(
    val fromAccountId: String,
    val toAccountId: String,
    val netGiftValue: Int,
    val ts: Long
)

data class MobileTradeHistoryEntry(
    val id: String,
    val ts: Long,
    val kind: String, // "swap" | "gift"
    val fromAccountId: String,
    val fromAccountName: String,
    val toAccountId: String,
    val toAccountName: String,
    val cardId: Int,
    val cardName: String,
    val cardRarity: String,
    val cardImage: String? = null,
    val receivedCardId: Int? = null,
    val receivedCardName: String? = null,
    val receivedCardRarity: String? = null,
    val estimatedValue: Int = 0,
    val counterChakra: Int = 0,
    val netGiftValue: Int = 0
)

data class MobileAutoTradeStatus(
    val running: Boolean = false,
    val lastRunAt: Long? = null,
    val lastMessage: String = "En attente d'activation",
    val quotaUsed48h: Int = 0,
    val quotaLimit48h: Int = 2800,
    val pendingSwaps: Int = 0,
    val pendingGifts: Int = 0,
    val deferredByQuota: Int = 0,
    val cardsTransferredTotal: Int = 0,
    val cardsTransferred24h: Int = 0,
    val valueExchangedTotal: Int = 0,
    val rarityCounts: Map<String, Int> = emptyMap(),
    val nextQuotaFreeAt: Long? = null,
    val protectedDuplicateCount: Int = 0,
    val recentHistory: List<MobileTradeHistoryEntry> = emptyList()
)

/** Saved as is, and read by the shell: same fields as desktop/src/shared/types.ts. */
fun MobileAutoTradeConfig.toJson(): JSONObject = JSONObject()
    .put("enabled", enabled)
    .put("allowGifts", allowGifts)
    .put("protectSisterDuplicates", protectSisterDuplicates)
    .put("priorityAccountId", priorityAccountId ?: "")
    .put("safeGiftLimit48h", safeGiftLimit48h)
    .put("minCounterChakra", minCounterChakra)
    .put("maxTradesPerCycle", maxTradesPerCycle)
    .put("rarities", JSONArray(rarities))

fun MobileTradeHistoryEntry.toJson(): JSONObject = JSONObject()
    .put("id", id)
    .put("ts", ts)
    .put("kind", kind)
    .put("fromAccountId", fromAccountId)
    .put("fromAccountName", fromAccountName)
    .put("toAccountId", toAccountId)
    .put("toAccountName", toAccountName)
    .put("cardId", cardId)
    .put("cardName", cardName)
    .put("cardRarity", cardRarity)
    .put("cardImage", cardImage ?: "")
    .put("receivedCardId", receivedCardId ?: 0)
    .put("receivedCardName", receivedCardName ?: "")
    .put("receivedCardRarity", receivedCardRarity ?: "")
    .put("estimatedValue", estimatedValue)
    .put("counterChakra", counterChakra)
    .put("netGiftValue", netGiftValue)

fun MobileAutoTradeStatus.toJson(): JSONObject = JSONObject()
    .put("running", running)
    .put("lastRunAt", lastRunAt ?: JSONObject.NULL)
    .put("lastMessage", lastMessage)
    .put("quotaUsed48h", quotaUsed48h)
    .put("quotaLimit48h", quotaLimit48h)
    .put("pendingSwaps", pendingSwaps)
    .put("pendingGifts", pendingGifts)
    .put("deferredByQuota", deferredByQuota)
    .put("completedTotal", cardsTransferredTotal)
    .put("cardsTransferredTotal", cardsTransferredTotal)
    .put("cardsTransferred24h", cardsTransferred24h)
    .put("valueExchangedTotal", valueExchangedTotal)
    .put("rarityCounts", JSONObject(rarityCounts))
    .put("nextQuotaFreeAt", nextQuotaFreeAt ?: JSONObject.NULL)
    .put("protectedDuplicateCount", protectedDuplicateCount)
    .put("recentHistory", JSONArray(recentHistory.map { it.toJson() }))

class AutoTradeStore(private val baseDir: File) {
    private val lock = Any()
    private val configFile = File(baseDir, "auto-trade-config.json")
    private val ledgerFile = File(baseDir, "gift-ledger.json")
    private val historyFile = File(baseDir, "trade-history.json")

    private var config = MobileAutoTradeConfig()
    private val ledger = mutableListOf<MobileGiftLedgerEntry>()
    private val history = mutableListOf<MobileTradeHistoryEntry>()

    init {
        baseDir.mkdirs()
        load()
    }

    private fun load() = synchronized(lock) {
        runCatching {
            if (configFile.exists()) {
                val obj = JSONObject(configFile.readText(Charsets.UTF_8))
                val rArr = obj.optJSONArray("rarities")
                val rarities = if (rArr != null && rArr.length() > 0) {
                    (0 until rArr.length()).map { rArr.optString(it).uppercase() }.filter { it in VALID_RARITIES }.distinct()
                } else VALID_RARITIES
                config = MobileAutoTradeConfig(
                    enabled = obj.optBoolean("enabled", false),
                    allowGifts = obj.optBoolean("allowGifts", true),
                    protectSisterDuplicates = obj.optBoolean("protectSisterDuplicates", true),
                    priorityAccountId = obj.optString("priorityAccountId").trim().ifBlank { null },
                    safeGiftLimit48h = obj.optInt("safeGiftLimit48h", 2800).coerceIn(100, 3000),
                    minCounterChakra = obj.optInt("minCounterChakra", 1).coerceAtLeast(1),
                    maxTradesPerCycle = obj.optInt("maxTradesPerCycle", 6).coerceIn(1, 15),
                    rarities = rarities.ifEmpty { VALID_RARITIES }
                )
            }
        }
        val cutoff = System.currentTimeMillis() - GIFT_WINDOW_MS
        runCatching {
            if (ledgerFile.exists()) {
                val arr = JSONArray(ledgerFile.readText(Charsets.UTF_8))
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val ts = o.optLong("ts", 0L)
                    if (ts > cutoff) {
                        ledger.add(
                            MobileGiftLedgerEntry(
                                fromAccountId = o.optString("fromAccountId"),
                                toAccountId = o.optString("toAccountId"),
                                netGiftValue = max(0, o.optInt("netGiftValue", 0)),
                                ts = ts
                            )
                        )
                    }
                }
            }
        }
        runCatching {
            if (historyFile.exists()) {
                val arr = JSONArray(historyFile.readText(Charsets.UTF_8))
                for (i in 0 until min(MAX_HISTORY, arr.length())) {
                    val o = arr.optJSONObject(i) ?: continue
                    val id = o.optString("id")
                    if (id.isBlank()) continue
                    history.add(
                        MobileTradeHistoryEntry(
                            id = id,
                            ts = o.optLong("ts", 0L),
                            kind = o.optString("kind", "gift"),
                            fromAccountId = o.optString("fromAccountId"),
                            fromAccountName = o.optString("fromAccountName"),
                            toAccountId = o.optString("toAccountId"),
                            toAccountName = o.optString("toAccountName"),
                            cardId = o.optInt("cardId", 0),
                            cardName = o.optString("cardName"),
                            cardRarity = o.optString("cardRarity", "C"),
                            cardImage = o.optString("cardImage").ifBlank { null },
                            receivedCardId = o.optInt("receivedCardId", 0).takeIf { it > 0 },
                            receivedCardName = o.optString("receivedCardName").ifBlank { null },
                            receivedCardRarity = o.optString("receivedCardRarity").ifBlank { null },
                            estimatedValue = o.optInt("estimatedValue", 0),
                            counterChakra = o.optInt("counterChakra", 0),
                            netGiftValue = o.optInt("netGiftValue", 0)
                        )
                    )
                }
            }
        }
    }

    fun getConfig(): MobileAutoTradeConfig = synchronized(lock) { config }

    fun updateConfig(transform: (MobileAutoTradeConfig) -> MobileAutoTradeConfig): MobileAutoTradeConfig = synchronized(lock) {
        val raw = transform(config)
        config = raw.copy(
            priorityAccountId = raw.priorityAccountId?.trim()?.ifBlank { null },
            safeGiftLimit48h = raw.safeGiftLimit48h.coerceIn(100, 3000),
            minCounterChakra = raw.minCounterChakra.coerceAtLeast(1),
            maxTradesPerCycle = raw.maxTradesPerCycle.coerceIn(1, 15),
            rarities = raw.rarities.map { it.uppercase() }.filter { it in VALID_RARITIES }.distinct().ifEmpty { VALID_RARITIES }
        )
        AccountStore.atomicWriteText(configFile, config.toJson().toString())
        config
    }

    fun getLedger(nowMs: Long = System.currentTimeMillis()): List<MobileGiftLedgerEntry> = synchronized(lock) {
        val cutoff = nowMs - GIFT_WINDOW_MS
        ledger.removeAll { it.ts <= cutoff }
        ledger.toList()
    }

    fun appendGiftLedger(entry: MobileGiftLedgerEntry) = synchronized(lock) {
        val cutoff = entry.ts - GIFT_WINDOW_MS
        ledger.removeAll { it.ts <= cutoff }
        ledger.add(entry)
        val arr = JSONArray()
        for (e in ledger) {
            arr.put(
                JSONObject()
                    .put("fromAccountId", e.fromAccountId)
                    .put("toAccountId", e.toAccountId)
                    .put("netGiftValue", e.netGiftValue)
                    .put("ts", e.ts)
            )
        }
        AccountStore.atomicWriteText(ledgerFile, arr.toString())
    }

    fun getHistory(): List<MobileTradeHistoryEntry> = synchronized(lock) { history.toList() }

    fun prependHistory(entry: MobileTradeHistoryEntry) = synchronized(lock) {
        history.add(0, entry)
        while (history.size > MAX_HISTORY) history.removeAt(history.lastIndex)
        val arr = JSONArray()
        for (h in history) arr.put(h.toJson())
        AccountStore.atomicWriteText(historyFile, arr.toString())
    }

    companion object {
        const val GIFT_WINDOW_MS = 48L * 60L * 60L * 1000L
        const val DAY_MS = 24L * 60L * 60L * 1000L
        private const val MAX_HISTORY = 300
        private val VALID_RARITIES = listOf("C", "U", "R", "E", "L", "M")
    }
}
