package com.kyaramanager.mobile.service

import com.kyaramanager.mobile.core.AccountStore
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

data class NativeBoosterPlan(
    val packId: String,
    val packName: String,
    val count: Int
)

data class NativeRecycleCandidate(
    val characterId: Int,
    val name: String,
    val rarity: String,
    val qty: Int
)

/**
 * Pure planning helpers & AccountStore snapshot persistence shared by NativeKyaraEngine.
 */
object NativeKyaraPlanner {
    fun selectNativeBoosterPlan(
        bootstrap: JSONObject,
        cachedDashboard: JSONObject?,
        settings: JSONObject,
        dailyOnly: Boolean
    ): NativeBoosterPlan? {
        val me = bootstrap.optJSONObject("me") ?: bootstrap
        // The 250th opening is a guaranteed Mythic: the player opens it by hand. No pity in the answer means unknown: hold too.
        if (!me.has("pity") || me.optInt("pity", 0) >= 249) return null
        val packsState = bootstrap.optJSONObject("packs")
        val grants = me.optJSONObject("grants") ?: JSONObject()
        val cachedAll = cachedDashboard?.optJSONObject("boosters")?.optJSONArray("all") ?: JSONArray()

        if (dailyOnly) {
            val dailyLimitLeft = packsState?.optJSONObject("limits")?.optJSONObject("daily")?.optInt("left", -1) ?: -1
            val dailyReady = dailyLimitLeft > 0 ||
                grants.optInt("daily", 0) > 0 ||
                (dailyLimitLeft == -1 && findPackInArray(cachedAll, "daily")?.optBoolean("canOpenNow", false) == true)
            if (!dailyReady) return null
            val name = findPackInArray(cachedAll, "daily")?.optString("name")?.ifBlank { null } ?: "Pack du jour"
            return NativeBoosterPlan("daily", name, 1)
        }

        val freePacks = max(0, me.optInt("freePacks", me.optInt("freeBoosters", 0)))
        val freeMax = max(1, me.optInt("freePacksMax", 10))
        val goldenIn = if (me.has("goldenIn") && !me.isNull("goldenIn")) me.optInt("goldenIn", -1) else -1
        val pity = me.optInt("pity", 0)
        val boostersObj = cachedDashboard?.optJSONObject("boosters")

        val useBonus = settings.optBoolean("autoOpenUseBonusPacks", false)
        val mode = settings.optString("autoOpenMode")
        val packs = (0 until cachedAll.length()).mapNotNull { cachedAll.optJSONObject(it) }.filter { packIdOf(it) != "daily" }
        val custom = if (mode == "custom") packs.find { packIdOf(it) == settings.optString("autoOpenCustomPackId") } else null
        val excludedIds = settings.optJSONArray("autoOpenExcludedPackIds")
        val excluded = if (mode == "except" && excludedIds != null) {
            (0 until excludedIds.length()).map { excludedIds.optString(it) }.toSet()
        } else {
            emptySet()
        }
        fun allowed(p: JSONObject?) = p?.takeIf { packIdOf(it) !in excluded }
        val openable = packs.filter {
            it.optBoolean("canOpenNow", true) && (useBonus || (!it.optBoolean("grantOnly", false) && it.optBoolean("usesFreePacks", true)))
        }
        // Kyara's own figures, set by the engine snapshot. Equal counts: the best chance to draw one decides.
        val wished = if (mode == "wishlist") openable.filter { it.optInt("wishlistCards", 0) > 0 }.maxWithOrNull(compareBy<JSONObject>({ it.optInt("wishlistCards", 0) }, { it.optDouble("wishlistChance", 0.0) })) else null
        val isFixed = custom != null || wished != null || mode == "random"

        // Same rules as resolveBoosterChoice in src/lib/booster-choice.ts.
        val baseTarget = when {
            custom != null -> custom
            wished != null -> wished
            mode == "random" -> openable.randomOrNull()
            mode == "except" ->
                (if (settings.optBoolean("renaissanceFocusEnabled", false)) allowed(boostersObj?.optJSONObject("recommendedRenaissance")) else null)
                    ?: openable.firstOrNull { allowed(it) != null }
            settings.optBoolean("renaissanceFocusEnabled", false) ->
                boostersObj?.optJSONObject("recommendedRenaissance") ?: cachedAll.optJSONObject(0)
            settings.optString("autoBoosterStrategy") == "ev" || mode == "recommended_ev" ->
                boostersObj?.optJSONObject("recommendedEv") ?: cachedAll.optJSONObject(0)
            else -> cachedAll.optJSONObject(0) ?: boostersObj?.optJSONObject("recommendedNew")
        } ?: return null
        val goldenPack = if (isFixed) null else allowed(boostersObj?.optJSONObject("recommendedGolden"))
        val pityPack = if (isFixed) null else allowed(boostersObj?.optJSONObject("recommendedPity"))

        var target = baseTarget
        val isGoldenNext = goldenIn == 1 || boostersObj?.optBoolean("isGoldenNext", false) == true
        val isPityNear = pity >= 249 || boostersObj?.optBoolean("isPityNear", false) == true
        if (isGoldenNext && settings.optBoolean("autoOpenGoldenSniper", true) && !isPityNear) {
            goldenPack?.let { target = it }
        }
        if (isPityNear && settings.optBoolean("autoOpenPitySniper", true)) {
            pityPack?.let { target = it }
        }

        val targetId = packIdOf(target)
        if (targetId.isBlank() || targetId == "daily") return null

        val usesFree = target.optBoolean("usesFreePacks", true)
        val grantOnly = target.optBoolean("grantOnly", false)
        if (!useBonus && (grantOnly || !usesFree)) return null

        val grantCount = max(0, grants.optInt(targetId, 0))
        val reserve = if (usesFree) min(freePacks, max(0, settings.optInt("autoBoosterReserveFree", 0))) else 0
        val avail = max(0, (if (useBonus) freePacks + grantCount else freePacks) - reserve)
        val minBatch = settings.optInt("autoOpenMinBatch", 1).coerceIn(1, 10)
        val isSniperExact = (isGoldenNext && settings.optBoolean("autoOpenGoldenSniper", true)) ||
            (pity >= 249 && settings.optBoolean("autoOpenPitySniper", true))
        if (avail <= 0 || (avail < minBatch && freePacks < freeMax && !isSniperExact)) return null

        var count = min(10, avail)
        val baseId = packIdOf(baseTarget)
        if (isSniperExact && baseId.isNotBlank() && baseId != targetId) {
            count = 1
        } else if (goldenIn > 1 && settings.optBoolean("autoOpenGoldenSniper", true)) {
            val goldenPackId = goldenPack?.let { packIdOf(it) }.orEmpty()
            if (goldenPackId.isNotBlank() && goldenPackId != targetId) {
                count = max(1, min(count, goldenIn - 1))
            }
        }
        // Never let a batch reach the guaranteed Mythic.
        count = min(count, 249 - pity)
        val packName = target.optString("name").ifBlank { targetId }
        return NativeBoosterPlan(targetId, packName, count)
    }

