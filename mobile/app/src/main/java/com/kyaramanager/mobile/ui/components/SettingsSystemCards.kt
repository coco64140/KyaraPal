package com.kyaramanager.mobile.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyaramanager.mobile.BuildConfig
import com.kyaramanager.mobile.MobileUiState
import com.kyaramanager.mobile.core.ExtensionMigrationResult
import com.kyaramanager.mobile.core.MobileTransferCodec
import com.kyaramanager.mobile.core.MobileTransferImportResult
import com.kyaramanager.mobile.core.UpdateChecker
import com.kyaramanager.mobile.ui.theme.ObsidianColors

@Composable
fun SettingsSectionCard(title: String, content: @Composable () -> Unit) {
    val cs = MaterialTheme.colorScheme
    ElevatedCard(
        colors = CardDefaults.elevatedCardColors(containerColor = cs.surfaceContainer),
        shape = MaterialTheme.shapes.large,
        elevation = CardDefaults.elevatedCardElevation(defaultElevation = 1.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(title, color = cs.onSurface, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
fun TransferAndBackupCard(
    onScanTransferQr: () -> Unit,
    onImportTransferCode: (String) -> MobileTransferImportResult,
    onImportJson: (String) -> ExtensionMigrationResult,
    onExportJson: () -> String
) {
    val cs = MaterialTheme.colorScheme
    val clipboard = LocalClipboardManager.current
    var importText by remember { mutableStateOf("") }
    var migrationFeedback by remember { mutableStateOf<String?>(null) }

    SettingsSectionCard(title = "Transfert PC ↔ Mobile (QR & JSON)") {
        Text(
            text = "Scanne le QR code affiché dans Kyara Desktop (Préférences → Transfert vers Mobile) pour récupérer tous tes comptes, réglages, favoris, envies et Discord.",
            color = cs.onSurfaceVariant,
            fontSize = 12.sp
        )
        ExpressiveButton(
            onClick = onScanTransferQr,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Scanner un QR code (depuis PC)", fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
        }
        OutlinedTextField(
            value = importText,
            onValueChange = { importText = it },
            label = { Text("Ou colle un code KM-SYNC1 / JSON", fontSize = 12.sp) },
            singleLine = false,
            maxLines = 4,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            ExpressiveButton(
                onClick = {
                    val trimmed = importText.trim()
                    if (trimmed.startsWith(MobileTransferCodec.PREFIX)) {
                        val res = onImportTransferCode(trimmed)
                        migrationFeedback = when {
                            res.needsMoreChunks -> "QR ${res.chunkIndex}/${res.chunkTotal} enregistré."
                            res.ok -> {
                                importText = ""
                                "Transfert réussi : ${res.accountsImported} compte(s), ${res.pinnedCount} favoris, ${res.wishlistCount} envies."
                            }
                            else -> res.error ?: "Import impossible."
                        }
                    } else {
                        val res = onImportJson(importText)
                        migrationFeedback = if (res.ok) {
                            importText = ""
                            "Import réussi (${res.pinnedCount} épinglées, ${res.wishlistCount} envies)."
                        } else {
                            res.error ?: "Import impossible."
                        }
                    }
                },
                modifier = Modifier.weight(1f)
            ) {
                Text("Importer", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            OutlinedButton(
                onClick = {
                    val json = onExportJson()
                    clipboard.setText(AnnotatedString(json))
                    migrationFeedback = "Configuration copiée dans le presse-papier."
                },
                border = BorderStroke(1.dp, cs.outline),
                shape = MaterialTheme.shapes.small,
                modifier = Modifier.weight(1f)
            ) {
                Text("Exporter", color = cs.onSurface, fontSize = 13.sp)
            }
        }
        migrationFeedback?.let {
            Text(it, color = cs.onSurfaceVariant, fontSize = 12.sp)
        }
    }
}

@Composable
fun AppUpdatesCard(
    state: MobileUiState,
    onCheckUpdates: () -> Unit,
    onInstallUpdate: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    val cs = MaterialTheme.colorScheme
    SettingsSectionCard(title = "Application & Mises à jour") {
        Text(
            text = "KyaraPal Mobile v${BuildConfig.VERSION_NAME}",
            color = cs.onSurface,
            fontWeight = FontWeight.SemiBold,
            fontSize = 13.5.sp
        )
        val upd = state.updateInfo
        val progress = state.downloadProgress
        if (upd?.hasUpdate == true) {
            Text(
                text = "Mise à jour disponible : v${upd.latestVersion}",
                color = ObsidianColors.Gold,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold
            )
            if (progress != null) {
                ExpressiveWavyProgressIndicator(
                    progress = (progress / 100f).coerceIn(0f, 1f),
                    color = cs.primary,
                    trackColor = cs.outlineVariant.copy(alpha = 0.35f),
                    animateWave = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    text = "Téléchargement de l'APK : $progress %",
                    color = cs.onSurfaceVariant,
                    fontSize = 12.sp
                )
            } else {
                ExpressiveButton(
                    onClick = onInstallUpdate,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Télécharger & Installer v${upd.latestVersion}", fontWeight = FontWeight.SemiBold)
                }
                OutlinedButton(
                    onClick = { onOpenUrl(upd.downloadUrl ?: UpdateChecker.RELEASES_PAGE_URL) },
                    border = BorderStroke(1.dp, cs.outline),
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Ouvrir la page GitHub Release", color = cs.onSurfaceVariant, fontSize = 12.sp)
                }
            }
        } else {
            OutlinedButton(
                onClick = onCheckUpdates,
                border = BorderStroke(1.dp, cs.outline),
                shape = MaterialTheme.shapes.small,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Vérifier les mises à jour", color = cs.onSurface)
            }
        }
    }
}
