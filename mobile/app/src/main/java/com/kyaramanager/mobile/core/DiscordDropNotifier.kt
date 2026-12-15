package com.kyaramanager.mobile.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt

interface DiscordHttpTransport {
    fun postJson(url: String, headers: Map<String, String>, jsonBody: String): HttpResponse
    data class HttpResponse(val code: Int, val body: String)
}

class OkHttpDiscordTransport(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()
) : DiscordHttpTransport {
    override fun postJson(url: String, headers: Map<String, String>, jsonBody: String): DiscordHttpTransport.HttpResponse {
        val reqBuilder = Request.Builder()
            .url(url)
            .post(jsonBody.toRequestBody("application/json; charset=utf-8".toMediaType()))
        for ((k, v) in headers) reqBuilder.header(k, v)
        client.newCall(reqBuilder.build()).execute().use { resp ->
            return DiscordHttpTransport.HttpResponse(resp.code, resp.body?.string() ?: "")
        }
    }
}

class DiscordDropNotifier(
    private val store: AccountStore,
    private val transport: DiscordHttpTransport = OkHttpDiscordTransport(),
    private val nowProvider: () -> Long = { System.currentTimeMillis() },
    private val onLocalDropAlert: (PullEntry) -> Unit = {},
    private val seedOnInit: Boolean = true,
    private val manualDiscordDelayMs: Long = 18_000L
) {
    private data class RarityMeta(val label: String, val emoji: String, val color: Int)
    private data class RecentDrop(
        val at: Long,
        val rarity: String,
        val isNew: Boolean,
        val occ: Int,
        val pullId: String?,
        val fingerprint: String?
    )

    private val lock = Any()
    private var seenKeys = LinkedHashSet<String>()
    private val recentDrops = HashMap<String, MutableList<RecentDrop>>()
    private val imageCache = HashMap<Int, String>()

    init {
        if (seedOnInit) seedFromStore()
    }

    fun seedFromStore() = synchronized(lock) {
        val now = nowProvider()
        for (acc in store.getAccounts()) {
            val pulls = store.readPulls(acc.id, acc.name)
            for (p in pulls) {
                seenKeys.add(pullKey(acc.id, p))
                if (p.pulledAt > 0 && abs(now - p.pulledAt) < 300_000L) {
                    recordRecentDropLocked(acc.id, p)
                }
                if (p.characterId > 0 && isUsableCardImageUrl(p.image)) {
                    imageCache[p.characterId] = p.image!!
                }
            }
        }
    }

    fun handleBestPullsChange(accountId: String, pullsArray: JSONArray?): Int {
        if (pullsArray == null || pullsArray.length() == 0) return 0
        val acc = store.getAccount(accountId)
        val accountName = acc?.name ?: accountId

        val unseen = mutableListOf<PullEntry>()
        synchronized(lock) {
            for (i in 0 until pullsArray.length()) {
                val obj = pullsArray.optJSONObject(i) ?: continue
                val cid = obj.optInt("characterId", 0)
                val pulledAt = obj.optLong("pulledAt", 0L)
                if (cid <= 0 || pulledAt <= 0L) continue
                val entry = PullEntry(
                    accountId = accountId,
                    accountName = accountName,
                    characterId = cid,
                    name = obj.optString("name").ifBlank { "Carte #$cid" },
                    rarity = obj.optString("rarity", "C").uppercase(),
                    series = obj.optString("series", "Autre"),
                    packName = obj.optString("packName", "Booster"),
                    medianPrice = obj.optInt("medianPrice", 0),
                    isNew = obj.optBoolean("isNew", false),
                    image = obj.optString("image").takeIf { it.isNotBlank() },
                    pulledAt = pulledAt,
                    pullId = obj.optString("pullId").takeIf { it.isNotBlank() },
                    pullFingerprint = obj.optString("pullFingerprint").takeIf { it.isNotBlank() },
                    occurrenceIndex = obj.optInt("occurrenceIndex", 0),
                    isManual = obj.optBoolean("isManual", false)
                )
                val key = pullKey(accountId, entry)
                if (!seenKeys.add(key)) continue
                unseen.add(entry)
            }
            if (seenKeys.size > 4000) {
                val trimmed = seenKeys.toList().takeLast(2000)
                seenKeys = LinkedHashSet(trimmed)
            }
        }

        if (unseen.isEmpty()) return 0

        val cfg = normalizeConfig(store.getDiscordConfig())
        val prefs = store.getPrefs()
        val toDispatch = mutableListOf<PullEntry>()
        val localNotify = mutableListOf<PullEntry>()

        synchronized(lock) {
            for (p in unseen) {
                val isSemanticDup = isSemanticDuplicateLocked(accountId, p)
                if (isSemanticDup) continue
                val matchesDiscord = cfg.enabled && cfg.rarities.contains(p.rarity) && (!cfg.onlyNewCards || p.isNew)
                // Keep manual pulls quiet locally so the reveal keeps its suspense, while still auto-posting to Discord.
                val matchesLocal = !p.isManual && prefs.localDropAlerts && (p.rarity == "M" || p.rarity == "L")
                if (matchesDiscord || matchesLocal) {
                    recordRecentDropLocked(accountId, p)
                }
                if (matchesDiscord) toDispatch.add(p)
                if (matchesLocal) localNotify.add(p)
            }
        }

        for (p in localNotify) {
            try {
                onLocalDropAlert(p)
            } catch (_: Exception) {
            }
        }

        if (!cfg.enabled || toDispatch.isEmpty()) return 0
        val endpoint = validateEndpoint(cfg) ?: return 0

        if (manualDiscordDelayMs > 0L && toDispatch.any { it.isManual }) {
            runCatching { Thread.sleep(manualDiscordDelayMs) }
        }

        val stats = store.readSummaryStats(accountId)
        var sent = 0
        for (p in toDispatch) {
            val resolvedImage = resolveImageUrl(p.characterId, p.image)
            val payload = buildWebhookPayload(
                cfg = cfg,
                drop = p.copy(image = resolvedImage),
                kyaraPseudo = stats.pseudo,
                pity = stats.pity
            )
            if (dispatchPayload(cfg, endpoint, payload).first) {
                sent += 1
            }
        }
        return sent
    }

    fun sendTestDrop(override: DiscordConfig? = null): Pair<Boolean, String> {
        val cfg = normalizeConfig(override ?: store.getDiscordConfig())
        val endpoint = validateEndpointOrReason(cfg)
        if (endpoint.first == null) return Pair(false, endpoint.second)

        val firstAcc = store.getAccounts().firstOrNull()
        val realPull = firstAcc?.let { acc ->
            store.readPulls(acc.id, acc.name).firstOrNull { isUsableCardImageUrl(it.image) }
        }
        val stats = firstAcc?.let { store.readSummaryStats(it.id) }

        val sample = realPull?.copy(pulledAt = nowProvider()) ?: PullEntry(
            accountId = firstAcc?.id ?: "acc-1",
            accountName = firstAcc?.name ?: "Compte principal",
            characterId = 127691,
            name = "Satoru Gojou",
            rarity = "M",
            series = "JUJUTSU KAISEN",
            packName = "Pack Éveil (Test)",
            medianPrice = 950,
            isNew = true,
            image = DEFAULT_TEST_IMAGE_URL,
            pulledAt = nowProvider()
        )
        val payload = buildWebhookPayload(
            cfg = cfg,
            drop = sample,
            kyaraPseudo = stats?.pseudo,
            pity = stats?.pity ?: 241
        )
        return dispatchPayload(cfg, endpoint.first!!, payload)
    }

    private fun dispatchPayload(cfg: DiscordConfig, url: String, payload: JSONObject): Pair<Boolean, String> {
        val headers = mutableMapOf("Content-Type" to "application/json")
        if (cfg.mode == "relay" && cfg.relayMemberKey.isNotBlank()) {
            headers["Authorization"] = "Bearer ${cfg.relayMemberKey}"
        }
        return try {
            val resp = transport.postJson(url, headers, payload.toString())
            if (resp.code in 200..299) {
                Pair(true, "Message de test envoyé sur Discord avec succès !")
            } else {
                val snippet = resp.body.take(120)
                Pair(false, "Discord a renvoyé HTTP ${resp.code}${if (snippet.isNotBlank()) " : $snippet" else ""}")
            }
        } catch (e: Exception) {
            Pair(false, e.message ?: "Impossible de joindre Discord.")
        }
    }

    internal fun resolveImageUrl(characterId: Int, candidate: String?): String? {
        if (isUsableCardImageUrl(candidate)) {
            if (characterId > 0) synchronized(lock) { imageCache[characterId] = candidate!! }
            return candidate
        }
        if (characterId <= 0) return null
        synchronized(lock) { imageCache[characterId] }?.let { return it }

        for (acc in store.getAccounts()) {
            val match = store.readPulls(acc.id, acc.name)
                .firstOrNull { it.characterId == characterId && isUsableCardImageUrl(it.image) }
            if (match?.image != null) {
                synchronized(lock) { imageCache[characterId] = match.image }
                return match.image
            }
        }

        return try {
            val queryJson = JSONObject().apply {
                put("query", "query(\$id:Int){Character(id:\$id){image{large medium}}}")
                put("variables", JSONObject().put("id", characterId))
            }
            val resp = transport.postJson(
                "https://graphql.anilist.co",
                mapOf("Content-Type" to "application/json", "Accept" to "application/json"),
                queryJson.toString()
            )
            if (resp.code in 200..299) {
                val imgObj = JSONObject(resp.body).optJSONObject("data")?.optJSONObject("Character")?.optJSONObject("image")
                val url = imgObj?.optString("large")?.takeIf { isUsableCardImageUrl(it) }
                    ?: imgObj?.optString("medium")?.takeIf { isUsableCardImageUrl(it) }
                if (url != null) {
                    synchronized(lock) { imageCache[characterId] = url }
                }
                url
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun recordRecentDropLocked(accountId: String, pull: PullEntry) {
        if (pull.characterId <= 0) return
        val scope = "$accountId:${pull.characterId}"
        val at = if (pull.pulledAt > 0L) pull.pulledAt else nowProvider()
        val list = (recentDrops[scope] ?: mutableListOf())
            .filter { abs(at - it.at) < 300_000L }
            .toMutableList()
        list.add(
            RecentDrop(
                at = at,
                rarity = pull.rarity.uppercase(),
                isNew = pull.isNew,
                occ = pull.occurrenceIndex,
                pullId = pull.pullId,
                fingerprint = pull.pullFingerprint
            )
        )
        recentDrops[scope] = list.takeLast(20).toMutableList()
    }

    private fun isSemanticDuplicateLocked(accountId: String, pull: PullEntry): Boolean {
        if (pull.characterId <= 0) return false
        val scope = "$accountId:${pull.characterId}"
        val existing = recentDrops[scope] ?: return false
        val pTime = if (pull.pulledAt > 0L) pull.pulledAt else nowProvider()
        val fresh = existing.filter { abs(pTime - it.at) < 300_000L }.toMutableList()
        recentDrops[scope] = fresh
        if (fresh.isEmpty()) return false

        val rarity = pull.rarity.uppercase()
        return fresh.any { prev ->
            if (pull.pullId != null && prev.pullId == pull.pullId && prev.occ == pull.occurrenceIndex) return@any true
            if (pull.pullFingerprint != null && prev.fingerprint == pull.pullFingerprint &&
                prev.occ == pull.occurrenceIndex && abs(pTime - prev.at) < 60_000L
            ) return@any true
            if (pull.isNew && prev.isNew && abs(pTime - prev.at) < 300_000L) return@any true
            val hasDistinctProof = pull.pullId != null && prev.pullId != null && pull.pullId != prev.pullId &&
                pull.pullFingerprint != null && prev.fingerprint != null && pull.pullFingerprint != prev.fingerprint
            !hasDistinctProof && prev.rarity == rarity && prev.occ == pull.occurrenceIndex && abs(pTime - prev.at) < 10_000L
        }
    }

    companion object {
        private const val DEFAULT_TEST_IMAGE_URL =
            "https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png"

        private val VALID_WEBHOOK_RE =
            Regex("^https://(?:(?:canary|ptb)\\.)?discord(?:app)?\\.com/api/webhooks/\\d+/[A-Za-z0-9._-]+(?:\\?.*)?$", RegexOption.IGNORE_CASE)

        private val RARITIES = mapOf(
            "M" to RarityMeta("Mythique", "🔥", 0xF43F5E),
            "L" to RarityMeta("Légendaire", "⭐", 0xF5C518),
            "E" to RarityMeta("Épique", "💎", 0xA855F7),
            "R" to RarityMeta("Rare", "💠", 0x38BDF8),
            "U" to RarityMeta("Peu commune", "🔹", 0x22C55E),
            "C" to RarityMeta("Commune", "▫️", 0x9CA3AF)
        )

        fun isUsableCardImageUrl(url: String?): Boolean =
            !url.isNullOrBlank() &&
                url.startsWith("https://", ignoreCase = true) &&
                !url.contains("cdn.kyara.games/cards/")

        fun normalizeConfig(raw: DiscordConfig): DiscordConfig {
            val validRarities = raw.rarities
                .map { it.trim().uppercase() }
                .filter { it in listOf("M", "L", "E", "R") }
                .distinct()
            return raw.copy(
                mode = if (raw.mode == "relay") "relay" else "webhook",
                webhookUrl = raw.webhookUrl.trim(),
                relayUrl = raw.relayUrl.trim(),
                relayMemberKey = raw.relayMemberKey.trim(),
                displayName = raw.displayName.trim(),
                mentionUserId = raw.mentionUserId.replace(Regex("\\D"), "").take(24),
                botUsername = raw.botUsername.trim().ifBlank { "KyaraPal Mobile ✨" }.take(80),
                rarities = validRarities,
                template = raw.template.trim().ifBlank { DiscordConfig.DEFAULT_DISCORD_TEMPLATE }
            )
        }

        fun validateEndpoint(cfg: DiscordConfig): String? = validateEndpointOrReason(cfg).first

        fun validateEndpointOrReason(cfg: DiscordConfig): Pair<String?, String> {
            return if (cfg.mode == "relay") {
                val u = cfg.relayUrl.trim()
                if (!u.startsWith("https://", ignoreCase = true) || u.contains(" ")) {
                    Pair(null, "URL du relais communautaire #drop invalide (https://… requis).")
                } else Pair(u, "")
            } else {
                val wh = cfg.webhookUrl.trim()
                if (!VALID_WEBHOOK_RE.matches(wh)) {
                    Pair(null, "URL de Webhook Discord invalide (attendu : https://discord.com/api/webhooks/…).")
                } else Pair(wh, "")
            }
        }

        fun renderTemplate(template: String, cfg: DiscordConfig, drop: PullEntry, kyaraPseudo: String?, pity: Int?): String {
            val code = drop.rarity.uppercase()
            val meta = RARITIES[code] ?: RARITIES.getValue("M")
            val pseudo = cfg.displayName.ifBlank { kyaraPseudo?.takeIf { it.isNotBlank() } ?: drop.accountName }
            val mention = if (cfg.mentionUserId.isNotBlank()) "<@${cfg.mentionUserId}>" else pseudo
            val priceText = if (drop.medianPrice > 0) "${drop.medianPrice} ◆" else "N/A"
            val pityText = if (pity != null && pity >= 0) "$pity/250" else "—"
            val newBadge = if (drop.isNew) "🆕 NOUVELLE !" else "Doublon"

            var out = template.ifBlank { DiscordConfig.DEFAULT_DISCORD_TEMPLATE }
            val tokens = mapOf(
                "{pseudo}" to pseudo,
                "{account}" to drop.accountName,
                "{card}" to drop.name,
                "{rarity}" to meta.label,
                "{rarityCode}" to code,
                "{series}" to drop.series.ifBlank { "Kyara" },
                "{price}" to priceText,
                "{pack}" to drop.packName.ifBlank { "Booster" },
                "{pity}" to pityText,
                "{newBadge}" to newBadge,
                "{mention}" to mention
            )
            for ((k, v) in tokens) out = out.replace(k, v)
            return out.take(1900)
        }

        fun buildWebhookPayload(cfg: DiscordConfig, drop: PullEntry, kyaraPseudo: String?, pity: Int?): JSONObject {
            val code = drop.rarity.uppercase()
            val meta = RARITIES[code] ?: RARITIES.getValue("M")
            val pseudo = cfg.displayName.ifBlank { kyaraPseudo?.takeIf { it.isNotBlank() } ?: drop.accountName }
            val priceText = if (drop.medianPrice > 0) "${drop.medianPrice} ◆" else "N/A"
            val pityText = if (pity != null && pity >= 0) "$pity / 250" else "—"

            val fields = JSONArray().apply {
                put(JSONObject().put("name", "Rareté").put("value", "`[$code]` ${meta.label}").put("inline", true))
                put(JSONObject().put("name", "Valeur estimée").put("value", "**$priceText**").put("inline", true))
                put(JSONObject().put("name", "Pitié Mythique").put("value", "`$pityText`").put("inline", true))
                put(JSONObject().put("name", "Série").put("value", drop.series.ifBlank { "Autre" }).put("inline", true))
                put(JSONObject().put("name", "Booster").put("value", drop.packName.ifBlank { "Booster" }).put("inline", true))
                put(JSONObject().put("name", "Compte").put("value", drop.accountName).put("inline", true))
            }

            val embed = JSONObject().apply {
                put("title", "${meta.emoji} DROP ${meta.label.uppercase()} — ${drop.name}")
                if (drop.characterId > 0) put("url", "https://kyara.games/wiki/${drop.characterId}")
                put("color", meta.color)
                put("author", JSONObject().put("name", "$pseudo · Kyara.games"))
                put(
                    "description",
                    if (drop.isNew) "✨ **Nouvelle carte débloquée dans la collection !**"
                    else "📦 **Nouveau tirage enregistré par KyaraPal Mobile**"
                )
                put("fields", fields)
                put("footer", JSONObject().put("text", "KyaraPal Mobile • Partage auto #drop"))
                put("timestamp", Instant.ofEpochMilli(if (drop.pulledAt > 0) drop.pulledAt else System.currentTimeMillis()).toString())
                if (isUsableCardImageUrl(drop.image)) {
                    val imgObj = JSONObject().put("url", drop.image)
                    if (cfg.largeImage) put("image", imgObj) else put("thumbnail", imgObj)
                }
            }

            val allowedMentions = JSONObject().apply {
                put("parse", JSONArray())
                if (cfg.mentionUserId.isNotBlank()) put("users", JSONArray().put(cfg.mentionUserId))
            }

            return JSONObject().apply {
                put("username", cfg.botUsername.ifBlank { "KyaraPal Mobile ✨" })
                put("content", renderTemplate(cfg.template, cfg, drop, kyaraPseudo, pity))
                put("embeds", JSONArray().put(embed))
                put("allowed_mentions", allowedMentions)
            }
        }

        private fun pullKey(accountId: String, pull: PullEntry): String {
            return if (!pull.pullId.isNullOrBlank()) {
                "$accountId:pid:${pull.pullId}:${pull.characterId}:${pull.occurrenceIndex}"
            } else {
                "$accountId:${pull.characterId}:${pull.pulledAt}:${pull.occurrenceIndex}"
            }
        }
    }
}