    fun selectSafeRecycleCandidates(
        collection: JSONArray,
        activeListings: JSONArray,
        cachedDashboard: JSONObject?,
        pinnedIds: Set<Int>,
        settings: JSONObject
    ): List<NativeRecycleCandidate> {
        val activeByChar = mutableMapOf<Int, Int>()
        val now = System.currentTimeMillis()
        for (i in 0 until activeListings.length()) {
            val l = activeListings.optJSONObject(i) ?: continue
            val status = l.optString("status")
            if (status != "active" && status != "pending") continue
            val endsAt = l.optString("endsAt")
            if (endsAt.isNotBlank() && (runCatching { java.time.Instant.parse(endsAt).toEpochMilli() }.getOrNull() ?: Long.MAX_VALUE) <= now) continue
            val cid = l.optJSONObject("character")?.optInt("id", 0)?.takeIf { it > 0 } ?: l.optInt("characterId", 0)
            if (cid > 0) activeByChar[cid] = (activeByChar[cid] ?: 0) + max(1, l.optInt("qty", 1))
        }

        val allowedRarities = mutableSetOf<String>()
        val rArr = settings.optJSONArray("autoRecycleRarities")
        if (rArr != null) {
            for (i in 0 until rArr.length()) allowedRarities.add(rArr.optString(i).uppercase())
        } else {
            allowedRarities.addAll(listOf("C", "U", "R"))
        }

        val cachedByChar = mutableMapOf<Int, JSONObject>()
        val dupArr = cachedDashboard?.optJSONArray("duplicates")
        if (dupArr != null) {
            for (i in 0 until dupArr.length()) {
                val d = dupArr.optJSONObject(i) ?: continue
                val cid = d.optInt("characterId", 0)
                if (cid > 0) cachedByChar[cid] = d
            }
        }

        val keepCopies = max(1, settings.optInt("autoRecycleKeepCopies", 1))
        val out = mutableListOf<NativeRecycleCandidate>()
        for (i in 0 until collection.length()) {
            val entry = collection.optJSONObject(i) ?: continue
            val cid = entry.optInt("characterId", entry.optInt("id", 0))
            if (cid <= 0 || cid in pinnedIds || entry.optBoolean("pinned", false)) continue
            val count = entry.optInt("qty", entry.optInt("count", 1))
            val listed = activeByChar[cid] ?: 0
            val freeCopies = count - keepCopies - listed
            if (freeCopies <= 0) continue

            val cached = cachedByChar[cid] ?: continue
            if (cached.optBoolean("pinned", false)) continue
            val rarity = cached.optString("rarity", "C").uppercase()
            val verdictOk = cached.optBoolean("canAutoRecycle", false) ||
                (cached.optString("verdict") == "RECYCLER" && rarity in allowedRarities)
            if (!verdictOk) continue

            val name = cached.optString("name").ifBlank { "Carte #$cid" }
            out.add(NativeRecycleCandidate(cid, name, rarity, freeCopies))
        }
        return out
    }

