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

// Top of the dashboard: top bar, chakra hero and account switcher (split from DashboardScreen.kt).

@Composable
internal fun OpenTopBar(
    version: String,
    activePilots: Int,
    totalAccounts: Int,
    serviceRunning: Boolean,
    isSyncing: Boolean,
    onStatusClick: () -> Unit,
    onSync: () -> Unit
) {
    val cs = MaterialTheme.colorScheme
    val isLive = activePilots > 0 && serviceRunning
    val pillBg = if (activePilots > 0) cs.tertiaryContainer.copy(alpha = 0.72f) else cs.surfaceContainerHigh.copy(alpha = 0.75f)
    val pillText = if (activePilots > 0) cs.tertiary else cs.onSurfaceVariant

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .background(cs.primaryContainer.copy(alpha = 0.85f), RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Diamond,
                    contentDescription = null,
                    tint = cs.primary,
                    modifier = Modifier.size(20.dp)
                )
            }
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = "Kyara",
                    color = cs.onBackground,
                    fontSize = 21.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = (-0.5).sp
                )
                Text(
                    text = "v$version",
                    color = cs.onSurfaceVariant.copy(alpha = 0.72f),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.padding(bottom = 2.dp)
                )
            }
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                color = pillBg,
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .clickable(onClick = onStatusClick)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(if (isLive || activePilots > 0) ObsidianColors.Emerald else cs.outline)
                    )
                    Text(
                        text = if (isLive) "Natif · $activePilots/$totalAccounts" else "Pilotes · $activePilots/$totalAccounts",
                        color = pillText,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            val refreshInteraction = remember { MutableInteractionSource() }
            val refreshPressed by refreshInteraction.collectIsPressedAsState()
            val refreshScale by animateFloatAsState(
                targetValue = if (refreshPressed) 0.88f else 1f,
                animationSpec = ExpressiveMotion.spatialFloat,
                label = "syncBounce"
            )
            FilledTonalIconButton(
                onClick = onSync,
                interactionSource = refreshInteraction,
                colors = IconButtonDefaults.filledTonalIconButtonColors(
                    containerColor = cs.surfaceContainer.copy(alpha = 0.82f),
                    contentColor = cs.onSurfaceVariant
                ),
                modifier = Modifier
                    .size(38.dp)
                    .border(1.dp, cs.outlineVariant, CircleShape)
                    .graphicsLayer { scaleX = refreshScale; scaleY = refreshScale }
            ) {
                if (isSyncing) {
                    ExpressiveMorphingLoader(size = 18.dp, color = cs.primary)
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "Synchroniser",
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }
    }
}

