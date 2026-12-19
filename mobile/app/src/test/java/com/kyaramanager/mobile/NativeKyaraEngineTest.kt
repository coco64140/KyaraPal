package com.kyaramanager.mobile

import com.kyaramanager.mobile.core.AccountStore
import com.kyaramanager.mobile.service.NativeKyaraEngine
import com.kyaramanager.mobile.service.NativeKyaraPlanner
import com.kyaramanager.mobile.webview.BridgeWebViewHooks
import com.kyaramanager.mobile.webview.ChromeBridge
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.util.concurrent.CompletableFuture

class NativeKyaraEngineTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun selectsDailyAndRecommendedOrSniperBoosterPlanRespectingReserveAndMinBatch() {
        val bootstrap = JSONObject()
            .put(
                "packs",
                JSONObject().put(
                    "limits",
                    JSONObject().put("daily", JSONObject().put("used", 0).put("perDay", 1).put("left", 1))
                )
            )
            .put(
                "me",
                JSONObject()
                    .put("freePacks", 4)
                    .put("freePacksMax", 10)
                    .put("pity", 10)
                    .put("goldenIn", 1)
                    .put("grants", JSONObject().put("bonus-pack", 2))
            )
        val cachedDash = JSONObject().put(
            "boosters",
            JSONObject()
                .put(
                    "all",
                    JSONArray()
                        .put(JSONObject().put("packId", "daily").put("name", "Pack du jour").put("canOpenNow", true))
                        .put(JSONObject().put("packId", "standard").put("name", "Standard").put("usesFreePacks", true))
                        .put(JSONObject().put("packId", "prestige").put("name", "Prestige").put("usesFreePacks", true))
                )
                .put("recommendedGolden", JSONObject().put("packId", "prestige").put("name", "Prestige").put("usesFreePacks", true))
                .put("recommendedPity", JSONObject().put("packId", "prestige").put("name", "Prestige").put("usesFreePacks", true))
        )
        val settings = JSONObject()
            .put("autoBoosterReserveFree", 1)
            .put("autoOpenMinBatch", 5)

