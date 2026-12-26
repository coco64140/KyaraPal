package com.kyaramanager.mobile.service

import com.kyaramanager.mobile.core.AccountStore
import com.kyaramanager.mobile.webview.MobileSharedHub
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.min

private data class NativeAuthCreds(
    val token: String,
    val deviceId: String,
    val pass: String,
    val cookie: String,
    val userAgent: String
)

private class RateLimitPauseException(val retryAfterMs: Long) : RuntimeException("HTTP 429/503")

/**
 * Pure Kotlin OkHttp headless cycle engine used when MainActivity is swiped from Recents
 * (no attached Window for Chromium WebView timers/fetch).
 */
class NativeKyaraEngine(
    private val store: AccountStore,
    private val sharedHub: MobileSharedHub,
    private val nowProvider: () -> Long = { System.currentTimeMillis() },
    private val httpClient: OkHttpClient = defaultClient()
) {
    fun runCycle(accountId: String): JSONObject {
        val now = nowProvider()
        if (sharedHub.getCooldownRemainingMs(now) > 0L) {
            return JSONObject().put("ok", true).put("skipped", true).put("reason", "cooldown").put("native", true)
        }

        val stored = store.storageGet(accountId, "local", listOf("kmNativeAuth", "settings", "kmDashboard", "kmPinnedCards", "kmSisterNeededIds"))
        val settings = stored.optJSONObject("settings") ?: JSONObject()
        if (!settings.optBoolean("masterEnabled", false)) {
            return JSONObject().put("ok", true).put("skipped", true).put("reason", "master_off").put("native", true)
        }

        val auth = readAuthCreds(stored.optJSONObject("kmNativeAuth"))
            ?: return JSONObject().put("ok", false).put("error", "no_native_auth").put("native", true)

        var cachedDash = stored.optJSONObject("kmDashboard")
        val dryRun = settings.optBoolean("dryRun", false)
        var openedTotal = 0
        var recycledTotal = 0
        var claimedMissions = false

        try {
            var bootstrap = apiJson(auth, "/me/bootstrap", "GET", null)
                ?: return JSONObject().put("ok", false).put("error", "bootstrap_failed").put("native", true)
            val me = bootstrap.optJSONObject("me") ?: bootstrap
            if (isGuestUser(me)) {
                return JSONObject().put("ok", false).put("error", "guest_session").put("native", true)
            }

            NativeKyaraPlanner.syncBootstrapSnapshot(store, accountId, bootstrap, nowProvider())
            cachedDash = store.storageGet(accountId, "local", "kmDashboard").optJSONObject("kmDashboard") ?: cachedDash

            // Stage 1: Free Daily & Recommended/Custom Boosters (API maxChakra = 0 guard)
            if (settings.optBoolean("autoBoosterEnabled", settings.optBoolean("autoOpenEnabled", true))) {
                val dailyPlan = if (settings.optBoolean("autoOpenDailyPack", true)) {
                    selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = true)
                } else null
                if (dailyPlan != null) {
                    val count = openPackNative(accountId, auth, dailyPlan, dryRun)
                    if (count > 0) {
                        openedTotal += count
                        bootstrap = apiJson(auth, "/me/bootstrap", "GET", null) ?: bootstrap
                        NativeKyaraPlanner.syncBootstrapSnapshot(store, accountId, bootstrap, nowProvider())
                        cachedDash = store.storageGet(accountId, "local", "kmDashboard").optJSONObject("kmDashboard") ?: cachedDash
                    }
                }

                val packPlan = selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = false)
                if (packPlan != null) {
                    val count = openPackNative(accountId, auth, packPlan, dryRun)
                    if (count > 0) {
                        openedTotal += count
                        bootstrap = apiJson(auth, "/me/bootstrap", "GET", null) ?: bootstrap
                        NativeKyaraPlanner.syncBootstrapSnapshot(store, accountId, bootstrap, nowProvider())
                    }
                }
            }

            // Stage 2: Missions & Advent calendar (Dec seasonal)
            if (settings.optBoolean("autoClaimMissionsEnabled", settings.optBoolean("autoClaimMissions", true))) {
                val claimable = bootstrap.optJSONObject("progress")?.optInt("claimable", 0)
                    ?: cachedDash?.optInt("claimableMissions", 0) ?: 0
                if (claimable > 0) {
                    claimedMissions = claimMissionsNative(accountId, auth, claimable, dryRun)
                }
            }
            val openedAdvent = handleAdventDoorsNative(
                accountId, auth, dryRun,
                canOpen = settings.optBoolean("autoOpenAdventEnabled", false),
                canRemind = settings.optBoolean("autoClaimAdventEnabled", true)
            )

            // Stage 3: Safe Auto-Recycle using cached market verdicts, pinned & sister-shield protection
            if (settings.optBoolean("autoRecycleEnabled", true) && !dryRun) {
                val mergedProtected = JSONArray().apply {
                    stored.optJSONArray("kmPinnedCards")?.let { for (i in 0 until it.length()) put(it.opt(i)) }
                    stored.optJSONArray("kmSisterNeededIds")?.let { for (i in 0 until it.length()) put(it.opt(i)) }
                }
                recycledTotal = recycleSafeDuplicatesNative(accountId, auth, cachedDash, settings, mergedProtected)
            }

            if ((openedTotal > 0 || claimedMissions || openedAdvent || recycledTotal > 0) && !dryRun) {
                apiJson(auth, "/me/bootstrap", "GET", null)?.let {
                    NativeKyaraPlanner.syncBootstrapSnapshot(store, accountId, it, nowProvider())
                }
            }
            store.storageSet(accountId, "local", JSONObject().put("kmLastAutoCycleAt", nowProvider()))

            return JSONObject()
                .put("ok", true)
                .put("native", true)
                .put(
                    "summary",
                    JSONObject()
                        .put("opened", openedTotal)
                        .put("recycledCopies", recycledTotal)
                        .put("claimed", claimedMissions || openedAdvent)
                )
        } catch (_: RateLimitPauseException) {
            return JSONObject().put("ok", true).put("skipped", true).put("reason", "rate_limited").put("native", true)
        } catch (err: Exception) {
            return JSONObject().put("ok", false).put("error", err.message ?: "native_cycle_error").put("native", true)
        }
    }

    private fun readAuthCreds(obj: JSONObject?): NativeAuthCreds? {
        if (obj == null) return null
        val token = obj.optString("token").trim()
        val cookie = obj.optString("cookie").trim()
        if (token.isEmpty() && cookie.isEmpty()) return null
        val passExp = obj.optLong("passExpiresAt", 0L)
        val pass = if (passExp > nowProvider()) obj.optString("pass").trim() else ""
        val ua = obj.optString("userAgent").ifBlank { DEFAULT_USER_AGENT }
        return NativeAuthCreds(token, obj.optString("deviceId").trim(), pass, cookie, ua)
    }

    private fun openPackNative(accountId: String, auth: NativeAuthCreds, plan: NativeBoosterPlan, dryRun: Boolean): Int {
        if (dryRun) {
            NativeKyaraPlanner.appendJournal(store, accountId, "open", "[SIMULATION] Ouvrirait ${plan.count}x « ${plan.packName} »", nowProvider())
            return 0
        }
        val reqId = UUID.randomUUID().toString().replace("-", "")
        val results = JSONArray()
        if (plan.count <= 1) {
            val single = apiJson(
                auth = auth,
                path = "/packs/${encodeSegment(plan.packId)}/open",
                method = "POST",
                body = JSONObject().put("maxChakra", 0),
                withPass = true,
                requestId = reqId
            ) ?: return 0
            results.put(single)
        } else {
            val many = apiJson(
                auth = auth,
                path = "/packs/${encodeSegment(plan.packId)}/open-many",
                method = "POST",
                body = JSONObject().put("count", min(10, plan.count)).put("maxChakra", 0),
                withPass = true,
                requestId = reqId
            ) ?: return 0
            val arr = many.optJSONArray("results") ?: JSONArray()
            for (i in 0 until arr.length()) {
                arr.optJSONObject(i)?.let { results.put(it) }
            }
        }
        val count = results.length()
        if (count <= 0) return 0

        val allCards = mutableListOf<JSONObject>()
        var newCards = 0
        var mythics = 0
        var legendaries = 0
        for (i in 0 until results.length()) {
            val cards = results.optJSONObject(i)?.optJSONArray("cards") ?: continue
            for (j in 0 until cards.length()) {
                val c = cards.optJSONObject(j) ?: continue
                allCards.add(c)
                if (c.optBoolean("isNew", false)) newCards++
                when (c.optString("rarity", "C").uppercase()) {
                    "M" -> mythics++
                    "L" -> legendaries++
                }
            }
        }
        val ts = nowProvider()
        NativeKyaraPlanner.incrementCumulativeStats(store, accountId, ts, boosters = count, newCards = newCards, mythics = mythics, legendaries = legendaries)
        NativeKyaraPlanner.appendJournal(store, accountId, "open", "Booster « ${plan.packName} » x$count ouvert en veille : $newCards nouveau(x) perso(s)", ts)
        NativeKyaraPlanner.recordBestPulls(store, accountId, allCards, plan.packName, reqId, ts)
        return count
    }

    private fun claimMissionsNative(accountId: String, auth: NativeAuthCreds, claimable: Int, dryRun: Boolean): Boolean {
        if (dryRun) {
            NativeKyaraPlanner.appendJournal(store, accountId, "claim", "[SIMULATION] Réclamerait $claimable récompense(s) de mission", nowProvider())
            return false
        }
        val res = runCatching {
            apiJson(auth, "/me/progress/claim", "POST", JSONObject().put("kind", "all"))
        }.getOrNull() ?: return false
        val gained = res.optJSONObject("gained")
        val chakra = gained?.optInt("chakra", 0) ?: 0
        val packs = gained?.optInt("bonusPacks", 0) ?: 0
        if (chakra > 0 || packs > 0 || claimable > 0) {
            val packNote = if (packs > 0) ", +$packs booster(s) bonus" else ""
            NativeKyaraPlanner.appendJournal(store, accountId, "claim", "Missions réclamées (+$chakra ◆$packNote)", nowProvider())
            return true
        }
        return false
    }

    /**
     * Opens the ready doors when the player asked for it, and announces the ones left to them.
     * A door with a bonus to choose always stays the player's. Returns true when a door was opened.
     */
    private fun handleAdventDoorsNative(accountId: String, auth: NativeAuthCreds, dryRun: Boolean, canOpen: Boolean, canRemind: Boolean): Boolean {
        if (!canOpen && !canRemind) return false
        val now = nowProvider()
        val cache = store.storageGet(accountId, "local", "kmAdventCache").optJSONObject("kmAdventCache") ?: JSONObject()
        val cachedEnd = cache.optLong("endsAt", 0L)
        val cachedNext = cache.optLong("nextAt", 0L)
        if ((cachedEnd > 0L && now > cachedEnd) || (cachedNext > 0L && now < cachedNext)) return false
        if (now - cache.optLong("lastErrorAt", 0L) < 6 * 3_600_000L) return false
        val data = runCatching { apiJson(auth, "/me/advent", "GET", null) }.getOrNull() ?: return false
        val advent = data.optJSONObject("advent") ?: return false
        val endsAt = parseIsoMs(advent.optString("endsAt"))
        var nextAt = parseIsoMs(advent.optString("nextAt"))
        val adventId = advent.optString("id", "avent")
        if ((endsAt > 0L && now > endsAt) || advent.optString("blocked") !in setOf("", "null", "false")) {
            store.storageSet(accountId, "local", JSONObject().put("kmAdventCache", JSONObject().put("adventId", adventId).put("endsAt", endsAt).put("nextAt", nextAt)))
            return false
        }

        val doors = advent.optJSONArray("doors") ?: JSONArray()
        var opened = false
        var failed = false
        var waitingDay = 0
        for (i in 0 until doors.length()) {
            val door = doors.optJSONObject(i) ?: continue
            val day = door.optInt("day", 0)
            if (door.optString("state") != "open" || day <= 0) continue
            if (!canOpen || (door.optJSONArray("choice")?.length() ?: 0) > 0) {
                waitingDay = maxOf(waitingDay, day)
                continue
            }
            if (dryRun) {
                NativeKyaraPlanner.appendJournal(store, accountId, "claim", "[SIMULATION] Ouvrirait la case #$day du Calendrier de l'Avent", nowProvider())
                continue
            }
            val res = runCatching { apiJson(auth, "/me/advent/claim", "POST", JSONObject().put("day", day)) }.getOrNull()
            if (res == null) {
                failed = true
                NativeKyaraPlanner.appendJournal(store, accountId, "warn", "Calendrier de l'Avent (Jour $day) : échec, nouvel essai plus tard.", nowProvider())
                continue
            }
            opened = true
            val giftText = NativeKyaraPlanner.formatAdventGift(res.optJSONObject("gift") ?: door.optJSONObject("gift"))
            NativeKyaraPlanner.appendJournal(store, accountId, "claim", "Calendrier de l'Avent (Jour $day) : $giftText", nowProvider())
            val updNext = parseIsoMs(res.optJSONObject("advent")?.optString("nextAt"))
            if (updNext > 0L) nextAt = updNext
        }
        val doorKey = "$adventId:$waitingDay"
        if (canRemind && waitingDay > 0 && cache.optString("notifiedChoiceKey", "") != doorKey) {
            NativeKyaraPlanner.appendJournal(store, accountId, "info", "Calendrier de l'Avent (Jour $waitingDay) : ta case t'attend sur kyara.games/avent.", nowProvider())
        }
        val nextCache = JSONObject().put("adventId", adventId)
        if (waitingDay > 0) nextCache.put("notifiedChoiceKey", doorKey)
        if (endsAt > 0L) nextCache.put("endsAt", endsAt)
        // A door that failed to open is tried again after the pause above, not on every pass.
        if (failed) nextCache.put("lastErrorAt", now) else if (nextAt > 0L && waitingDay == 0) nextCache.put("nextAt", nextAt)
        store.storageSet(accountId, "local", JSONObject().put("kmAdventCache", nextCache))
        return opened
    }

    private fun parseIsoMs(raw: String?): Long =
        if (raw.isNullOrBlank()) 0L else runCatching { java.time.Instant.parse(raw).toEpochMilli() }.getOrDefault(0L)

    private fun recycleSafeDuplicatesNative(
        accountId: String,
        auth: NativeAuthCreds,
        cachedDash: JSONObject?,
        settings: JSONObject,
        pinnedArray: JSONArray?
    ): Int {
        val collection = apiArray(auth, "/me/collection?lean=1") ?: return 0
        syncOwnedFromCollection(store, accountId, collection)
        val market = apiJson(auth, "/me/market", "GET", null)
        val listings = market?.optJSONArray("listings") ?: JSONArray()
        val pinned = mutableSetOf<Int>()
        if (pinnedArray != null) {
            for (i in 0 until pinnedArray.length()) {
                val cid = pinnedArray.optInt(i, 0)
                if (cid > 0) pinned.add(cid)
            }
        }
        val candidates = selectSafeRecycleCandidates(collection, listings, cachedDash, pinned, settings)
        var recycledTotal = 0
        for (cand in candidates.take(12)) {
            if (sharedHub.getCooldownRemainingMs(nowProvider()) > 0L) break
            Thread.sleep(450L)
            val res = runCatching {
                apiJson(auth, "/me/collection/${cand.characterId}/recycle", "POST", JSONObject().put("qty", cand.qty))
            }.getOrNull() ?: continue
            val gained = res.optInt("gained", 0)
            recycledTotal += cand.qty
            val ts = nowProvider()
            NativeKyaraPlanner.incrementCumulativeStats(store, accountId, ts, recycled = cand.qty, chakraFromRecycle = gained)
            NativeKyaraPlanner.appendJournal(store, accountId, "recycle", "Recyclé : ${cand.name} [${cand.rarity}] x${cand.qty} (+$gained ◆)", ts)
        }
        return recycledTotal
    }

    private fun apiJson(
        auth: NativeAuthCreds,
        path: String,
        method: String,
        body: JSONObject?,
        withPass: Boolean = false,
        requestId: String? = null
    ): JSONObject? {
        val raw = executeRaw(auth, path, method, body, withPass, requestId) ?: return null
        return runCatching { JSONObject(raw) }.getOrNull()
    }

    private fun apiArray(auth: NativeAuthCreds, path: String): JSONArray? {
        val raw = executeRaw(auth, path, "GET", null, false, null) ?: return null
        return runCatching { JSONArray(raw) }.getOrNull()
    }

    private fun executeRaw(
        auth: NativeAuthCreds,
        path: String,
        method: String,
        body: JSONObject?,
        withPass: Boolean,
        requestId: String?
    ): String? {
        val builder = Request.Builder()
            .url("https://kyara.games/api$path")
            .header("Accept", "application/json")
            .header("User-Agent", auth.userAgent)
        if (auth.token.isNotEmpty()) builder.header("Authorization", "Bearer ${auth.token}")
        if (auth.deviceId.isNotEmpty()) builder.header("x-device-id", auth.deviceId)
        if (auth.cookie.isNotEmpty()) builder.header("Cookie", auth.cookie)
        if (withPass && auth.pass.isNotEmpty()) builder.header("x-pass", auth.pass)
        if (!requestId.isNullOrBlank()) builder.header("x-request-id", requestId)

        if (method == "POST") {
            val reqBody = (body?.toString() ?: "{}").toRequestBody("application/json; charset=utf-8".toMediaType())
            builder.post(reqBody)
        } else {
            builder.get()
        }

        httpClient.newCall(builder.build()).execute().use { resp ->
            val rawText = resp.body?.string().orEmpty()
            if (resp.code == 429 || resp.code == 503) {
                val backoffMs = parseRetryAfterMs(resp.header("Retry-After")) ?: 20_000L
                sharedHub.reportCooldown(nowProvider() + min(60_000L, backoffMs))
                throw RateLimitPauseException(backoffMs)
            }
            if (!resp.isSuccessful) {
                throw IllegalStateException("HTTP ${resp.code}")
            }
            return rawText
        }
    }

    companion object {
        internal const val DEFAULT_USER_AGENT = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

        fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()

        fun encodeSegment(value: String): String = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

        fun isGuestUser(me: JSONObject?): Boolean {
            if (me == null) return true
            if (me.optBoolean("isGuest", false) || me.optBoolean("guest", false) || me.optBoolean("anonymous", false)) return true
            val discord = me.optJSONObject("discord")
            val hasDiscord = discord != null && (!discord.optString("id").isNullOrBlank() || !discord.optString("username").isNullOrBlank())
            val hasOther = !me.optString("email").isNullOrBlank() || !me.optString("authProvider").isNullOrBlank()
            if (hasDiscord || hasOther) return false
            if (me.has("discord") && discord == null) return true
            val pseudo = me.optString("pseudo").trim()
            return Regex("^(invit[eé]|guest)\\b", RegexOption.IGNORE_CASE).containsMatchIn(pseudo)
        }

        fun parseRetryAfterMs(header: String?): Long? {
            val t = header?.trim().orEmpty()
            if (t.isEmpty()) return null
            val sec = t.toDoubleOrNull()
            return if (sec != null && sec >= 0.0) (sec * 1000.0).toLong() else null
        }

        fun syncOwnedFromCollection(store: AccountStore, accountId: String, collection: JSONArray) {
            val ownedIds = JSONArray()
            val ownedCounts = JSONObject()
            for (i in 0 until collection.length()) {
                val entry = collection.optJSONObject(i) ?: continue
                val cid = entry.optInt("characterId", entry.optInt("id", 0))
                val qty = entry.optInt("qty", entry.optInt("count", 0))
                if (cid > 0 && qty > 0) {
                    ownedIds.put(cid)
                    ownedCounts.put(cid.toString(), qty)
                }
            }
            if (ownedIds.length() > 0) {
                store.storageSet(accountId, "local", JSONObject().put("kmOwnedIds", ownedIds).put("kmOwnedCounts", ownedCounts))
            }
        }

        fun selectNativeBoosterPlan(
            bootstrap: JSONObject,
            cachedDashboard: JSONObject?,
            settings: JSONObject,
            dailyOnly: Boolean
        ): NativeBoosterPlan? = NativeKyaraPlanner.selectNativeBoosterPlan(bootstrap, cachedDashboard, settings, dailyOnly)

        fun selectSafeRecycleCandidates(
            collection: JSONArray,
            activeListings: JSONArray,
            cachedDashboard: JSONObject?,
            pinnedIds: Set<Int>,
            settings: JSONObject
        ): List<NativeRecycleCandidate> =
            NativeKyaraPlanner.selectSafeRecycleCandidates(collection, activeListings, cachedDashboard, pinnedIds, settings)
    }
}