    fun syncBootstrapSnapshot(store: AccountStore, accountId: String, bootstrap: JSONObject, nowMs: Long) {
        val me = bootstrap.optJSONObject("me") ?: bootstrap
        val cur = store.storageGet(accountId, "local", "kmDashboard").optJSONObject("kmDashboard") ?: JSONObject()
        val curMe = cur.optJSONObject("me") ?: JSONObject()
        curMe.put("id", me.opt("id"))
        curMe.put("pseudo", me.optString("pseudo").ifBlank { me.optJSONObject("discord")?.optString("username") ?: curMe.optString("pseudo", "Joueur") })
        curMe.put("chakra", me.optInt("chakra", curMe.optInt("chakra", 0)))
        curMe.put("freePacks", me.optInt("freePacks", me.optInt("freeBoosters", 0)))
        curMe.put("freePacksMax", me.optInt("freePacksMax", 10))
        curMe.put("bonusPacks", me.optInt("bonusPacks", 0))
        curMe.put("pity", me.optInt("pity", 0))
        if (me.has("goldenIn") && !me.isNull("goldenIn")) curMe.put("goldenIn", me.optInt("goldenIn"))
        cur.put("updatedAt", nowMs)
        cur.put("authenticated", true)
        cur.put("isGuest", false)
        cur.put("me", curMe)
        bootstrap.optJSONObject("progress")?.let { cur.put("claimableMissions", it.optInt("claimable", 0)) }
        store.storageSet(accountId, "local", JSONObject().put("kmDashboard", cur))
    }

    fun appendJournal(store: AccountStore, accountId: String, kind: String, text: String, nowMs: Long) {
        val cur = store.storageGet(accountId, "local", "kmJournal").optJSONArray("kmJournal") ?: JSONArray()
        val entry = JSONObject()
            .put("id", "$nowMs-${UUID.randomUUID().toString().take(5)}")
            .put("ts", nowMs)
            .put("at", nowMs)
            .put("kind", kind)
            .put("type", kind)
            .put("text", text)
            .put("message", text)
        val next = JSONArray().put(entry)
        for (i in 0 until min(199, cur.length())) {
            cur.optJSONObject(i)?.let { next.put(it) }
        }
        store.storageSet(accountId, "local", JSONObject().put("kmJournal", next))
    }

    fun incrementCumulativeStats(
        store: AccountStore,
        accountId: String,
        nowMs: Long,
        boosters: Int = 0,
        newCards: Int = 0,
        mythics: Int = 0,
        legendaries: Int = 0,
        recycled: Int = 0,
        chakraFromRecycle: Int = 0
    ) {
        val cur = store.storageGet(accountId, "local", "kmCumulativeStats").optJSONObject("kmCumulativeStats") ?: JSONObject()
        cur.put("boostersOpenedCount", cur.optInt("boostersOpenedCount", 0) + boosters)
        cur.put("newCardsPulledCount", cur.optInt("newCardsPulledCount", 0) + newCards)
        cur.put("mythicsPulledCount", cur.optInt("mythicsPulledCount", 0) + mythics)
        cur.put("legendariesPulledCount", cur.optInt("legendariesPulledCount", 0) + legendaries)
        cur.put("cardsRecycled", cur.optInt("cardsRecycled", 0) + recycled)
        cur.put("chakraFromRecycle", cur.optInt("chakraFromRecycle", 0) + chakraFromRecycle)
        if (!cur.has("startedAt")) cur.put("startedAt", nowMs)
        store.storageSet(accountId, "local", JSONObject().put("kmCumulativeStats", cur))
    }