@Composable
internal fun OpenChakraHero(
    totalChakra: Int,
    isAllScope: Boolean,
    activeSnap: AccountSnapshot?,
    lastCycleAt: Long
) {
    val cs = MaterialTheme.colorScheme
    val animatedChakra by animateIntAsState(
        targetValue = totalChakra,
        animationSpec = tween(durationMillis = 480),
        label = "openChakraCounter"
    )
    val formattedChakra = remember(animatedChakra) { formatNumberWithSpaces(animatedChakra) }
    val cycleTime = remember(lastCycleAt) {
        if (lastCycleAt > 0L) SimpleDateFormat("HH:mm", Locale.FRANCE).format(Date(lastCycleAt)) else null
    }
    val statusText = when {
        activeSnap == null -> "Aucun compte configuré"
        activeSnap.needsLogin && !isAllScope -> "${activeSnap.account.name} · Connexion requise"
        isAllScope -> "Solde cumulé synchronisé"
        else -> "${activeSnap.account.name} · Session active"
    }
    val chipText = when {
        activeSnap?.needsLogin == true && !isAllScope -> "Hors ligne"
        cycleTime != null -> "Cycle $cycleTime"
        else -> "Prêt"
    }
    val chipBg = if (activeSnap?.needsLogin == true && !isAllScope) ObsidianColors.WarningSoft else cs.tertiaryContainer.copy(alpha = 0.72f)
    val chipFg = if (activeSnap?.needsLogin == true && !isAllScope) ObsidianColors.Warning else cs.tertiary

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 2.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = formattedChakra,
                color = cs.onBackground,
                fontSize = 44.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = (-1.2).sp,
                fontFamily = FontFamily.SansSerif,
                maxLines = 1
            )
            Icon(
                imageVector = Icons.Rounded.Diamond,
                contentDescription = "Chakra",
                tint = cs.primary,
                modifier = Modifier
                    .size(22.dp)
                    .offset(y = (-2).dp)
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                color = chipBg,
                shape = RoundedCornerShape(999.dp)
            ) {
                Text(
                    text = chipText,
                    color = chipFg,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
            Text(
                text = statusText,
                color = cs.onSurfaceVariant,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
internal fun AccountSwitcherPillRow(
    snapshots: List<AccountSnapshot>,
    scopeKey: String,
    isAllScope: Boolean,
    onSelectScope: (String) -> Unit,
    onAddAccount: () -> Unit
) {
    val cs = MaterialTheme.colorScheme

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (snapshots.size >= 2) {
            val activeBg = if (isAllScope) cs.primaryContainer.copy(alpha = 0.85f) else cs.surfaceContainer.copy(alpha = 0.78f)
            val activeFg = if (isAllScope) cs.primary else cs.onSurfaceVariant
            val activeBorder = if (isAllScope) cs.primary.copy(alpha = 0.65f) else cs.outlineVariant

            Surface(
                color = activeBg,
                border = BorderStroke(1.dp, activeBorder),
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .clickable { onSelectScope("ALL") }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
                        snapshots.take(2).forEachIndexed { idx, s ->
                            val badgeColor = if (idx == 0) ObsidianColors.Indigo else ObsidianColors.Emerald
                            Box(
                                modifier = Modifier
                                    .size(20.dp)
                                    .clip(CircleShape)
                                    .background(badgeColor)
                                    .border(1.5.dp, cs.background, CircleShape),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = s.account.name.firstOrNull()?.uppercaseChar()?.toString() ?: "${idx + 1}",
                                    color = Color.White,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                    Text(
                        text = "Tous",
                        color = activeFg,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }

        snapshots.forEach { snap ->
            val selected = !isAllScope && (scopeKey == snap.account.id || snapshots.size == 1)
            val bg = if (selected) cs.primaryContainer.copy(alpha = 0.85f) else cs.surfaceContainer.copy(alpha = 0.78f)
            val fg = if (selected) cs.primary else cs.onSurfaceVariant
            val border = if (selected) cs.primary.copy(alpha = 0.65f) else cs.outlineVariant
            val statusColor = when {
                snap.needsLogin -> ObsidianColors.Warning
                snap.stats.masterEnabled -> ObsidianColors.Emerald
                else -> cs.outline
            }
            val monogram = snap.account.name.firstOrNull()?.uppercaseChar()?.toString() ?: "K"

            Surface(
                color = bg,
                border = BorderStroke(1.dp, border),
                shape = RoundedCornerShape(999.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .clickable { onSelectScope(snap.account.id) }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Box(modifier = Modifier.size(20.dp)) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(CircleShape)
                                .background(cs.primary.copy(alpha = 0.22f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = monogram,
                                color = cs.primary,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(statusColor)
                                .border(1.dp, cs.background, CircleShape)
                        )
                    }
                    Text(
                        text = snap.account.name,
                        color = fg,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1
                    )
                }
            }
        }

        Surface(
            color = cs.surfaceContainer.copy(alpha = 0.72f),
            border = BorderStroke(1.dp, cs.outlineVariant),
            shape = RoundedCornerShape(999.dp),
            modifier = Modifier
                .clip(RoundedCornerShape(999.dp))
                .clickable(onClick = onAddAccount)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = "Ajouter un compte",
                    tint = cs.onSurfaceVariant,
                    modifier = Modifier.size(16.dp)
                )
            }
        }
    }
}
