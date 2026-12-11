package com.kyaramanager.mobile.ui.screens

import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyaramanager.mobile.MobileUiState
import com.kyaramanager.mobile.core.DiscordConfig
import com.kyaramanager.mobile.core.ExtensionMigrationResult
import com.kyaramanager.mobile.core.MobilePrefs
import com.kyaramanager.mobile.core.MobileTransferImportResult
import com.kyaramanager.mobile.ui.components.AppUpdatesCard
import com.kyaramanager.mobile.ui.components.ExpressiveButton
import com.kyaramanager.mobile.ui.components.ExpressiveSwitch
import com.kyaramanager.mobile.ui.components.SettingsSectionCard
import com.kyaramanager.mobile.ui.components.TransferAndBackupCard
import com.kyaramanager.mobile.ui.theme.ObsidianColors

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    state: MobileUiState,
    onUpdatePrefs: ((MobilePrefs) -> MobilePrefs) -> Unit,
    onRequestBatteryExemption: () -> Unit,
    onOpenAppSettings: () -> Unit,
    onSaveDiscord: (DiscordConfig) -> Unit,
    onTestDiscord: (DiscordConfig, (Boolean, String) -> Unit) -> Unit,
    onScanTransferQr: () -> Unit,
    onImportTransferCode: (String) -> MobileTransferImportResult,
    onImportJson: (String) -> ExtensionMigrationResult,
    onExportJson: () -> String,
    onCheckUpdates: () -> Unit,
    onInstallUpdate: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    val cs = MaterialTheme.colorScheme
    val haptics = LocalHapticFeedback.current
    var discordDraft by remember(state.discordConfig) { mutableStateOf(state.discordConfig) }
    var discordFeedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .imePadding(),
        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            SettingsSectionCard(title = "Apparence Material 3 & Aurora") {
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    listOf(false to "Nocturne Indigo", true to "Clair Albâtre").forEachIndexed { idx, (isLight, label) ->
                        SegmentedButton(
                            selected = state.prefs.lightTheme == isLight,
                            onClick = {
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onUpdatePrefs { it.copy(lightTheme = isLight) }
                            },
                            shape = SegmentedButtonDefaults.itemShape(index = idx, count = 2)
                        ) {
                            Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
                SettingSwitchRow(
                    title = "Fond dynamique animé (Aurora)",
                    subtitle = "Halos colorés fluides en arrière-plan (coupés automatiquement en mode Économie d'énergie).",
                    checked = state.prefs.dynamicBackground,
                    onCheckedChange = { v ->
                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onUpdatePrefs { it.copy(dynamicBackground = v) }
                    }
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    SettingSwitchRow(
                        title = "Couleurs du téléphone (Material You)",
                        subtitle = "Remplace le thème Kyara Expressive par la palette de ton fond d'écran.",
                        checked = state.prefs.dynamicColor,
                        onCheckedChange = { v ->
                            haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onUpdatePrefs { it.copy(dynamicColor = v) }
                        }
                    )
                }
            }
        }

        item {
            SettingsSectionCard(title = "Arrière-plan, Batterie & Nothing OS") {
                SettingSwitchRow(
                    title = "Service persistant en arrière-plan",
                    subtitle = "Survit à la fermeture dans Récents et reste réveillé sous Doze.",
                    checked = state.prefs.backgroundServiceEnabled,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(backgroundServiceEnabled = v) } }
                )
                SettingSwitchRow(
                    title = "Mode Éco batterie (recommandé)",
                    subtitle = "Espace les cycles (120s+) et coupe les mini-jeux en veille.",
                    checked = state.prefs.batteryEcoMode,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(batteryEcoMode = v) } }
                )
                SettingSwitchRow(
                    title = "Maintien processeur étendu",
                    subtitle = "Allonge les fenêtres WakeLock (inactif en mode Éco).",
                    checked = state.prefs.keepWakeLock,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(keepWakeLock = v) } }
                )
                SettingSwitchRow(
                    title = "Notifications locales drops rares",
                    subtitle = "Alerte uniquement pour les drops auto Mythiques & Légendaires (sans spoil manuel).",
                    checked = state.prefs.localDropAlerts,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(localDropAlerts = v) } }
                )
                SettingSwitchRow(
                    title = "Notifications de ventes & achats",
                    subtitle = "Alerte à chaque vente, achat ou échange (désactivé par défaut).",
                    checked = state.prefs.localMarketAlerts,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(localMarketAlerts = v) } }
                )
                SettingSwitchRow(
                    title = "Moteur partagé en arrière-plan (expérimental)",
                    subtitle = "Quand l'app est fermée, utilise le même moteur que le bureau au lieu du moteur Android simplifié.",
                    checked = state.prefs.quickJsEngine,
                    onCheckedChange = { v -> onUpdatePrefs { it.copy(quickJsEngine = v) } }
                )

                HorizontalDivider(color = cs.outlineVariant.copy(alpha = 0.5f))

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    DiagnosticChip(
                        label = if (state.ignoringBatteryOptimizations) "Batterie : Sans restriction" else "Batterie : Optimisée",
                        ok = state.ignoringBatteryOptimizations,
                        onClick = onRequestBatteryExemption
                    )
                    DiagnosticChip(
                        label = if (state.hasNotificationPermission) "Notifs : OK" else "Notifs : Bloquées",
                        ok = state.hasNotificationPermission,
                        onClick = onOpenAppSettings
                    )
                    DiagnosticChip(
                        label = if (state.serviceRunning) "Service : Actif" else "Service : Arrêté",
                        ok = state.serviceRunning,
                        onClick = onOpenAppSettings
                    )
                }

                Text(
                    text = "Astuce Nothing OS / Android 15 : dans Infos appli → Batterie, vérifie « Sans restriction » et décoche « Mettre en pause si inutilisée ».",
                    color = cs.onSurfaceVariant,
                    fontSize = 11.5.sp,
                    lineHeight = 15.5.sp
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = onRequestBatteryExemption,
                        border = BorderStroke(
                            1.dp,
                            if (state.ignoringBatteryOptimizations) ObsidianColors.Emerald else ObsidianColors.Warning
                        ),
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            text = if (state.ignoringBatteryOptimizations) "Batterie OK" else "Désactiver éco",
                            color = if (state.ignoringBatteryOptimizations) ObsidianColors.Emerald else ObsidianColors.Warning,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    OutlinedButton(
                        onClick = onOpenAppSettings,
                        border = BorderStroke(1.dp, cs.outline),
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Infos appli (OS)", color = cs.onSurface, fontSize = 12.sp)
                    }
                }
            }
        }

        item {
            SettingsSectionCard(title = "Partage Discord #drop") {
                SettingSwitchRow(
                    title = "Activer les annonces Discord",
                    subtitle = "Publie uniquement les drops automatisés configurés (jamais de spoil manuel).",
                    checked = discordDraft.enabled,
                    onCheckedChange = { v -> discordDraft = discordDraft.copy(enabled = v) }
                )

                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    listOf("webhook" to "Webhook perso", "relay" to "Relais #drop").forEachIndexed { idx, (modeKey, label) ->
                        SegmentedButton(
                            selected = discordDraft.mode == modeKey,
                            onClick = { discordDraft = discordDraft.copy(mode = modeKey) },
                            shape = SegmentedButtonDefaults.itemShape(index = idx, count = 2)
                        ) {
                            Text(label, fontSize = 12.sp)
                        }
                    }
                }

                OutlinedTextField(
                    value = if (discordDraft.mode == "relay") discordDraft.relayUrl else discordDraft.webhookUrl,
                    onValueChange = { txt ->
                        discordDraft = if (discordDraft.mode == "relay") discordDraft.copy(relayUrl = txt)
                        else discordDraft.copy(webhookUrl = txt)
                    },
                    label = { Text(if (discordDraft.mode == "relay") "URL du relais communautaire" else "URL du Webhook Discord", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (discordDraft.mode == "relay") {
                    OutlinedTextField(
                        value = discordDraft.relayMemberKey,
                        onValueChange = { discordDraft = discordDraft.copy(relayMemberKey = it) },
                        label = { Text("Clé membre du relais (optionnelle)", fontSize = 12.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("M" to "Mythique", "L" to "Légend.", "E" to "Épique", "R" to "Rare").forEach { (code, lbl) ->
                        val active = discordDraft.rarities.contains(code)
                        FilterChip(
                            selected = active,
                            onClick = {
                                val next = if (active) discordDraft.rarities - code else discordDraft.rarities + code
                                discordDraft = discordDraft.copy(rarities = next)
                            },
                            label = { Text(lbl, fontSize = 11.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = cs.secondaryContainer,
                                selectedLabelColor = cs.onSecondaryContainer
                            )
                        )
                    }
                }

                OutlinedTextField(
                    value = discordDraft.displayName,
                    onValueChange = { discordDraft = discordDraft.copy(displayName = it) },
                    label = { Text("Pseudo affiché (optionnel)", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                SettingSwitchRow(
                    title = "Uniquement les nouvelles cartes",
                    subtitle = "Ignore les doublons déjà possédés.",
                    checked = discordDraft.onlyNewCards,
                    onCheckedChange = { discordDraft = discordDraft.copy(onlyNewCards = it) }
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    ExpressiveButton(
                        onClick = {
                            onSaveDiscord(discordDraft)
                            discordFeedback = Pair(true, "Configuration Discord enregistrée.")
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Enregistrer", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }
                    OutlinedButton(
                        onClick = {
                            onTestDiscord(discordDraft) { ok, msg -> discordFeedback = Pair(ok, msg) }
                        },
                        border = BorderStroke(1.dp, cs.outline),
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Tester Discord", color = cs.onSurface, fontSize = 13.sp)
                    }
                }

                discordFeedback?.let { (ok, msg) ->
                    Text(
                        text = msg,
                        color = if (ok) ObsidianColors.Emerald else cs.error,
                        fontSize = 12.sp
                    )
                }
            }
        }

        item {
            TransferAndBackupCard(
                onScanTransferQr = onScanTransferQr,
                onImportTransferCode = onImportTransferCode,
                onImportJson = onImportJson,
                onExportJson = onExportJson
            )
        }

        item {
            AppUpdatesCard(
                state = state,
                onCheckUpdates = onCheckUpdates,
                onInstallUpdate = onInstallUpdate,
                onOpenUrl = onOpenUrl
            )
        }
    }
}

@Composable
private fun DiagnosticChip(label: String, ok: Boolean, onClick: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    AssistChip(
        onClick = onClick,
        label = {
            Text(
                text = label,
                fontSize = 11.sp,
                color = if (ok) ObsidianColors.Emerald else ObsidianColors.Warning
            )
        },
        colors = AssistChipDefaults.assistChipColors(containerColor = cs.surfaceContainerHighest)
    )
}

@Composable
private fun SettingSwitchRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    val cs = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, color = cs.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            Text(subtitle, color = cs.onSurfaceVariant, fontSize = 11.5.sp, lineHeight = 15.5.sp)
        }
        ExpressiveSwitch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