    fun recordBestPulls(
        store: AccountStore,
        accountId: String,
        cards: List<JSONObject>,
        packName: String,
        pullId: String,
        nowMs: Long
    ) {
        val eligible = cards.filter { c ->
            val r = c.optString("rarity", "C").uppercase()
            r in setOf("M", "L", "E", "R") || c.optBoolean("isNew", false)
        }
        if (eligible.isEmpty()) return
        val cur = store.storageGet(accountId, "local", "kmBestPulls").optJSONArray("kmBestPulls") ?: JSONArray()
        val seenOcc = mutableMapOf<Int, Int>()
        val additions = mutableListOf<JSONObject>()
        for (c in eligible) {
            val cid = c.optInt("id", c.optInt("characterId", 0))
            if (cid <= 0) continue
            val occ = seenOcc.getOrDefault(cid, 0)
            seenOcc[cid] = occ + 1
            additions.add(
                JSONObject()
                    .put("characterId", cid)
                    .put("name", c.optString("name").ifBlank { "Carte #$cid" })
                    .put("rarity", c.optString("rarity", "C").uppercase())
                    .put("series", c.optString("series", "Autre"))
                    .put("packName", packName)
                    .put("medianPrice", c.optInt("medianPrice", 0))
                    .put("isNew", c.optBoolean("isNew", false))
                    .put("image", c.optString("image", ""))
                    .put("pulledAt", nowMs)
                    .put("pullId", pullId)
                    .put("occurrenceIndex", occ)
                    .put("isManual", false)
            )
        }
        if (additions.isEmpty()) return
        val next = JSONArray()
        additions.forEach { next.put(it) }
        for (i in 0 until min(199 - additions.size, cur.length())) {
            cur.optJSONObject(i)?.let { next.put(it) }
        }
        store.storageSet(accountId, "local", JSONObject().put("kmBestPulls", next))
    }

    fun formatAdventGift(gift: JSONObject?): String {
        if (gift == null) return "Cadeau de l'Avent"
        val parts = mutableListOf<String>()
        val chakra = gift.optInt("chakra", 0)
        if (chakra > 0) parts.add("+$chakra ◆")
        val bonusPacks = gift.optInt("bonusPacks", 0)
        if (bonusPacks > 0) parts.add("Boosters bonus x$bonusPacks")
        gift.optJSONObject("grant")?.let { g ->
            val cnt = max(1, g.optInt("count", 1))
            val pack = g.optString("pack")
            val lbl = if (pack == "golden") "Booster doré" else g.optString("name").ifBlank { pack.ifBlank { "Booster spécial" } }
            parts.add("${cnt}x $lbl")
        }
        val tickets = gift.optInt("tickets", 0)
        if (tickets > 0) parts.add("$tickets tickets arcade")
        gift.optJSONObject("regen")?.let { parts.add("Régén. +${it.optInt("pct", 0)}% (${it.optInt("hours", 0)}h)") }
        gift.optJSONObject("stock")?.let { parts.add("Stock +${it.optInt("plus", 0)} (${it.optInt("hours", 0)}h)") }
        val replays = gift.optInt("replays", 0)
        if (replays > 0) parts.add("Relance gratuite x$replays")
        val noDup = gift.optInt("noDup", 0)
        if (noDup > 0) parts.add("Anti-doublon x$noDup")
        val title = gift.optString("title").trim()
        if (title.isNotEmpty()) parts.add("Titre « $title »")
        gift.optJSONObject("badge")?.let { b ->
            val lbl = b.optString("label").ifBlank { b.optString("kanji") }
            if (lbl.isNotBlank()) parts.add("Badge $lbl")
        }
        gift.optJSONObject("frame")?.let { f ->
            val lbl = f.optString("label")
            if (lbl.isNotBlank()) parts.add("Cadre $lbl")
        }
        val cardBack = gift.optString("cardBack").trim()
        if (cardBack.isNotEmpty()) parts.add("Dos $cardBack")
        return if (parts.isEmpty()) "Cadeau de l'Avent" else parts.joinToString(", ")
    }

    private fun packIdOf(pack: JSONObject): String = pack.optString("packId", pack.optString("id"))

    private fun findPackInArray(arr: JSONArray, packId: String): JSONObject? {
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("packId") == packId || o.optString("id") == packId) return o
        }
        return null
    }
}