        val daily = NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = true)
        assertNotNull(daily)
        assertEquals("daily", daily?.packId)
        assertEquals(1, daily?.count)

        // When daily limit left == 0, daily pack must return null even if stale cache says canOpenNow
        bootstrap.getJSONObject("packs").getJSONObject("limits").getJSONObject("daily").put("left", 0)
        assertNull(NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = true))

        // Golden next forces exact 1 sniper pull on recommendedGolden even though freePacks (4) < minBatch (5)
        val sniper = NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = false)
        assertNotNull(sniper)
        assertEquals("prestige", sniper?.packId)
        assertEquals(1, sniper?.count)

        // At pity 249 nothing opens, not even the daily: the guaranteed Mythic is opened by hand
        bootstrap.getJSONObject("me").put("pity", 249)
        bootstrap.getJSONObject("packs").getJSONObject("limits").getJSONObject("daily").put("left", 1)
        assertNull(NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = true))
        assertNull(NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = false))

        // With reserve exceeding freePacks and no sniper/full gauge, returns null
        val highReserveSettings = JSONObject().put("autoBoosterReserveFree", 5).put("autoOpenMinBatch", 1)
        bootstrap.getJSONObject("me").put("pity", 10).put("goldenIn", 5)
        assertNull(NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, highReserveSettings, dailyOnly = false))
    }

    @Test
    fun followsThePlayersBoosterChoice() {
        val bootstrap = JSONObject().put(
            "me",
            JSONObject().put("freePacks", 4).put("freePacksMax", 10).put("pity", 10).put("goldenIn", 1)
        )
        fun pack(id: String) = JSONObject().put("packId", id).put("name", id).put("canOpenNow", true).put("usesFreePacks", true)
        val cachedDash = JSONObject().put(
            "boosters",
            JSONObject()
                .put("all", JSONArray().put(pack("daily")).put(pack("a")).put(pack("b").put("wishlistCards", 3).put("wishlistChance", 0.0001)).put(pack("c").put("wishlistCards", 3).put("wishlistChance", 0.002)))
                .put("recommendedGolden", pack("a"))
        )
        fun pick(settings: JSONObject) =
            NativeKyaraEngine.selectNativeBoosterPlan(bootstrap, cachedDash, settings, dailyOnly = false)?.packId

        assertEquals("c", pick(JSONObject().put("autoOpenMode", "custom").put("autoOpenCustomPackId", "c")))
        assertEquals("c", pick(JSONObject().put("autoOpenMode", "wishlist")))
        val except = JSONObject().put("autoOpenMode", "except")
        assertEquals("b", pick(except.put("autoOpenExcludedPackIds", JSONArray().put("a"))))
        assertNull(pick(except.put("autoOpenExcludedPackIds", JSONArray().put("a").put("b").put("c"))))
        repeat(20) { assertTrue(pick(JSONObject().put("autoOpenMode", "random")) in setOf("a", "b", "c")) }
    }

    @Test
    fun formatsAdventRewardsAccurately() {
        assertEquals(
            "Boosters bonus x5, 1x Booster doré, 30 tickets arcade",
            NativeKyaraPlanner.formatAdventGift(
                JSONObject()
                    .put("tickets", 30)
                    .put("bonusPacks", 5)
                    .put("grant", JSONObject().put("pack", "golden").put("count", 1))
            )
        )
    }

    @Test
    fun selectsSafeRecycleCandidatesExcludingPinnedAndActiveListings() {
        val collection = JSONArray()
            .put(JSONObject().put("characterId", 101).put("qty", 4))
            .put(JSONObject().put("characterId", 102).put("qty", 3))
            .put(JSONObject().put("characterId", 103).put("qty", 2))
        val activeListings = JSONArray()
            .put(JSONObject().put("characterId", 101).put("status", "active").put("qty", 1))
        val cachedDash = JSONObject().put(
            "duplicates",
            JSONArray()
                .put(JSONObject().put("characterId", 101).put("name", "Alpha").put("rarity", "C").put("canAutoRecycle", true))
                .put(JSONObject().put("characterId", 102).put("name", "Beta").put("rarity", "U").put("canAutoRecycle", true))
                .put(JSONObject().put("characterId", 103).put("name", "Gamma").put("rarity", "M").put("verdict", "VENDRE"))
        )
        val settings = JSONObject()
            .put("autoRecycleKeepCopies", 1)
            .put("autoRecycleRarities", JSONArray().put("C").put("U"))

        val candidates = NativeKyaraEngine.selectSafeRecycleCandidates(
            collection = collection,
            activeListings = activeListings,
            cachedDashboard = cachedDash,
            pinnedIds = setOf(102),
            settings = settings
        )
        assertEquals(1, candidates.size)
        assertEquals(101, candidates[0].characterId)
        assertEquals(2, candidates[0].qty) // 4 owned - 1 kept - 1 active listing = 2
    }

    @Test
    fun routesToNativeHeadlessCycleWhenWebViewHostIsDetached() {
        val store = AccountStore(tempFolder.newFolder("bridge-native"))
        store.storageSet(
            "acc-1",
            "local",
            JSONObject()
                .put("settings", JSONObject().put("masterEnabled", true))
                .put("kmDashboard", JSONObject().put("authenticated", true).put("isGuest", false))
        )
        var nativeCalls = 0
        var webViewCalls = 0
        val bridge = ChromeBridge(store, nowProvider = { 1_000_000L })
        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean {
                webViewCalls++
                return true
            }
            override fun hasAttachedWebViewHost(): Boolean = false
            override fun runNativeHeadlessCycle(accountId: String): CompletableFuture<String?> {
                nativeCalls++
                return CompletableFuture.completedFuture("""{"ok":true,"native":true,"summary":{"opened":1}}""")
            }
            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) = onReady(false)
            override fun closeGamesView(accountId: String) {}
            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) {}
            override fun openKyaraUrl(accountId: String, url: String?) {}
            override fun openExternalUrl(url: String) {}
            override fun openCockpitTab(accountId: String) {}
            override fun notifyUser(title: String, message: String, idPrefix: String) {}
            override fun onStateDirty() {}
        })

        assertTrue(bridge.tickScheduler())
        assertEquals(1, nativeCalls)
        assertEquals(0, webViewCalls)
        assertTrue(bridge.lastCycleWasNative)

        // Verify handleSyncSiteAuth persists token & cookie
        bridge.handleSyncSiteAuth("acc-1", """{"token":"tok123","deviceId":"dev1"}""")
        val auth = store.storageGet("acc-1", "local", "kmNativeAuth").optJSONObject("kmNativeAuth")
        assertNotNull(auth)
        assertEquals("tok123", auth?.optString("token"))
        assertFalse(bridge.tickScheduler()) // Already ticked cleanly within interval
        bridge.dispose()
    }
}
