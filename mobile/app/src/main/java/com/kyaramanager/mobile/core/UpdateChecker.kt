package com.kyaramanager.mobile.core

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

interface UpdateHttpClient {
    fun get(url: String): Pair<Int, String>
}

class OkHttpUpdateClient(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()
) : UpdateHttpClient {
    override fun get(url: String): Pair<Int, String> {
        val req = Request.Builder()
            .url(url)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "KyaraPalMobile")
            .build()
        client.newCall(req).execute().use { resp ->
            return Pair(resp.code, resp.body?.string() ?: "")
        }
    }
}

class UpdateChecker(
    private val currentVersion: String,
    private val httpClient: UpdateHttpClient = OkHttpUpdateClient()
) {
    fun checkForUpdate(): UpdateInfo {
        return try {
            val (code, body) = httpClient.get(RELEASE_API_URL)
            if (code !in 200..299 || body.isBlank()) {
                return UpdateInfo(false, currentVersion, currentVersion, null, null)
            }
            parseReleaseJson(body)
        } catch (_: Exception) {
            UpdateInfo(false, currentVersion, currentVersion, null, null)
        }
    }

    fun parseReleaseJson(rawJson: String): UpdateInfo {
        val json = JSONObject(rawJson)
        val title = json.optString("name", "")
        val tagName = json.optString("tag_name", "")
        val extracted = extractVersion(title) ?: extractVersion(tagName) ?: currentVersion
        val htmlUrl = json.optString("html_url").takeIf { it.startsWith("https://") }
        val notes = parseReleaseNotes(json.optString("body", ""))

        var apkUrl: String? = null
        val assets = json.optJSONArray("assets")
        if (assets != null) {
            for (i in 0 until assets.length()) {
                val asset = assets.optJSONObject(i) ?: continue
                val name = asset.optString("name", "")
                val dl = asset.optString("browser_download_url", "")
                if (name.endsWith(".apk", ignoreCase = true) && dl.startsWith("https://")) {
                    val sizeBytes = asset.optLong("size", 0L).takeIf { it > 0L }
                    apkUrl = dl
                    extractVersion(name)?.let { assetVer ->
                        if (compareSemver(assetVer, extracted) >= 0) {
                            return UpdateInfo(
                                hasUpdate = compareSemver(assetVer, currentVersion) > 0,
                                currentVersion = currentVersion,
                                latestVersion = assetVer,
                                downloadUrl = apkUrl,
                                releaseNotesUrl = htmlUrl,
                                apkSizeBytes = sizeBytes,
                                releaseNotes = notes
                            )
                        }
                    }
                    break
                }
            }
        }

        return UpdateInfo(
            hasUpdate = compareSemver(extracted, currentVersion) > 0 && apkUrl != null,
            currentVersion = currentVersion,
            latestVersion = extracted,
            downloadUrl = apkUrl ?: htmlUrl,
            releaseNotesUrl = htmlUrl,
            releaseNotes = notes
        )
    }

    companion object {
        const val RELEASE_API_URL =
            "https://api.github.com/repos/coco64140/KyaraPal/releases/tags/mobile-latest"
        const val RELEASES_PAGE_URL =
            "https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest"

        private val VERSION_RE = Regex("v?(\\d+\\.\\d+\\.\\d+)")

        fun extractVersion(text: String?): String? =
            text?.let { VERSION_RE.find(it)?.groupValues?.getOrNull(1) }

        fun parseReleaseNotes(body: String?): List<String> {
            if (body.isNullOrBlank()) return emptyList()
            val urlOnly = Regex("^https?://\\S+$", RegexOption.IGNORE_CASE)
            return body.lineSequence()
                .map { raw ->
                    raw.trim()
                        .removePrefix("- ")
                        .removePrefix("* ")
                        .removePrefix("• ")
                        .replace(Regex("^#+\\s*"), "")
                        .replace("`", "")
                        .replace("**", "")
                        .trim()
                }
                .filter { line ->
                    line.length >= 6 &&
                        !urlOnly.matches(line) &&
                        !line.startsWith("---") &&
                        !line.startsWith("sha256", ignoreCase = true)
                }
                .distinct()
                .take(4)
                .toList()
        }

        fun compareSemver(a: String, b: String): Int {
            val pa = a.substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
            val pb = b.substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
            for (i in 0 until maxOf(pa.size, pb.size)) {
                val va = pa.getOrElse(i) { 0 }
                val vb = pb.getOrElse(i) { 0 }
                if (va != vb) return va.compareTo(vb)
            }
            return 0
        }
    }
}
