package com.kyaramanager.mobile.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Recycling
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyaramanager.mobile.ui.theme.ObsidianColors
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun CockpitExpressActionsCard(
    busyAction: String?,
    feedback: Pair<Boolean, String>?,
    onRunCommand: (commandType: String, label: String) -> Unit
) {
    val cs = MaterialTheme.colorScheme
    CockpitCard(title = "Actions Express") {
        ExpressiveConnectedButtonRow(
            items = listOf(
                ExpressiveConnectedItem("Cycle complet", Icons.Rounded.PlayArrow, enabled = busyAction == null) {
                    onRunCommand("km:cmd:run-cycle", "Cycle complet")
                },
                ExpressiveConnectedItem("Booster", Icons.Rounded.AutoAwesome, enabled = busyAction == null) {
                    onRunCommand("km:cmd:open-recommended", "Ouverture booster")
                }
            )
        )
        ExpressiveConnectedButtonRow(
            items = listOf(
                ExpressiveConnectedItem("Vendre", Icons.Rounded.Sell, enabled = busyAction == null) {
                    onRunCommand("km:cmd:sell-now", "Vente marché")
                },
                ExpressiveConnectedItem("Recycler", Icons.Rounded.Recycling, enabled = busyAction == null) {
                    onRunCommand("km:cmd:recycle-now", "Recyclage")
                }
            )
        )
        if (busyAction != null) {
            ExpressiveWavyLoadingBar(color = cs.primary, modifier = Modifier.fillMaxWidth())
            Text("$busyAction en cours...", color = cs.onSurfaceVariant, fontSize = 11.5.sp)
        }
        feedback?.let { (ok, msg) ->
            Text(
                text = msg,
                color = if (ok) ObsidianColors.Emerald else cs.error,
                fontSize = 12.sp
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CockpitPilotCadenceCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val masterOn = settings.optBoolean("masterEnabled", false)
    val loopSec = settings.optInt("loopIntervalSec", 45)
    val dryRun = settings.optBoolean("dryRun", false)
    val safeMode = settings.optBoolean("multiAccountSafeMode", false)

    CockpitCard(title = "Pilote & Cadence") {
        CockpitSwitchRow("Activer le pilote auto", "Exécute le cycle automatique selon ta configuration.", masterOn) {
            onPatch(JSONObject().put("masterEnabled", it))
        }
        CockpitSubLabel("Intervalle entre cycles")
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            val options = listOf(45, 60, 90, 120)
            options.forEachIndexed { idx, sec ->
                SegmentedButton(
                    selected = loopSec == sec,
                    onClick = { onPatch(JSONObject().put("loopIntervalSec", sec)) },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = options.size)
                ) {
                    Text("${sec}s", fontSize = 12.sp)
                }
            }
        }
        CockpitSwitchRow("Mode simulation (Dry Run)", "Teste la logique sans envoyer d'actions d'écriture.", dryRun) {
            onPatch(JSONObject().put("dryRun", it))
        }
        CockpitSwitchRow("Mode multi-comptes prudent", "Espace davantage les requêtes pour éviter les 429.", safeMode) {
            onPatch(JSONObject().put("multiAccountSafeMode", it))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CockpitBoostersCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val autoBooster = settings.optBoolean("autoBoosterEnabled", settings.optBoolean("autoOpenEnabled", true))
    val dailyPack = settings.optBoolean("autoOpenDailyPack", true)
    // Empty when the pack is chosen another way in the settings page.
    val strategy = if (settings.optString("autoOpenMode") in setOf("custom", "wishlist", "except", "random")) "" else settings.optString("autoBoosterStrategy", "new")
    val goldenSniper = settings.optBoolean("autoOpenGoldenSniper", true)
    val pitySniper = settings.optBoolean("autoOpenPitySniper", true)
    val useBonus = settings.optBoolean("autoOpenUseBonusPacks", false)
    val reserve = settings.optInt("autoBoosterReserveFree", 0).coerceIn(0, 10)
    val minBatch = settings.optInt("autoOpenMinBatch", 1).coerceIn(1, 10)

    CockpitCard(title = "Boosters automatiques") {
        CockpitSwitchRow("Ouverture automatique", "Ouvre les boosters gratuits en live ou API arrière-plan.", autoBooster) {
            onPatch(JSONObject().put("autoBoosterEnabled", it).put("autoOpenEnabled", it))
        }
        CockpitSwitchRow("Pack du Jour", "Récupère en priorité le booster quotidien gratuit.", dailyPack) {
            onPatch(JSONObject().put("autoOpenDailyPack", it))
        }
        CockpitSubLabel("Stratégie de choix du booster")
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            listOf("new" to "Nouvelles cartes", "ev" to "Valeur (EV)").forEachIndexed { idx, (key, label) ->
                SegmentedButton(
                    selected = strategy == key,
                    onClick = { onPatch(JSONObject().put("autoBoosterStrategy", key).put("autoOpenMode", "recommended_$key")) },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = 2)
                ) {
                    Text(label, fontSize = 12.sp)
                }
            }
        }
        CockpitSwitchRow("Sniper Golden (10e booster)", "Cible le meilleur pack pour le tirage doré.", goldenSniper) {
            onPatch(JSONObject().put("autoOpenGoldenSniper", it))
        }
        CockpitSwitchRow("Sniper Pity Mythique (250)", "Cible le meilleur pack à l'approche de la pitié.", pitySniper) {
            onPatch(JSONObject().put("autoOpenPitySniper", it))
        }
        CockpitSwitchRow("Utiliser les boosters bonus", "Consomme aussi les grants/boosters bonus stockés.", useBonus) {
            onPatch(JSONObject().put("autoOpenUseBonusPacks", it))
        }
        CockpitStepperRow("Réserve boosters gratuits", reserve, 0, 10) {
            onPatch(JSONObject().put("autoBoosterReserveFree", it))
        }
        CockpitStepperRow("Lot minimum à ouvrir", minBatch, 1, 10) {
            onPatch(JSONObject().put("autoOpenMinBatch", it))
        }
    }
}

@Composable
fun CockpitMissionsAndGamesCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val claim = settings.optBoolean("autoClaimMissionsEnabled", settings.optBoolean("autoClaimMissions", true))
    val advent = settings.optBoolean("autoClaimAdventEnabled", true)
    val games = settings.optBoolean("autoGamesEnabled", true)
    val dedicated = settings.optBoolean("autoGamesDedicatedTab", true)

    CockpitCard(title = "Missions, Avent & Salle de Jeux") {
        CockpitSwitchRow("Réclamer les missions", "Encaisse automatiquement les quêtes terminées.", claim) {
            onPatch(JSONObject().put("autoClaimMissionsEnabled", it).put("autoClaimMissions", it))
        }
        CockpitSwitchRow("Calendrier de l'Avent (Noël)", "Ouvre automatiquement la case du jour (tickets, boosters dorés, etc.).", advent) {
            onPatch(JSONObject().put("autoClaimAdventEnabled", it))
        }
        CockpitSwitchRow("Farm Salle de Jeux auto", "Joue les manches solo & Main du Jour en boucle.", games) {
            onPatch(JSONObject().put("autoGamesEnabled", it))
        }
        CockpitSwitchRow("Vue dédiée Mini-Jeux", "Isole les mini-jeux dans une WebView dédiée muette.", dedicated) {
            onPatch(JSONObject().put("autoGamesDedicatedTab", it))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CockpitRecycleCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val cs = MaterialTheme.colorScheme
    val enabled = settings.optBoolean("autoRecycleEnabled", true)
    val selectedRarities = jsonStringSet(settings.optJSONArray("autoRecycleRarities"), setOf("C", "U", "R"))
    val keepCopies = settings.optInt("autoRecycleKeepCopies", 1).coerceIn(1, 5)
    val maxNetMap = settings.optJSONObject("autoRecycleMaxNetByRarity") ?: JSONObject()

    CockpitCard(title = "Auto-Recyclage intelligent") {
        CockpitSwitchRow("Recycler les doublons faibles", "Transforme en Chakra les doubles peu rentables au marché.", enabled) {
            onPatch(JSONObject().put("autoRecycleEnabled", it))
        }
        CockpitSubLabel("Raretés éligibles")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("C", "U", "R", "E").forEach { r ->
                val active = r in selectedRarities
                FilterChip(
                    selected = active,
                    onClick = {
                        val next = if (active) selectedRarities - r else selectedRarities + r
                        onPatch(JSONObject().put("autoRecycleRarities", JSONArray(next.toList())))
                    },
                    label = { Text(r, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = cs.secondaryContainer,
                        selectedLabelColor = cs.onSecondaryContainer
                    )
                )
            }
        }
        CockpitStepperRow("Exemplaires à conserver", keepCopies, 1, 5) {
            onPatch(JSONObject().put("autoRecycleKeepCopies", it))
        }
        HorizontalDivider(color = cs.outlineVariant.copy(alpha = 0.4f))
        CockpitSubLabel("Seuil gain net max par rareté (Issue #8)")
        listOf("C" to "Commune (C)", "U" to "Peu comm. (U)", "R" to "Rare (R)", "E" to "Épique (E)").forEach { (code, label) ->
            val curVal = maxNetMap.optInt(code, 0)
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(label, color = cs.onSurface, fontSize = 12.5.sp, modifier = Modifier.weight(1f))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(
                        onClick = {
                            val nextMap = JSONObject(maxNetMap.toString()).apply { remove(code) }
                            onPatch(JSONObject().put("autoRecycleMaxNetByRarity", nextMap))
                        },
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text(if (curVal <= 0) "Auto" else "Reset", fontSize = 11.sp, color = if (curVal <= 0) cs.primary else cs.onSurfaceVariant)
                    }
                    StepMiniButton(Icons.Rounded.Remove, enabled = curVal > 0) {
                        val nextVal = (curVal - 1).coerceAtLeast(0)
                        val nextMap = JSONObject(maxNetMap.toString())
                        if (nextVal <= 0) nextMap.remove(code) else nextMap.put(code, nextVal)
                        onPatch(JSONObject().put("autoRecycleMaxNetByRarity", nextMap))
                    }
                    Text(
                        text = if (curVal > 0) "$curVal ◆" else "Auto",
                        color = ObsidianColors.Gold,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                    StepMiniButton(Icons.Rounded.Add, enabled = curVal < 500) {
                        val nextMap = JSONObject(maxNetMap.toString()).put(code, (curVal + 1).coerceAtMost(500))
                        onPatch(JSONObject().put("autoRecycleMaxNetByRarity", nextMap))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CockpitSellCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val cs = MaterialTheme.colorScheme
    val enabled = settings.optBoolean("autoSellEnabled", true)
    val sellMode = settings.optString("autoSellMode", "adaptive")
    val rarities = jsonStringSet(settings.optJSONArray("autoSellRarities"), setOf("C", "U", "R", "E"))
    val maxListings = settings.optInt("autoSellMaxListings", 10).coerceIn(1, 10)
    val durationHours = settings.optInt("autoSellDurationHours", 12)
    val turbo = settings.optBoolean("autoSellTurboLiquidity", true)
    val crashProt = settings.optBoolean("autoSellCrashProtection", true)

    CockpitCard(title = "Auto-Vente marché") {
        CockpitSwitchRow("Mise en vente automatique", "Liste les doublons rentables au prix optimal.", enabled) {
            onPatch(JSONObject().put("autoSellEnabled", it))
        }
        CockpitSubLabel("Profil tarifaire")
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            listOf("adaptive" to "Adapt.", "fast" to "Rapide", "normal" to "Normal", "patient" to "Patient")
                .forEachIndexed { idx, (key, lbl) ->
                    SegmentedButton(
                        selected = sellMode == key,
                        onClick = { onPatch(JSONObject().put("autoSellMode", key)) },
                        shape = SegmentedButtonDefaults.itemShape(index = idx, count = 4)
                    ) {
                        Text(lbl, fontSize = 11.5.sp)
                    }
                }
        }
        CockpitSubLabel("Raretés en vente")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("C", "U", "R", "E", "L", "M").forEach { r ->
                val active = r in rarities
                FilterChip(
                    selected = active,
                    onClick = {
                        val next = if (active) rarities - r else rarities + r
                        onPatch(
                            JSONObject()
                                .put("autoSellRarities", JSONArray(next.toList()))
                                .put("autoSellIncludeL", "L" in next)
                                .put("autoSellIncludeM", "M" in next)
                        )
                    },
                    label = { Text(r, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = cs.secondaryContainer,
                        selectedLabelColor = cs.onSecondaryContainer
                    )
                )
            }
        }
        CockpitStepperRow("Plafond d'annonces actives", maxListings, 1, 10) {
            onPatch(JSONObject().put("autoSellMaxListings", it))
        }
        CockpitSubLabel("Durée des annonces")
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            val durations = listOf(12, 24, 48)
            durations.forEachIndexed { idx, hrs ->
                SegmentedButton(
                    selected = durationHours == hrs,
                    onClick = { onPatch(JSONObject().put("autoSellDurationHours", hrs)) },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = durations.size)
                ) {
                    Text("${hrs}h", fontSize = 12.sp)
                }
            }
        }
        CockpitSwitchRow("Liquidité Turbo", "Favorise la rotation rapide sous faible profit net.", turbo) {
            onPatch(JSONObject().put("autoSellTurboLiquidity", it))
        }
        CockpitSwitchRow("Protection anti-krach", "Bloque la vente si le cours actuel s'effondre.", crashProt) {
            onPatch(JSONObject().put("autoSellCrashProtection", it))
        }
    }
}

@Composable
fun CockpitBuyAndWishlistCard(settings: JSONObject, onPatch: (JSONObject) -> Unit) {
    val wishlistAuto = settings.optBoolean("wishlistAutoBuyEnabled", false)
    val flipAuto = settings.optBoolean("autoMarketEnabled", settings.optBoolean("autoBuyFlipEnabled", false))
    val missingAuto = settings.optBoolean("autoBuyMissingEnabled", false)
    val renaissanceFocus = settings.optBoolean("renaissanceFocusEnabled", false)
    val reserve = settings.optInt("autoMarketReserveChakra", settings.optInt("autoBuyMinChakraReserve", 200)).coerceIn(0, 5000)

    CockpitCard(title = "Auto-Achat & Renaissance") {
        CockpitSwitchRow("Auto-achat Wishlist", "Achète tes cartes surveillées dans leur budget.", wishlistAuto) {
            onPatch(JSONObject().put("wishlistAutoBuyEnabled", it))
        }
        CockpitSwitchRow("Flip marché auto", "Achète les bonnes affaires rentables à la revente.", flipAuto) {
            onPatch(JSONObject().put("autoMarketEnabled", it).put("autoBuyFlipEnabled", it))
        }
        CockpitSwitchRow("Complétion cartes manquantes", "Complète ta collection à petit budget.", missingAuto) {
            onPatch(JSONObject().put("autoBuyMissingEnabled", it))
        }
        CockpitSwitchRow("Priorité Renaissance", "Oriente les boosters et cibles vers la Renaissance.", renaissanceFocus) {
            onPatch(JSONObject().put("renaissanceFocusEnabled", it))
        }
        CockpitStepperRow("Réserve minimale Chakra", reserve, 0, 5000, step = 50, suffix = " ◆") {
            onPatch(JSONObject().put("autoMarketReserveChakra", it).put("autoBuyMinChakraReserve", it))
        }
    }
}

@Composable
private fun CockpitCard(title: String, content: @Composable () -> Unit) {
    val cs = MaterialTheme.colorScheme
    ElevatedCard(
        colors = CardDefaults.elevatedCardColors(containerColor = cs.surfaceContainer),
        shape = MaterialTheme.shapes.large,
        elevation = CardDefaults.elevatedCardElevation(defaultElevation = 1.5.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(title, color = cs.onSurface, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
private fun CockpitSubLabel(text: String) {
    Text(
        text = text,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        fontSize = 11.5.sp,
        fontWeight = FontWeight.SemiBold
    )
}

@Composable
private fun CockpitSwitchRow(title: String, subtitle: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    val cs = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, color = cs.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            Text(subtitle, color = cs.onSurfaceVariant, fontSize = 11.5.sp, lineHeight = 15.sp)
        }
        ExpressiveSwitch(checked = checked, onCheckedChange = onCheckedChange)
    }
}

@Composable
private fun CockpitStepperRow(
    label: String,
    value: Int,
    min: Int,
    max: Int,
    step: Int = 1,
    suffix: String = "",
    onChange: (Int) -> Unit
) {
    val cs = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, color = cs.onSurface, fontSize = 12.5.sp, modifier = Modifier.weight(1f))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StepMiniButton(Icons.Rounded.Remove, enabled = value > min) { onChange((value - step).coerceAtLeast(min)) }
            Text("$value$suffix", color = cs.onSurface, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            StepMiniButton(Icons.Rounded.Add, enabled = value < max) { onChange((value + step).coerceAtMost(max)) }
        }
    }
}

@Composable
private fun StepMiniButton(icon: androidx.compose.ui.graphics.vector.ImageVector, enabled: Boolean, onClick: () -> Unit) {
    FilledTonalIconButton(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.size(30.dp)
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp))
    }
}

private fun jsonStringSet(arr: JSONArray?, fallback: Set<String>): Set<String> {
    if (arr == null) return fallback
    val out = linkedSetOf<String>()
    for (i in 0 until arr.length()) {
        val v = arr.optString(i).trim().uppercase()
        if (v.isNotBlank()) out.add(v)
    }
    return out
}
