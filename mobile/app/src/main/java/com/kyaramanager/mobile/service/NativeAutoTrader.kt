package com.kyaramanager.mobile.service

import com.kyaramanager.mobile.core.AccountMode
import com.kyaramanager.mobile.core.AccountRecord
import com.kyaramanager.mobile.core.AccountStore
import com.kyaramanager.mobile.core.AutoTradeStore
import com.kyaramanager.mobile.core.MobileAutoTradeConfig
import com.kyaramanager.mobile.core.MobileAutoTradeStatus
import com.kyaramanager.mobile.core.MobileGiftLedgerEntry
import com.kyaramanager.mobile.core.MobileTradeHistoryEntry
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

class NativeAutoTrader(
    private val store: AccountStore,
    private val autoTradeStore: AutoTradeStore,
    private val nowProvider: () -> Long = { System.currentTimeMillis() },
    private val httpClient: OkHttpClient = defaultClient()
) {
    private val running = AtomicBoolean(false)
    @Volatile private var lastRunAt: Long? = null
    @Volatile private var lastMessage: String = "En attente d'activation"
    @Volatile private var lastShieldSig: String = ""
    @Volatile private var protectedDuplicateCount: Int = 0

    fun getStatus(): MobileAutoTradeStatus {
        val now = nowProvider()
        val cfg = autoTradeStore.getConfig()
        val accounts = store.getAccounts()
        val catalog = loadCatalogCached()
        val states = buildStates(accounts, catalog)
        syncSisterShield(accounts, states, catalog, cfg)
        val ledger = autoTradeStore.getLedger(now)
        val history = autoTradeStore.getHistory()
        val plan = if (states.size >= 2 && catalog.isNotEmpty()) {
            NativeAutoTradePlanner.planTrades(states, catalog, collectPrices(accounts), ledger, cfg, now)
        } else {
            NativeTradePlan(emptyList(), emptyList(), 0, NativeAutoTradePlanner.rollingUsage(ledger, null, now), cfg.safeGiftLimit48h)
        }

        val rarityCounts = linkedMapOf<String, Int>()
        var cardsTotal = 0
        var cards24h = 0
        var valueTotal = 0
        val cutoff24h = now - AutoTradeStore.DAY_MS
        for (h in history) {
            val count = if (h.kind == "swap") 2 else 1
            cardsTotal += count
            if (h.ts >= cutoff24h) cards24h += count
            valueTotal += max(0, h.estimatedValue)
            rarityCounts[h.cardRarity] = (rarityCounts[h.cardRarity] ?: 0) + 1
            if (h.kind == "swap" && !h.receivedCardRarity.isNullOrBlank()) {
                rarityCounts[h.receivedCardRarity] = (rarityCounts[h.receivedCardRarity] ?: 0) + 1
            }
        }

        return MobileAutoTradeStatus(
            running = running.get(),
            lastRunAt = lastRunAt,
            lastMessage = lastMessage,
            quotaUsed48h = NativeAutoTradePlanner.rollingUsage(ledger, null, now),
            quotaLimit48h = plan.quotaLimit48h,
            pendingSwaps = plan.swaps.size,
            pendingGifts = plan.gifts.size,
            deferredByQuota = plan.deferredByQuota,
            cardsTransferredTotal = cardsTotal,
            cardsTransferred24h = cards24h,
            valueExchangedTotal = valueTotal,
            rarityCounts = rarityCounts,
            nextQuotaFreeAt = NativeAutoTradePlanner.nextQuotaFreeAt(ledger, now),
            protectedDuplicateCount = protectedDuplicateCount,
            recentHistory = history.take(40)
        )
    }

    fun runCycle(manual: Boolean = false): MobileAutoTradeStatus {
        if (!running.compareAndSet(false, true)) return getStatus()
        try {
            val cfg = autoTradeStore.getConfig()
            if (!manual && !cfg.enabled) return getStatus()
            // Automatic trades stop with the pilot; only a run the player starts goes on without it.
            val accounts = store.getAccounts().filter { manual || isPilotOn(it) }
            if (accounts.size < 2) {
                if (manual) lastMessage = "Ajoute au moins 2 comptes connectés pour échanger."
                return getStatus()
            }

            hydrateMissingStates(accounts)
            var catalog = loadCatalogCached()
            if (catalog.isEmpty()) catalog = fetchAndCacheCatalog(accounts.first().id)

            val now = nowProvider()
            val states = buildStates(accounts, catalog).filter { it.authObj != null && !it.userId.isNullOrBlank() && it.owned.isNotEmpty() }
            if (states.size < 2 || catalog.isEmpty()) {
                if (manual) lastMessage = "Synchronise tes 2 comptes dans Kyara pour activer les échanges."
                return getStatus()
            }

            lastRunAt = now
            val plan = NativeAutoTradePlanner.planTrades(states, catalog, collectPrices(accounts), autoTradeStore.getLedger(now), cfg, now)
            val byId = states.associateBy { it.accountId }
            var doneCount = 0
            var lastError: String? = null
            val batch = (plan.swaps.map { it as Any } + plan.gifts.map { it as Any }).take(cfg.maxTradesPerCycle)

            for (item in batch) {
                if (item is NativePlannedSwap) {
                    val a = byId[item.accountAId] ?: continue
                    val b = byId[item.accountBId] ?: continue
                    val err = executeSwap(a, b, item)
                    if (err == null) {
                        doneCount++
                        recordSwap(a, b, item)
                    } else {
                        lastError = err
                    }
                } else if (item is NativePlannedGift) {
                    val from = byId[item.fromAccountId] ?: continue
                    val to = byId[item.toAccountId] ?: continue
                    val err = executeGift(from, to, item)
                    if (err == null) {
                        doneCount++
                        recordGift(from, to, item)
                    } else {
                        lastError = err
                        if (isQuotaErr(err)) break
                    }
                }
            }

            lastMessage = when {
                doneCount > 0 -> {
                    refreshTouchedAccounts(accounts)
                    "$doneCount échange(s) exécuté(s) avec succès."
                }
                !lastError.isNullOrBlank() -> "Interrompu : $lastError"
                plan.deferredByQuota > 0 -> "${plan.deferredByQuota} don(s) en attente (plafond 48h)."
                else -> "Aucun doublon échangeable pour l'instant."
            }
            return getStatus()
        } finally {
            running.set(false)
        }
    }

    private fun recordSwap(a: NativeAccountTradeState, b: NativeAccountTradeState, item: NativePlannedSwap) {
        val ts = nowProvider()
        autoTradeStore.prependHistory(
            MobileTradeHistoryEntry(
                id = "tr-$ts-${UUID.randomUUID().toString().take(4)}",
                ts = ts,
                kind = "swap",
                fromAccountId = a.accountId,
                fromAccountName = a.accountName,
                toAccountId = b.accountId,
                toAccountName = b.accountName,
                cardId = item.giveCardId,
                cardName = item.giveCardName,
                cardRarity = item.rarity,
                cardImage = item.image,
                receivedCardId = item.receiveCardId,
                receivedCardName = item.receiveCardName,
                receivedCardRarity = item.rarity,
                estimatedValue = item.estimatedValueA + item.estimatedValueB
            )
        )
        val msg = "Échange 1-pour-1 : ${item.giveCardName} ⇄ ${item.receiveCardName}"
        NativeKyaraPlanner.appendJournal(store, a.accountId, "info", msg, ts)
        NativeKyaraPlanner.appendJournal(store, b.accountId, "info", msg, ts)
    }

    private fun recordGift(from: NativeAccountTradeState, to: NativeAccountTradeState, item: NativePlannedGift) {
        val ts = nowProvider()
        autoTradeStore.appendGiftLedger(MobileGiftLedgerEntry(from.accountId, to.accountId, item.netGiftValue, ts))
        autoTradeStore.prependHistory(
            MobileTradeHistoryEntry(
                id = "tr-$ts-${UUID.randomUUID().toString().take(4)}",
                ts = ts,
                kind = "gift",
                fromAccountId = from.accountId,
                fromAccountName = from.accountName,
                toAccountId = to.accountId,
                toAccountName = to.accountName,
                cardId = item.cardId,
                cardName = item.cardName,
                cardRarity = item.rarity,
                cardImage = item.image,
                estimatedValue = item.estimatedValue,
                counterChakra = item.counterChakra,
                netGiftValue = item.netGiftValue
            )
        )
        val msg = "Transfert inter-comptes : ${item.cardName} (${from.accountName} → ${to.accountName})"
        NativeKyaraPlanner.appendJournal(store, from.accountId, "info", msg, ts)
        NativeKyaraPlanner.appendJournal(store, to.accountId, "info", msg, ts)
    }

    private fun executeSwap(a: NativeAccountTradeState, b: NativeAccountTradeState, s: NativePlannedSwap): String? {
        val toId = s.accountBUserId ?: return "Destinataire introuvable"
        val body = JSONObject()
            .put("toUserId", toId)
            .put("give", JSONObject().put("cards", JSONArray().put(JSONObject().put("characterId", s.giveCardId).put("qty", 1))).put("chakra", 0))
            .put("want", JSONObject().put("cards", JSONArray().put(JSONObject().put("characterId", s.receiveCardId).put("qty", 1))).put("chakra", 0))
        val created = postJson(a.authObj, "/trades", body) ?: return "Échec création échange"
        val tradeId = created.optJSONObject("trade")?.optString("id")?.ifBlank { null }
            ?: created.optString("id").ifBlank { null }
            ?: return "Identifiant échange manquant"
        val accepted = postJson(b.authObj, "/trades/$tradeId/accept", JSONObject())
        if (accepted == null) {
            runCatching { postJson(a.authObj, "/trades/$tradeId/cancel", JSONObject()) }
            return "Échec acceptation échange"
        }
        return null
    }

    private fun executeGift(from: NativeAccountTradeState, to: NativeAccountTradeState, g: NativePlannedGift): String? {
        val toId = g.toUserId ?: return "Destinataire introuvable"
        val body = JSONObject()
            .put("toUserId", toId)
            .put("give", JSONObject().put("cards", JSONArray().put(JSONObject().put("characterId", g.cardId).put("qty", 1))).put("chakra", 0))
            .put("want", JSONObject().put("cards", JSONArray()).put("chakra", max(1, g.counterChakra)))
        val created = postJson(from.authObj, "/trades", body) ?: return "Échec création don (quota 48h ?)"
        val tradeId = created.optJSONObject("trade")?.optString("id")?.ifBlank { null }
            ?: created.optString("id").ifBlank { null }
            ?: return "Identifiant don manquant"
        val accepted = postJson(to.authObj, "/trades/$tradeId/accept", JSONObject())
        if (accepted == null) {
            runCatching { postJson(from.authObj, "/trades/$tradeId/cancel", JSONObject()) }
            return "Échec acceptation don"
        }
        return null
    }

    private fun syncSisterShield(
        accounts: List<AccountRecord>,
        states: List<NativeAccountTradeState>,
        catalog: List<NativeCatalogCard>,
        cfg: MobileAutoTradeConfig
    ) {
        val shield = if (cfg.protectSisterDuplicates && states.size >= 2) {
            NativeAutoTradePlanner.computeSisterNeededIds(states, cfg.rarities, catalog)
        } else {
            accounts.associate { it.id to emptyList() }
        }
        protectedDuplicateCount = shield.values.sumOf { it.size }
        val sig = shield.entries.sortedBy { it.key }.joinToString("|") { "${it.key}:${it.value.joinToString(",")}" }
        if (sig == lastShieldSig) return
        lastShieldSig = sig
        for ((accId, ids) in shield) {
            store.storageSet(accId, "local", JSONObject().put("kmSisterNeededIds", JSONArray(ids)))
        }
    }

    private fun hydrateMissingStates(accounts: List<AccountRecord>) {
        for (acc in accounts) {
            if (acc.mode == AccountMode.MANUAL) continue
            val raw = store.storageGet(acc.id, "local", listOf("kmNativeAuth", "kmOwnedIds"))
            val auth = raw.optJSONObject("kmNativeAuth") ?: continue
            val owned = raw.optJSONArray("kmOwnedIds")
            if (owned == null || owned.length() == 0) {
                getArray(auth, "/me/collection?lean=1")?.let { NativeKyaraEngine.syncOwnedFromCollection(store, acc.id, it) }
            }
        }
    }

    private fun refreshTouchedAccounts(accounts: List<AccountRecord>) {
        for (acc in accounts) {
            val auth = store.storageGet(acc.id, "local", "kmNativeAuth").optJSONObject("kmNativeAuth") ?: continue
            getArray(auth, "/me/collection?lean=1")?.let { NativeKyaraEngine.syncOwnedFromCollection(store, acc.id, it) }
        }
    }

    private fun loadCatalogCached(): List<NativeCatalogCard> {
        var bestArr: JSONArray? = null
        var bestAt = -1L
        for (acc in store.getAccounts()) {
            val c = store.storageGet(acc.id, "local", "kmCatalogCache").optJSONObject("kmCatalogCache") ?: continue
            val at = c.optLong("at", 0L)
            val arr = c.optJSONArray("list")
            if (arr != null && arr.length() > 0 && at > bestAt) {
                bestAt = at
                bestArr = arr
            }
        }
        val list = mutableListOf<NativeCatalogCard>()
        if (bestArr != null) {
            for (i in 0 until bestArr.length()) {
                val o = bestArr.optJSONObject(i) ?: continue
                val id = o.optInt("id", 0)
                if (id <= 0) continue
                list.add(
                    NativeCatalogCard(
                        id = id,
                        name = o.optString("name").ifBlank { "Carte #$id" },
                        series = o.optString("series", "Autre"),
                        rarity = o.optString("rarity", "C").uppercase(),
                        image = o.optString("image").ifBlank { null }
                    )
                )
            }
        }
        return list
    }

    private fun fetchAndCacheCatalog(accountId: String): List<NativeCatalogCard> {
        val arr = getArray(null, "/characters") ?: return emptyList()
        val slim = JSONArray()
        val out = mutableListOf<NativeCatalogCard>()
        for (i in 0 until arr.length()) {
            val c = arr.optJSONObject(i) ?: continue
            val id = c.optInt("id", 0)
            if (id <= 0) continue
            val img = c.optString("image").ifBlank { c.optString("imageUrl") }.takeIf { it.startsWith("https://") }
            val name = c.optString("name").ifBlank { "Carte #$id" }
            val series = c.optString("series", "")
            val rar = c.optString("rarity", "C").uppercase()
            slim.put(JSONObject().put("id", id).put("name", name).put("series", series).put("rarity", rar).apply {
                if (img != null) put("image", img)
            })
            out.add(NativeCatalogCard(id, name, series.ifBlank { "Autre" }, rar, img))
        }
        if (slim.length() > 0) {
            store.storageSet(accountId, "local", JSONObject().put("kmCatalogCache", JSONObject().put("at", nowProvider()).put("list", slim)))
        }
        return out
    }

    private fun collectPrices(accounts: List<AccountRecord>): Map<Int, Int> {
        val out = mutableMapOf<Int, Int>()
        for (acc in accounts) {
            val dups = store.storageGet(acc.id, "local", "kmDashboard").optJSONObject("kmDashboard")?.optJSONArray("duplicates") ?: continue
            for (i in 0 until dups.length()) {
                val d = dups.optJSONObject(i) ?: continue
                val cid = d.optInt("characterId", 0)
                val p = d.optDouble("median7d", d.optDouble("fairPrice", 0.0)).toInt()
                if (cid > 0 && p > 0 && !out.containsKey(cid)) out[cid] = p
            }
        }
        return out
    }

    private fun isPilotOn(acc: AccountRecord): Boolean =
        store.storageGet(acc.id, "local", listOf("settings")).optJSONObject("settings")?.optBoolean("masterEnabled", false) == true

    private fun buildStates(accounts: List<AccountRecord>, catalog: List<NativeCatalogCard>): List<NativeAccountTradeState> {
        val catalogSeries = catalog.associate { it.id to it.series.ifBlank { "Autre" } }
        return accounts.filter { it.mode != AccountMode.MANUAL }.mapNotNull { acc ->
            val raw = store.storageGet(acc.id, "local", listOf("settings", "kmDashboard", "kmOwnedIds", "kmOwnedCounts", "kmNativeAuth"))
            if (raw.optJSONObject("settings")?.optBoolean("dryRun", false) == true) return@mapNotNull null
            val dash = raw.optJSONObject("kmDashboard")
            if (dash?.optBoolean("isGuest", false) == true) return@mapNotNull null
            val me = dash?.optJSONObject("me")
            val owned = mutableSetOf<Int>()
            raw.optJSONArray("kmOwnedIds")?.let { arr ->
                for (i in 0 until arr.length()) arr.optInt(i, 0).takeIf { it > 0 }?.let { owned.add(it) }
            }
            val spares = mutableMapOf<Int, Int>()
            raw.optJSONObject("kmOwnedCounts")?.let { counts ->
                val it = counts.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    val cid = k.toIntOrNull() ?: continue
                    val q = counts.optInt(k, 0)
                    if (cid > 0 && q > 1) spares[cid] = q - 1
                }
            }
            dash?.optJSONArray("duplicates")?.let { dups ->
                for (i in 0 until dups.length()) {
                    val d = dups.optJSONObject(i) ?: continue
                    val cid = d.optInt("characterId", 0)
                    val sp = d.optInt("spare", 0)
                    if (cid > 0 && sp > 0) spares[cid] = max(spares[cid] ?: 0, sp)
                }
            }
            val seriesOwned = mutableMapOf<String, Int>()
            for (cid in owned) {
                val s = catalogSeries[cid] ?: "Autre"
                seriesOwned[s] = (seriesOwned[s] ?: 0) + 1
            }
            NativeAccountTradeState(acc.id, acc.name, me?.optString("id")?.ifBlank { null }, me?.optInt("chakra", 0) ?: 0, owned, spares, seriesOwned, raw.optJSONObject("kmNativeAuth"))
        }
    }

    private fun postJson(auth: JSONObject?, path: String, body: JSONObject): JSONObject? = runCatching {
        val builder = Request.Builder()
            .url("https://kyara.games/api$path")
            .header("Accept", "application/json")
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
        applyAuth(builder, auth)
        httpClient.newCall(builder.build()).execute().use { resp ->
            if (!resp.isSuccessful) return null
            JSONObject(resp.body?.string().orEmpty())
        }
    }.getOrNull()

    private fun getArray(auth: JSONObject?, path: String): JSONArray? = runCatching {
        val builder = Request.Builder().url("https://kyara.games/api$path").header("Accept", "application/json").get()
        if (auth != null) applyAuth(builder, auth)
        httpClient.newCall(builder.build()).execute().use { resp ->
            if (!resp.isSuccessful) return null
            JSONArray(resp.body?.string().orEmpty())
        }
    }.getOrNull()

    private fun applyAuth(builder: Request.Builder, auth: JSONObject?) {
        if (auth == null) return
        auth.optString("token").trim().takeIf { it.isNotEmpty() }?.let { builder.header("Authorization", "Bearer $it") }
        auth.optString("deviceId").trim().takeIf { it.isNotEmpty() }?.let { builder.header("x-device-id", it) }
        auth.optString("cookie").trim().takeIf { it.isNotEmpty() }?.let { builder.header("Cookie", it) }
    }

    companion object {
        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .build()

        private fun isQuotaErr(msg: String): Boolean {
            val l = msg.lowercase()
            return l.contains("quota") || l.contains("3000") || l.contains("48") || l.contains("limit")
        }
    }
}
