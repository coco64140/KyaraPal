package com.kyaramanager.mobile.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.kyaramanager.mobile.R
import com.kyaramanager.mobile.core.PullEntry
import com.kyaramanager.mobile.core.UpdateInfo
import com.kyaramanager.mobile.ui.MainActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object KyaraNotificationHelper {
    const val CHANNEL_FARMING_ID = "kyara_farming_status"
    const val CHANNEL_DROPS_ID = "kyara_rare_drops"
    const val CHANNEL_UPDATES_ID = "kyara_app_updates"
    const val FG_NOTIFICATION_ID = 1001
    const val UPDATE_NOTIFICATION_ID = 1002
    const val EXTRA_OPEN_UPDATE_DIALOG = "open_update_dialog"

    const val ACTION_SYNC_ALL = "com.kyaramanager.mobile.action.SYNC_ALL"
    const val ACTION_TOGGLE_PAUSE = "com.kyaramanager.mobile.action.TOGGLE_PAUSE"
    const val ACTION_STOP_SERVICE = "com.kyaramanager.mobile.action.STOP_SERVICE"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return

        val statusChannel = NotificationChannel(
            CHANNEL_FARMING_ID,
            "Pilote Kyara en arrière-plan",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Statut en direct des comptes Kyara et total de Chakra."
            setShowBadge(false)
        }

        val dropChannel = NotificationChannel(
            CHANNEL_DROPS_ID,
            "Drops rares & Mythiques",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alertes instantanées lors d'un drop Mythique ou Légendaire."
        }

        val updatesChannel = NotificationChannel(
            CHANNEL_UPDATES_ID,
            "Mises à jour KyaraPal",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Prévient lorsqu'une nouvelle version APK est disponible."
        }

        nm.createNotificationChannel(statusChannel)
        nm.createNotificationChannel(dropChannel)
        nm.createNotificationChannel(updatesChannel)
    }

    fun buildForegroundNotification(
        context: Context,
        activePilots: Int,
        totalAccounts: Int,
        totalChakra: Int,
        ecoMode: Boolean,
        lastCycleAtMs: Long = 0L,
        lastCycleWasNative: Boolean = false
    ): Notification {
        ensureChannels(context)
        val openIntent = PendingIntent.getActivity(
            context,
            10,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val syncIntent = serviceActionIntent(context, ACTION_SYNC_ALL, 11)
        val pauseIntent = serviceActionIntent(context, ACTION_TOGGLE_PAUSE, 12)
        val stopIntent = serviceActionIntent(context, ACTION_STOP_SERVICE, 13)

        val title = if (activePilots > 0) {
            "Pilote actif · $activePilots/$totalAccounts compte(s)"
        } else {
            "KyaraPal en veille · $totalAccounts compte(s)"
        }
        val ecoSuffix = if (ecoMode) " · Éco" else ""
        val cycleSuffix = if (lastCycleAtMs > 0L) {
            val hhmm = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(lastCycleAtMs))
            val modeTag = if (lastCycleWasNative) "Natif" else "Actif"
            " · $modeTag $hhmm"
        } else {
            " · En veille active"
        }
        val text = "Chakra total : $totalChakra ◆$ecoSuffix$cycleSuffix"

        return NotificationCompat.Builder(context, CHANNEL_FARMING_ID)
            .setSmallIcon(R.drawable.ic_stat_kyara)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setUsesChronometer(false)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(openIntent)
            .addAction(0, "Sync", syncIntent)
            .addAction(0, if (activePilots > 0) "Pause" else "Reprendre", pauseIntent)
            .addAction(0, "Arrêter", stopIntent)
            .build()
    }

    fun notifyRareDrop(context: Context, pull: PullEntry) {
        ensureChannels(context)
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val openIntent = PendingIntent.getActivity(
            context,
            20,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val label = if (pull.rarity == "M") "Mythique" else "Légendaire"
        val newTag = if (pull.isNew) "NOUVELLE · " else ""
        val priceTag = if (pull.medianPrice > 0) " · ${pull.medianPrice} ◆" else ""
        val notification = NotificationCompat.Builder(context, CHANNEL_DROPS_ID)
            .setSmallIcon(R.drawable.ic_stat_kyara)
            .setContentTitle("Drop $label : ${pull.name}")
            .setContentText("$newTag${pull.packName} (${pull.accountName})$priceTag")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .build()
        val notifId = ((pull.characterId * 31) + (pull.pulledAt % 10_000L).toInt()).and(0x7FFFFFFF)
        nm.notify(notifId, notification)
    }

    fun notifyUpdateAvailable(context: Context, info: UpdateInfo) {
        if (!hasNotificationPermission(context)) return
        ensureChannels(context)
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val intent = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_OPEN_UPDATE_DIALOG, true)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val openIntent = PendingIntent.getActivity(
            context,
            30,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val sizeSuffix = info.apkSizeBytes?.let { bytes ->
            val mb = (bytes / (1024f * 1024f))
            String.format(Locale.FRANCE, " · %.1f Mo", mb)
        } ?: ""
        val notification = NotificationCompat.Builder(context, CHANNEL_UPDATES_ID)
            .setSmallIcon(R.drawable.ic_stat_kyara)
            .setContentTitle("Nouvelle version v${info.latestVersion} disponible")
            .setContentText("Touchez pour télécharger et installer KyaraPal$sizeSuffix.")
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .build()
        nm.notify(UPDATE_NOTIFICATION_ID, notification)
    }

    fun notifyGeneric(context: Context, title: String, message: String) {
        ensureChannels(context)
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val notification = NotificationCompat.Builder(context, CHANNEL_DROPS_ID)
            .setSmallIcon(R.drawable.ic_stat_kyara)
            .setContentTitle(title.ifBlank { "KyaraPal" })
            .setContentText(message)
            .setAutoCancel(true)
            .build()
        nm.notify((System.currentTimeMillis() % 100_000L).toInt(), notification)
    }

    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        val pm = context.getSystemService(PowerManager::class.java) ?: return true
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun hasNotificationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun buildIgnoreBatteryIntent(context: Context): Intent =
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

    fun buildAppDetailsIntent(context: Context): Intent =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

    private fun serviceActionIntent(context: Context, action: String, reqCode: Int): PendingIntent {
        val intent = Intent(context, KyaraForegroundService::class.java).setAction(action)
        return PendingIntent.getService(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}
