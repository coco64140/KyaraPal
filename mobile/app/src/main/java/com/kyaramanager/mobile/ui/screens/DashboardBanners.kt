package com.kyaramanager.mobile.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyaramanager.mobile.core.MobileAutoTradeStatus
import com.kyaramanager.mobile.ui.components.ExpressiveButton
import com.kyaramanager.mobile.ui.components.ExpressiveWavyProgressIndicator
import com.kyaramanager.mobile.ui.theme.ObsidianColors

@Composable
fun SynergyBannerCard(status: MobileAutoTradeStatus, onClick: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Surface(
        color = cs.surfaceContainerHigh.copy(alpha = 0.82f),
        border = BorderStroke(1.dp, cs.tertiary.copy(alpha = 0.35f)),
        shape = RoundedCornerShape(20.dp),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Rounded.SwapHoriz, contentDescription = null, tint = cs.tertiary, modifier = Modifier.size(20.dp))
                Column {
                    Text("Synergie Inter-Comptes", color = cs.onSurface, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        text = "${status.cardsTransferredTotal} transférée(s) · ${status.protectedDuplicateCount} protégée(s)",
                        color = cs.onSurfaceVariant,
                        fontSize = 11.sp
                    )
                }
            }
            Text("Ouvrir →", color = cs.tertiary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
fun UpdateAvailableCard(
    latestVersion: String,
    downloadProgress: Int?,
    onInstallClick: () -> Unit
) {
    val cs = MaterialTheme.colorScheme
    Surface(
        color = cs.primaryContainer.copy(alpha = 0.55f),
        border = BorderStroke(1.dp, cs.primary.copy(alpha = 0.6f)),
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Rounded.SystemUpdate, contentDescription = null, tint = cs.primary, modifier = Modifier.size(22.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("Mise à jour v$latestVersion disponible", color = cs.onSurface, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    Text(
                        text = if (downloadProgress != null) "Téléchargement en cours : $downloadProgress %" else "Installation directe en 1 clic dans l'app.",
                        color = cs.onSurfaceVariant,
                        fontSize = 11.5.sp
                    )
                }
            }
            if (downloadProgress != null) {
                ExpressiveWavyProgressIndicator(
                    progress = (downloadProgress / 100f).coerceIn(0f, 1f),
                    color = cs.primary,
                    trackColor = cs.outlineVariant.copy(alpha = 0.35f),
                    animateWave = true,
                    modifier = Modifier.fillMaxWidth()
                )
            } else {
                ExpressiveButton(onClick = onInstallClick, modifier = Modifier.fillMaxWidth()) {
                    Text("Télécharger & Installer v$latestVersion", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
            }
            Spacer(Modifier.height(1.dp))
        }
    }
}

@Composable
fun BatteryOptimizationBanner(onClick: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Surface(
        color = ObsidianColors.WarningSoft,
        border = BorderStroke(1.dp, ObsidianColors.Warning.copy(alpha = 0.5f)),
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(Icons.Rounded.BatteryChargingFull, contentDescription = null, tint = ObsidianColors.Warning, modifier = Modifier.size(22.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text("Autoriser le farming écran éteint", color = cs.onSurface, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    text = "Touchez ici pour passer KyaraPal en « Sans restriction » sur Android / Nothing OS.",
                    color = cs.onSurfaceVariant,
                    fontSize = 11.5.sp
                )
            }
        }
    }
}
