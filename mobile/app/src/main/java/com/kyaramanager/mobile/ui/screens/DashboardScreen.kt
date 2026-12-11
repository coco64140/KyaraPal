package com.kyaramanager.mobile.ui.screens

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Diamond
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.kyaramanager.mobile.BuildConfig
import com.kyaramanager.mobile.MobileUiState
import com.kyaramanager.mobile.core.AccountMode
import com.kyaramanager.mobile.core.AccountSnapshot
import com.kyaramanager.mobile.core.PullEntry
import com.kyaramanager.mobile.ui.components.ExpressiveButton
import com.kyaramanager.mobile.ui.components.ExpressiveMorphingLoader
import com.kyaramanager.mobile.ui.components.ExpressiveMotion
import com.kyaramanager.mobile.ui.components.ExpressiveSwitch
import com.kyaramanager.mobile.ui.components.ExpressiveTonalButton
import com.kyaramanager.mobile.ui.components.ExpressiveWavyProgressIndicator
import com.kyaramanager.mobile.ui.theme.ObsidianColors
import com.kyaramanager.mobile.ui.theme.rarityLabel
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal val BentoRadius = 28.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    state: MobileUiState,
    onSelectAccount: (String) -> Unit,
    onToggleMaster: (String, Boolean) -> Unit,
    onCycleMode: (String, AccountMode) -> Unit,
    onSyncAccount: (String) -> Unit,
    onOpenKyara: (String) -> Unit,
    onOpenCockpit: (String) -> Unit,
    onDeleteAccount: (String) -> Unit,
    onRequestAddAccount: () -> Unit,
    onRequestBatteryExemption: () -> Unit,
    onSyncAll: () -> Unit,
    onInstallUpdate: () -> Unit,
    onOpenTrades: () -> Unit = {},
    onOpenBooster: (String) -> Unit = {},
    onOpenTrophies: () -> Unit = {}
) {
    val haptics = LocalHapticFeedback.current
    val cs = MaterialTheme.colorScheme

    var scopeKey by rememberSaveable { mutableStateOf("ALL") }
    LaunchedEffect(state.snapshots.size, state.selectedAccountId) {
        if (state.snapshots.size <= 1) {
            scopeKey = state.snapshots.firstOrNull()?.account?.id ?: "ALL"
        } else if (scopeKey != "ALL" && state.snapshots.none { it.account.id == scopeKey }) {
            scopeKey = "ALL"
        }
    }

    val isAllScope = scopeKey == "ALL" && state.snapshots.size >= 2
    val scopedSnapshots = remember(state.snapshots, scopeKey, isAllScope) {
        if (isAllScope) state.snapshots
        else listOfNotNull(
            state.snapshots.firstOrNull { it.account.id == scopeKey }
                ?: state.snapshots.firstOrNull { it.account.id == state.selectedAccountId }
                ?: state.snapshots.firstOrNull()
        )
    }
    val targetSnap = scopedSnapshots.firstOrNull { !it.needsLogin } ?: scopedSnapshots.firstOrNull()
    val scopedPulls = remember(state.pulls, scopeKey, isAllScope) {
        val base = if (isAllScope) state.pulls else state.pulls.filter { it.accountId == scopeKey }
        base.take(10)
    }

    val activePilots = state.snapshots.count { it.stats.masterEnabled && !it.needsLogin }
    val totalAccounts = state.snapshots.size.coerceAtLeast(1)
    val totalChakra = scopedSnapshots.sumOf { it.stats.chakra }
    val boostersCount = scopedSnapshots.sumOf { it.stats.boostersCount }
    val boostersMax = scopedSnapshots.sumOf { it.stats.boostersMax.coerceAtLeast(1) }.coerceAtLeast(10)
    val bonusPacks = scopedSnapshots.sumOf { it.stats.bonusPacks }
    val pityValue = scopedSnapshots.maxOfOrNull { it.stats.pity } ?: 0
    val lastCycleAt = scopedSnapshots.maxOfOrNull { it.stats.lastCycleAt } ?: 0L

    var isRefreshing by remember { mutableStateOf(false) }
    LaunchedEffect(isRefreshing) {
        if (isRefreshing) {
            delay(1_100L)
            isRefreshing = false
        }
    }

    PullToRefreshBox(
        isRefreshing = isRefreshing,
        onRefresh = {
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            isRefreshing = true
            if (isAllScope) onSyncAll() else targetSnap?.let { onSyncAccount(it.account.id) } ?: onSyncAll()
        },
        modifier = Modifier.fillMaxSize()
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 108.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // 1. Minimal Open Top Bar (no hero card!)
            item {
                OpenTopBar(
                    version = BuildConfig.VERSION_NAME,
                    activePilots = activePilots,
                    totalAccounts = totalAccounts,
                    serviceRunning = state.serviceRunning,
                    isSyncing = isRefreshing,
                    onStatusClick = {
                        targetSnap?.let { onOpenCockpit(it.account.id) }
                    },
                    onSync = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        isRefreshing = true
                        if (isAllScope) onSyncAll() else targetSnap?.let { onSyncAccount(it.account.id) } ?: onSyncAll()
                    }
                )
            }

            // 2. Monumental Open-Canvas Chakra Balance floating directly on Aurora
            item {
                OpenChakraHero(
                    totalChakra = totalChakra,
                    isAllScope = isAllScope,
                    activeSnap = targetSnap,
                    lastCycleAt = lastCycleAt
                )
            }

            // 3. Account Switcher Pill Row
            item {
                AccountSwitcherPillRow(
                    snapshots = state.snapshots,
                    scopeKey = scopeKey,
                    isAllScope = isAllScope,
                    onSelectScope = { key ->
                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        scopeKey = key
                        if (key != "ALL") onSelectAccount(key)
                    },
                    onAddAccount = {
                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onRequestAddAccount()
                    }
                )
            }

            if (state.updateInfo?.hasUpdate == true) {
                item {
                    UpdateAvailableCard(
                        latestVersion = state.updateInfo.latestVersion,
                        downloadProgress = state.downloadProgress,
                        onInstallClick = onInstallUpdate
                    )
                }
            }

            if (!state.ignoringBatteryOptimizations && state.prefs.backgroundServiceEnabled && activePilots > 0) {
                item {
                    BatteryOptimizationBanner(onClick = onRequestBatteryExemption)
                }
            }

            // 4. Asymmetric M3 Expressive Bento Grid (Boosters tall tile + Pity ring / Échanges stack)
            item {
                AsymmetricBentoGrid(
                    boostersCount = boostersCount,
                    boostersMax = boostersMax,
                    bonusPacks = bonusPacks,
                    pity = pityValue,
                    cardsTransferred = state.autoTradeStatus.cardsTransferredTotal,
                    protectedDuplicates = state.autoTradeStatus.protectedDuplicateCount,
                    firstMonogram = state.snapshots.getOrNull(0)?.account?.name?.firstOrNull()?.uppercaseChar()?.toString() ?: "P",
                    secondMonogram = state.snapshots.getOrNull(1)?.account?.name?.firstOrNull()?.uppercaseChar()?.toString() ?: "S",
                    hasMultipleAccounts = state.snapshots.size >= 2,
                    onOpenBooster = {
                        val snap = targetSnap
                        if (snap != null) {
                            if (snap.needsLogin) onOpenKyara(snap.account.id)
                            else onOpenBooster(snap.account.id)
                        }
                    },
                    onOpenTrades = onOpenTrades
                )
            }

            // 5. Full-Width Pilote Auto Capsule
            if (targetSnap != null) {
                item {
                    PiloteAutoCapsule(
                        snap = targetSnap,
                        isAllScope = isAllScope,
                        activePilots = activePilots,
                        totalAccounts = totalAccounts,
                        canDelete = !isAllScope && state.snapshots.size > 1,
                        onToggleMaster = { enabled ->
                            if (isAllScope) {
                                state.snapshots.forEach { onToggleMaster(it.account.id, enabled) }
                            } else {
                                onToggleMaster(targetSnap.account.id, enabled)
                            }
                        },
                        onCycleMode = {
                            val next = when (targetSnap.account.mode) {
                                AccountMode.SILENT -> AccountMode.HYBRID
                                AccountMode.HYBRID -> AccountMode.MANUAL
                                AccountMode.MANUAL -> AccountMode.SILENT
                            }
                            onCycleMode(targetSnap.account.id, next)
                        },
                        onOpenCockpit = { onOpenCockpit(targetSnap.account.id) },
                        onOpenKyara = { onOpenKyara(targetSnap.account.id) },
                        onDeleteAccount = { onDeleteAccount(targetSnap.account.id) }
                    )
                }
            }

            // 6. Collector's Trophy Strip
            item {
                CollectorTrophyStrip(
                    pulls = scopedPulls,
                    onSeeAll = onOpenTrophies
                )
            }
        }
    }
}
