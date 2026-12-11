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

// Bento grid and autopilot capsule of the dashboard (split from DashboardScreen.kt).

@Composable
internal fun AsymmetricBentoGrid(
    boostersCount: Int,
    boostersMax: Int,
    bonusPacks: Int,
    pity: Int,
    cardsTransferred: Int,
    protectedDuplicates: Int,
    firstMonogram: String,
    secondMonogram: String,
    hasMultipleAccounts: Boolean,
    onOpenBooster: () -> Unit,
    onOpenTrades: () -> Unit
) {
    val cs = MaterialTheme.colorScheme
    val boosterProgress = (boostersCount.toFloat() / boostersMax.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f)
    val boosterChip = when {
        bonusPacks > 0 -> "+$bonusPacks bonus"
        boostersCount > 0 -> "Prêt"
        else -> "Recharge"
    }
    val pityClamped = pity.coerceIn(0, 250)
    val pityTargetFraction = (pityClamped / 250f).coerceIn(0f, 1f)
    val pitySweepFraction by animateFloatAsState(
        targetValue = pityTargetFraction,
        animationSpec = spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessLow),
        label = "pityRadial"
    )
    val pityPct = (pityTargetFraction * 100f).toInt()
    val pityRemaining = (250 - pityClamped).coerceAtLeast(0)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Tall Left Tile: Boosters
        Surface(
            color = cs.surfaceContainer.copy(alpha = 0.80f),
            border = BorderStroke(1.dp, cs.outlineVariant),
            shape = RoundedCornerShape(BentoRadius),
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(16.dp),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .background(cs.primaryContainer.copy(alpha = 0.85f), RoundedCornerShape(14.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Layers,
                            contentDescription = null,
                            tint = cs.primary,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Surface(
                        color = cs.surfaceContainerHigh.copy(alpha = 0.85f),
                        shape = RoundedCornerShape(999.dp)
                    ) {
                        Text(
                            text = boosterChip,
                            color = cs.onSurfaceVariant,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                        )
                    }
                }

                Column(
                    modifier = Modifier.padding(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = "Boosters prêts",
                        color = cs.onSurfaceVariant,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Row(
                        verticalAlignment = Alignment.Bottom,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = "$boostersCount",
                            color = cs.onSurface,
                            fontSize = 30.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Text(
                            text = "/ $boostersMax",
                            color = cs.onSurfaceVariant.copy(alpha = 0.72f),
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(bottom = 3.dp)
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    ExpressiveWavyProgressIndicator(
                        progress = boosterProgress,
                        color = cs.primary,
                        trackColor = cs.outlineVariant,
                        animateWave = boostersCount > 0,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                ExpressiveButton(
                    onClick = onOpenBooster,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Rounded.Bolt, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Ouvrir", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        // Right Column Stack: Pitié Mythique (Radial Ring) + Échanges
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Top Right Tile: Pitié Mythique
            Surface(
                color = cs.surfaceContainer.copy(alpha = 0.80f),
                border = BorderStroke(1.dp, cs.outlineVariant),
                shape = RoundedCornerShape(BentoRadius),
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        Text(
                            text = "Pitié Mythique",
                            color = cs.onSurfaceVariant,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1
                        )
                        Row(
                            verticalAlignment = Alignment.Bottom,
                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Text(
                                text = "$pityClamped",
                                color = cs.onSurface,
                                fontSize = 21.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "/ 250",
                                color = cs.onSurfaceVariant.copy(alpha = 0.7f),
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(bottom = 2.dp)
                            )
                        }
                        Text(
                            text = "$pityRemaining restant(s)",
                            color = cs.secondary,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1
                        )
                    }

                    Spacer(Modifier.width(6.dp))

                    Box(
                        modifier = Modifier.size(54.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        val trackColor = cs.outlineVariant
                        val arcColor = cs.secondary
                        Canvas(modifier = Modifier.fillMaxSize()) {
                            val strokePx = 5.dp.toPx()
                            drawArc(
                                color = trackColor,
                                startAngle = -90f,
                                sweepAngle = 360f,
                                useCenter = false,
                                style = Stroke(width = strokePx, cap = StrokeCap.Round)
                            )
                            drawArc(
                                color = arcColor,
                                startAngle = -90f,
                                sweepAngle = 360f * pitySweepFraction,
                                useCenter = false,
                                style = Stroke(width = strokePx, cap = StrokeCap.Round)
                            )
                        }
                        Text(
                            text = "$pityPct%",
                            color = cs.onSurface,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            // Bottom Right Tile: Échanges
            Surface(
                color = cs.surfaceContainer.copy(alpha = 0.80f),
                border = BorderStroke(1.dp, cs.outlineVariant),
                shape = RoundedCornerShape(BentoRadius),
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(RoundedCornerShape(BentoRadius))
                    .clickable(onClick = onOpenTrades)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(24.dp)
                                    .clip(CircleShape)
                                    .background(cs.primaryContainer),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(firstMonogram, color = cs.primary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                            Icon(
                                imageVector = Icons.Rounded.SwapHoriz,
                                contentDescription = null,
                                tint = cs.onSurfaceVariant,
                                modifier = Modifier.size(15.dp)
                            )
                            Box(
                                modifier = Modifier
                                    .size(24.dp)
                                    .clip(CircleShape)
                                    .background(if (hasMultipleAccounts) cs.tertiaryContainer else cs.surfaceContainerHighest),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = if (hasMultipleAccounts) secondMonogram else "·",
                                    color = if (hasMultipleAccounts) cs.tertiary else cs.onSurfaceVariant,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                            contentDescription = "Ouvrir Échanges",
                            tint = cs.onSurfaceVariant,
                            modifier = Modifier.size(18.dp)
                        )
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "Échanges",
                            color = cs.onSurface,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = "$cardsTransferred transf. · $protectedDuplicates prot.",
                            color = cs.onSurfaceVariant,
                            fontSize = 11.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun PiloteAutoCapsule(
    snap: AccountSnapshot,
    isAllScope: Boolean,
    activePilots: Int,
    totalAccounts: Int,
    canDelete: Boolean,
    onToggleMaster: (Boolean) -> Unit,
    onCycleMode: () -> Unit,
    onOpenCockpit: () -> Unit,
    onOpenKyara: () -> Unit,
    onDeleteAccount: () -> Unit
) {
    val cs = MaterialTheme.colorScheme
    val isEnabled = if (isAllScope) activePilots > 0 else snap.stats.masterEnabled
    val modeLabel = when (snap.account.mode) {
        AccountMode.SILENT -> "Silencieux"
        AccountMode.HYBRID -> "Hybride"
        AccountMode.MANUAL -> "Manuel"
    }
    val title = when {
        snap.needsLogin && !isAllScope -> "Connexion requise (${snap.account.name})"
        isAllScope && isEnabled -> "Pilote actif ($activePilots/$totalAccounts)"
        isEnabled -> "Pilote actif"
        else -> "Pilote en pause"
    }
    val subtitle = when {
        snap.needsLogin && !isAllScope -> "Ouvre Kyara Live pour te connecter"
        isAllScope -> "Synchronisation globale multi-comptes"
        else -> "Mode $modeLabel · Toucher pour changer"
    }
    val badgeBg = when {
        snap.needsLogin && !isAllScope -> ObsidianColors.WarningSoft
        isEnabled -> cs.tertiaryContainer.copy(alpha = 0.85f)
        else -> cs.surfaceContainerHigh
    }
    val badgeTint = when {
        snap.needsLogin && !isAllScope -> ObsidianColors.Warning
        isEnabled -> cs.tertiary
        else -> cs.onSurfaceVariant
    }

    Surface(
        color = cs.surfaceContainer.copy(alpha = 0.82f),
        border = BorderStroke(1.dp, cs.outlineVariant),
        shape = RoundedCornerShape(BentoRadius),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .clickable(enabled = !isAllScope && !snap.needsLogin, onClick = onCycleMode),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .background(badgeBg, RoundedCornerShape(14.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.SmartToy,
                            contentDescription = null,
                            tint = badgeTint,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = title,
                            color = cs.onSurface,
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = subtitle,
                            color = cs.onSurfaceVariant,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    if (canDelete) {
                        IconButton(
                            onClick = onDeleteAccount,
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.DeleteOutline,
                                contentDescription = "Supprimer le compte",
                                tint = cs.onSurfaceVariant.copy(alpha = 0.72f),
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                    ExpressiveSwitch(
                        checked = isEnabled,
                        onCheckedChange = onToggleMaster
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                ExpressiveTonalButton(
                    onClick = onOpenCockpit,
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = cs.surfaceContainerHigh,
                        contentColor = cs.onSurface
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Cockpit", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
                ExpressiveTonalButton(
                    onClick = onOpenKyara,
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = cs.primaryContainer,
                        contentColor = cs.primary
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Rounded.Language, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Kyara Live", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
