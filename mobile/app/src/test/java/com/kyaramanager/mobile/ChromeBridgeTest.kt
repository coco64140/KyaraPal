package com.kyaramanager.mobile

import com.kyaramanager.mobile.core.AccountMode
import com.kyaramanager.mobile.core.AccountStore
import com.kyaramanager.mobile.webview.BridgeWebViewHooks
import com.kyaramanager.mobile.webview.ChromeBridge
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ChromeBridgeTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun computesStaggerAndArcadeBlockingRulesAccurately() {
        assertEquals(0L, ChromeBridge.computeStaggerOffsetMs(0, 1, 15_000L))
        assertEquals(0L, ChromeBridge.computeStaggerOffsetMs(0, 3, 15_000L))
        assertEquals(5_000L, ChromeBridge.computeStaggerOffsetMs(1, 3, 15_000L))
        assertEquals(10_000L, ChromeBridge.computeStaggerOffsetMs(2, 3, 15_000L))

        assertFalse(ChromeBridge.isArcadeDoneOrBlocked(null))
        assertTrue(ChromeBridge.isArcadeDoneOrBlocked(JSONObject().put("discordBlocked", true)))
        assertTrue(ChromeBridge.isArcadeDoneOrBlocked(JSONObject().put("today", 60).put("dayCap", 60)))
        assertFalse(ChromeBridge.isArcadeDoneOrBlocked(JSONObject().put("today", 12).put("dayCap", 60).put("week", 50).put("weekCap", 300)))
    }

    @Test
    fun dispatchesSchedulerTicksOnlyToAuthenticatedEnabledNonManualAccountsWithCycleWake() {
        val store = AccountStore(tempFolder.newFolder("bridge"))
        val second = store.createAccount("Manual Alt", AccountMode.MANUAL)
        val unauth = store.createAccount("LoggedOut Alt", AccountMode.SILENT)

        // Authenticated + enabled primary account
        store.storageSet(
            "acc-1",
            "local",
            JSONObject()
                .put("settings", JSONObject().put("masterEnabled", true))
                .put("kmDashboard", JSONObject().put("authenticated", true).put("isGuest", false))
        )
        // Authenticated but MANUAL account
        store.storageSet(
            second.id,
            "local",
            JSONObject()
                .put("settings", JSONObject().put("masterEnabled", true))
                .put("kmDashboard", JSONObject().put("authenticated", true).put("isGuest", false))
        )
        // Logged-out / unauthenticated account with masterEnabled=true
        store.storageSet(unauth.id, "local", JSONObject().put("settings", JSONObject().put("masterEnabled", true)))

        val delivered = mutableListOf<Pair<String, String>>()
        val wakeTransitions = mutableListOf<Pair<String, Boolean>>()
        val nowMs = 1_000_000L
        val bridge = ChromeBridge(store, nowProvider = { nowMs })
        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean {
                delivered.add(accountId to messageJson)
                bridge.resolveReply(reqId, """{"ok":true}""", null)
                return true
            }

            override fun setCycleWake(accountId: String, active: Boolean) {
                wakeTransitions.add(accountId to active)
            }

            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) = onReady(false)
            override fun closeGamesView(accountId: String) {}
            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) {}
            override fun openKyaraUrl(accountId: String, url: String?) {}
            override fun openExternalUrl(url: String) {}
            override fun notifyUser(title: String, message: String, idPrefix: String) {}
            override fun onStateDirty() {}
        })

        assertTrue(bridge.tickScheduler())
        assertEquals(1, delivered.count { it.second.contains("km:alarm-tick") })
        assertTrue(delivered.all { it.first == "acc-1" })
        assertEquals(listOf("acc-1" to true, "acc-1" to false), wakeTransitions)

        // When no authenticated pilot is active, tickScheduler skips everything and returns false
        store.storageSet("acc-1", "local", JSONObject().put("settings", JSONObject().put("masterEnabled", false)))
        assertFalse(bridge.tickScheduler())
        bridge.dispose()
    }

    @Test
    fun suppressesSaleAndDuplicatePullNotificationsByDefault() {
        val defaultPrefs = com.kyaramanager.mobile.core.MobilePrefs()
        assertFalse(ChromeBridge.shouldShowMobileNotification("km-sold", defaultPrefs))
        assertFalse(ChromeBridge.shouldShowMobileNotification("km-buy", defaultPrefs))
        assertFalse(ChromeBridge.shouldShowMobileNotification("km-trade", defaultPrefs))
        assertFalse(ChromeBridge.shouldShowMobileNotification("km-pull", defaultPrefs))
        assertTrue(ChromeBridge.shouldShowMobileNotification("km-guard", defaultPrefs))

        val optedInMarket = defaultPrefs.copy(localMarketAlerts = true)
        assertTrue(ChromeBridge.shouldShowMobileNotification("km-sold", optedInMarket))
        assertTrue(ChromeBridge.shouldShowMobileNotification("km-buy", optedInMarket))
        assertFalse(ChromeBridge.shouldShowMobileNotification("km-pull", optedInMarket))
    }

    @Test
    fun wakesKyaraWebViewOnManualCockpitCommandsAndBalancesOverlappingWakeCounts() {
        val store = AccountStore(tempFolder.newFolder("bridge-manual"))
        val pendingReqIds = mutableListOf<String>()
        var wakeDepth = 0
        val wakeHistory = mutableListOf<Int>()
        val bridge = ChromeBridge(store)

        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean {
                pendingReqIds.add(reqId)
                return true
            }

            override fun setCycleWake(accountId: String, active: Boolean) {
                wakeDepth += if (active) 1 else -1
                wakeHistory.add(wakeDepth)
            }

            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) = onReady(false)
            override fun closeGamesView(accountId: String) {}
            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) {}
            override fun openKyaraUrl(accountId: String, url: String?) {}
            override fun openExternalUrl(url: String) {}
            override fun notifyUser(title: String, message: String, idPrefix: String) {}
            override fun onStateDirty() {}
        })

        val f1 = bridge.handleRuntimeMessage("acc-1", JSONObject().put("type", "km:cmd:open-recommended"))
        val f2 = bridge.handleRuntimeMessage("acc-1", JSONObject().put("type", "km:cmd:refresh"))
        assertEquals(listOf(1, 2), wakeHistory)
        assertEquals(2, pendingReqIds.size)

        bridge.resolveReply(pendingReqIds[0], """{"ok":true}""", null)
        assertTrue(f1.isDone)
        assertEquals(1, wakeDepth)

        bridge.resolveReply(pendingReqIds[1], """{"ok":true}""", null)
        assertTrue(f2.isDone)
        assertEquals(0, wakeDepth)
        assertEquals(listOf(1, 2, 1, 0), wakeHistory)
        bridge.dispose()
    }

    @Test
    fun serializesMultiAccountCyclesWithInterAccountGapAndRespectsSharedCooldown() {
        val store = AccountStore(tempFolder.newFolder("bridge-serial"))
        val second = store.createAccount("Alt Account", AccountMode.SILENT)

        for (id in listOf("acc-1", second.id)) {
            store.storageSet(
                id,
                "local",
                JSONObject()
                    .put("settings", JSONObject().put("masterEnabled", true))
                    .put("kmDashboard", JSONObject().put("authenticated", true).put("isGuest", false))
            )
        }

        val delivered = mutableListOf<Pair<String, String>>()
        var nowMs = 1_000_000L
        val bridge = ChromeBridge(store, nowProvider = { nowMs }, interAccountGapMs = 18_000L)
        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean {
                delivered.add(accountId to reqId)
                return true
            }

            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) = onReady(false)
            override fun closeGamesView(accountId: String) {}
            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) {}
            override fun openKyaraUrl(accountId: String, url: String?) {}
            override fun openExternalUrl(url: String) {}
            override fun notifyUser(title: String, message: String, idPrefix: String) {}
            override fun onStateDirty() {}
        })

        // 1. Only 1 account is dispatched on the initial tick even when both are due simultaneously
        assertTrue(bridge.tickScheduler())
        assertEquals(1, delivered.size)
        val firstAcc = delivered[0].first
        val firstReq = delivered[0].second

        // 2. While first account's cycle is still running, second account must NOT start
        assertFalse(bridge.tickScheduler())
        assertEquals(1, delivered.size)

        // 3. Complete first account cycle; within interAccountGapMs (18s), second account must still wait
        nowMs += 5_000L
        bridge.resolveReply(firstReq, """{"ok":true}""", null)
        nowMs += 5_000L
        assertFalse(bridge.tickScheduler())
        assertEquals(1, delivered.size)

        // 4. After interAccountGapMs elapses, second account runs cleanly
        nowMs += 15_000L
        assertTrue(bridge.tickScheduler())
        assertEquals(2, delivered.size)
        val secondAcc = delivered[1].first
        assertTrue(secondAcc != firstAcc)
        bridge.resolveReply(delivered[1].second, """{"ok":true}""", null)

        // 5. Global 429 cooldown blocks all ticks across all accounts until expiry
        nowMs += 130_000L
        bridge.sharedHub.reportCooldown(nowMs + 45_000L)
        assertFalse(bridge.tickScheduler())
        assertEquals(2, delivered.size)

        bridge.dispose()
    }

    @Test
    fun rewindsCooldownOnFailedCycleForFastRetryAndTracksCompletedBackgroundCycles() {
        val store = AccountStore(tempFolder.newFolder("bridge-retry"))
        store.updatePrefs { it.copy(batteryEcoMode = false) }
        store.storageSet(
            "acc-1",
            "local",
            JSONObject()
                .put("settings", JSONObject().put("masterEnabled", true).put("loopIntervalSec", 60))
                .put("kmDashboard", JSONObject().put("authenticated", true).put("isGuest", false))
        )
        val reqIds = mutableListOf<String>()
        var nowMs = 1_000_000L
        val bridge = ChromeBridge(store, nowProvider = { nowMs })
        bridge.attachHooks(object : BridgeWebViewHooks {
            override fun deliverMessageToAccount(accountId: String, role: String, reqId: String, messageJson: String): Boolean {
                reqIds.add(reqId)
                return true
            }
            override fun ensureGamesView(accountId: String, onReady: (Boolean) -> Unit) = onReady(false)
            override fun closeGamesView(accountId: String) {}
            override fun broadcastStorageChanged(accountId: String, area: String, changesJson: String) {}
            override fun openKyaraUrl(accountId: String, url: String?) {}
            override fun openExternalUrl(url: String) {}
            override fun notifyUser(title: String, message: String, idPrefix: String) {}
            override fun onStateDirty() {}
        })

        assertTrue(bridge.tickScheduler())
        assertEquals(1, reqIds.size)
        // Simulate failed/timed-out first cycle
        nowMs += 5_000L
        bridge.resolveReply(reqIds[0], null, "timeout")
        assertEquals(0L, bridge.lastCompletedCycleAt)
        assertEquals(0, bridge.completedBackgroundCycles)

        // At +10s it is not yet due; at +15s it retries immediately instead of waiting a full 60s
        nowMs += 10_000L
        assertFalse(bridge.tickScheduler())
        nowMs += 5_000L
        assertTrue(bridge.tickScheduler())
        assertEquals(2, reqIds.size)

        // Skipped tick should not bump completed count
        bridge.resolveReply(reqIds[1], """{"ok":true,"skipped":true}""", null)
        assertEquals(0, bridge.completedBackgroundCycles)

        // Successful cycle advances lastCompletedCycleAt & completedBackgroundCycles
        nowMs += 65_000L
        assertTrue(bridge.tickScheduler())
        nowMs += 2_000L
        bridge.resolveReply(reqIds[2], """{"ok":true,"summary":{"opened":1}}""", null)
        assertEquals(nowMs, bridge.lastCompletedCycleAt)
        assertEquals(1, bridge.completedBackgroundCycles)
        bridge.dispose()
    }

    @Test
    fun pendingMessageQueueDeduplicatesAlarmTicksAndExpiresStaleEntries() {
        val queue = com.kyaramanager.mobile.webview.PendingMessageQueue(maxSize = 3, ttlMs = 30_000L)
        queue.enqueue(com.kyaramanager.mobile.webview.PendingJsMessage("r1", "km:alarm-tick", "js1", 1_000L), 1_000L)
        queue.enqueue(com.kyaramanager.mobile.webview.PendingJsMessage("r2", "km:cmd:refresh", "js2", 5_000L), 5_000L)
        queue.enqueue(com.kyaramanager.mobile.webview.PendingJsMessage("r3", "km:alarm-tick", "js3", 10_000L), 10_000L)
        assertTrue(queue.isNotEmpty())

        // Stale r2 is filtered if drained past ttlMs relative to now; r1 was deduplicated by r3
        val drained = queue.drainValid(36_000L)
        assertEquals(listOf("r3"), drained.map { it.reqId })
        assertFalse(queue.isNotEmpty())
    }
}
