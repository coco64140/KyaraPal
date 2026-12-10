package com.kyaramanager.mobile.core

import org.json.JSONArray
import org.json.JSONObject

object ExtensionMigration {
    fun parseAndPrepare(rawJson: String): Triple<ExtensionMigrationResult, JSONObject?, JSONObject?> {
        val trimmed = rawJson.trim()
        if (trimmed.isEmpty()) {
            return Triple(
                ExtensionMigrationResult(ok = false, error = "Colle le JSON copié depuis l’extension Chrome ou Desktop."),
                null,
                null
            )
        }
        val parsed = try {
            JSONObject(trimmed)
        } catch (_: Exception) {
            return Triple(
                ExtensionMigrationResult(ok = false, error = "JSON invalide — vérifie le texte collé."),
                null,
                null
            )
        }

        val hasFormat = parsed.optString("format") == "km-extension-migration-v1"
        val rawSettings = parsed.optJSONObject("settings") ?: run {
            val looksLikeSettings = parsed.has("autoSellEnabled") || parsed.has("autoBoosterEnabled") || parsed.has("masterEnabled")
            if (!hasFormat && looksLikeSettings) parsed else null
        } ?: return Triple(
            ExtensionMigrationResult(ok = false, error = "Aucun réglage KyaraPal ou Kyara Manager trouvé dans ce JSON."),
            null,
            null
        )

        val sanitizedSettings = JSONObject(rawSettings.toString()).apply {
            remove("masterEnabled")
        }

        val pinned = JSONArray()
        val seenPinned = HashSet<Int>()
        parsed.optJSONArray("pinnedCards")?.let { arr ->
            for (i in 0 until arr.length()) {
                val n = arr.optInt(i, -1)
                if (n > 0 && seenPinned.add(n)) pinned.put(n)
            }
        }

        val wishlist = JSONArray()
        parsed.optJSONArray("wishlist")?.let { arr ->
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i)
                if (item != null) wishlist.put(item)
            }
        }

        val bundle = JSONObject().apply {
            put("settings", sanitizedSettings)
            if (pinned.length() > 0) put("kmPinnedCards", pinned)
            if (wishlist.length() > 0) put("kmWishlist", wishlist)
        }
        val result = ExtensionMigrationResult(
            ok = true,
            settingsJson = sanitizedSettings.toString(),
            pinnedCount = pinned.length(),
            wishlistCount = wishlist.length()
        )
        return Triple(result, bundle, sanitizedSettings)
    }

    fun exportBundle(localMap: JSONObject): String = JSONObject().apply {
        put("format", "km-extension-migration-v1")
        put("exportedAt", System.currentTimeMillis())
        put("settings", localMap.optJSONObject("settings") ?: JSONObject())
        put("pinnedCards", localMap.optJSONArray("kmPinnedCards") ?: JSONArray())
        put("wishlist", localMap.optJSONArray("kmWishlist") ?: JSONArray())
    }.toString(2)

    fun discordFromJson(obj: JSONObject): DiscordConfig {
        val raritiesArr = obj.optJSONArray("rarities")
        val rarities = if (raritiesArr != null) {
            (0 until raritiesArr.length()).mapNotNull { raritiesArr.optString(it).takeIf { s -> s.isNotBlank() } }
        } else {
            listOf("M", "L")
        }
        return DiscordConfig(
            enabled = obj.optBoolean("enabled", false),
            mode = obj.optString("mode", "webhook"),
            webhookUrl = obj.optString("webhookUrl", ""),
            relayUrl = obj.optString("relayUrl", ""),
            relayMemberKey = obj.optString("relayMemberKey", ""),
            displayName = obj.optString("displayName", ""),
            mentionUserId = obj.optString("mentionUserId", ""),
            botUsername = obj.optString("botUsername", "Kyara Manager Mobile ✨"),
            rarities = rarities,
            onlyNewCards = obj.optBoolean("onlyNewCards", false),
            largeImage = obj.optBoolean("largeImage", false),
            template = obj.optString("template", DiscordConfig.DEFAULT_DISCORD_TEMPLATE)
        )
    }

    fun discordToJson(cfg: DiscordConfig): JSONObject = JSONObject().apply {
        put("enabled", cfg.enabled)
        put("mode", cfg.mode)
        put("webhookUrl", cfg.webhookUrl)
        put("relayUrl", cfg.relayUrl)
        put("relayMemberKey", cfg.relayMemberKey)
        put("displayName", cfg.displayName)
        put("mentionUserId", cfg.mentionUserId)
        put("botUsername", cfg.botUsername)
        put("rarities", JSONArray(cfg.rarities))
        put("onlyNewCards", cfg.onlyNewCards)
        put("largeImage", cfg.largeImage)
        put("template", cfg.template)
    }
}
