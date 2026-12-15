package com.kyaramanager.mobile.core

import android.database.sqlite.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Local price history, like desktop/src/main/price-history.ts: one point per card and hour,
 * fed from the engine's kmPriceCache writes. Price alerts live next to it in price-alerts.json.
 */
class PriceHistoryStore(dir: File, now: Long = System.currentTimeMillis()) {
    private val db = SQLiteDatabase.openOrCreateDatabase(File(dir, "price-history.sqlite"), null)
    private val alertsFile = File(dir, "price-alerts.json")
    private val watch = PriceAlertWatch()

    init {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS price_points (character_id INTEGER NOT NULL, hour INTEGER NOT NULL, " +
                "median7d REAL, lowest_fixed REAL, sales7d INTEGER, PRIMARY KEY (character_id, hour)) WITHOUT ROWID"
        )
        db.execSQL("DELETE FROM price_points WHERE hour < ?", arrayOf<Any>(now - RETENTION_MS))
    }

    /** Stores the entries of a kmPriceCache value ({ characterId: { m7, lf, s7, at } }). */
    @Synchronized
    fun record(entries: JSONObject, now: Long = System.currentTimeMillis()) {
        db.beginTransaction()
        try {
            for (key in entries.keys()) {
                val id = key.toIntOrNull()?.takeIf { it > 0 } ?: continue
                val entry = entries.optJSONObject(key) ?: continue
                val median = positive(entry, "m7", "median7d") ?: continue
                val at = entry.optLong("at", 0L).takeIf { it > 0 }?.coerceAtMost(now) ?: now
                val sales = entry.opt("s7") ?: entry.opt("sales7d")
                db.execSQL(
                    "INSERT OR REPLACE INTO price_points (character_id, hour, median7d, lowest_fixed, sales7d) VALUES (?, ?, ?, ?, ?)",
                    arrayOf<Any?>(id, at / HOUR_MS * HOUR_MS, median, positive(entry, "lf", "lowestFixed"), (sales as? Number)?.toLong())
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    /** Points as the desktop shell reads them: { at, median7d, lowestFixed, sales7d }. */
    @Synchronized
    fun series(characterId: Int, sinceMs: Long): JSONArray {
        val out = JSONArray()
        db.rawQuery(
            "SELECT hour, median7d, lowest_fixed, sales7d FROM price_points WHERE character_id = ? AND hour >= ? ORDER BY hour",
            arrayOf(characterId.toString(), sinceMs.toString())
        ).use { c ->
            while (c.moveToNext()) {
                out.put(
                    JSONObject()
                        .put("at", c.getLong(0))
                        .put("median7d", if (c.isNull(1)) JSONObject.NULL else c.getDouble(1))
                        .put("lowestFixed", if (c.isNull(2)) JSONObject.NULL else c.getDouble(2))
                        .put("sales7d", if (c.isNull(3)) JSONObject.NULL else c.getLong(3))
                )
            }
        }
        return out
    }

    @Synchronized
    fun alerts(): JSONArray = runCatching { JSONArray(alertsFile.readText()) }.getOrDefault(JSONArray())

    /** Replaces the alert of one card; no threshold removes it. Returns the alert kept, or null. */
    @Synchronized
    fun setAlert(characterId: Int, name: String, below: Double?, above: Double?): JSONObject? {
        val next = JSONArray()
        val current = alerts()
        for (i in 0 until current.length()) {
            val a = current.optJSONObject(i) ?: continue
            if (a.optInt("characterId") != characterId) next.put(a)
        }
        val alert = if (below == null && above == null) null else JSONObject()
            .put("characterId", characterId)
            .put("name", name.take(120).ifBlank { "#$characterId" })
            .put("below", below ?: JSONObject.NULL)
            .put("above", above ?: JSONObject.NULL)
        alert?.let { next.put(it) }
        while (next.length() > 200) next.remove(0)
        alertsFile.writeText(next.toString())
        return alert
    }

    /** Alerts newly crossed by these entries, as ready-to-send title and text. */
    @Synchronized
    fun checkAlerts(entries: JSONObject): List<Pair<String, String>> = watch.check(alerts(), entries)

    companion object {
        private const val HOUR_MS = 3_600_000L
        private const val RETENTION_MS = 180L * 24 * HOUR_MS

        internal fun positive(entry: JSONObject, short: String, long: String): Double? {
            val v = entry.opt(short).takeUnless { it == null || it == JSONObject.NULL } ?: entry.opt(long)
            val n = (v as? Number)?.toDouble() ?: (v as? String)?.toDoubleOrNull() ?: return null
            return n.takeIf { it.isFinite() && it > 0 }
        }
    }
}

/** Fires each side of an alert once per crossing, like PriceHistory.checkAlerts on desktop. */
class PriceAlertWatch {
    private val met = HashMap<String, Boolean>()

    fun check(alerts: JSONArray, entries: JSONObject): List<Pair<String, String>> {
        val fired = mutableListOf<Pair<String, String>>()
        for (i in 0 until alerts.length()) {
            val alert = alerts.optJSONObject(i) ?: continue
            val id = alert.optInt("characterId")
            val entry = entries.optJSONObject(id.toString()) ?: continue
            // The cheapest live listing, else the 7-day median.
            val price = PriceHistoryStore.positive(entry, "lf", "lowestFixed") ?: PriceHistoryStore.positive(entry, "m7", "median7d") ?: continue
            val title = "Alerte prix : ${alert.optString("name")}"
            for (kind in listOf("below", "above")) {
                val limit = PriceHistoryStore.positive(alert, kind, kind) ?: continue
                val isMet = if (kind == "below") price <= limit else price >= limit
                val key = "$id:$kind"
                if (isMet && met[key] != true) {
                    val side = if (kind == "below") "sous" else "au-dessus de"
                    fired.add(title to "${fmt(price)} ◆, $side ton seuil de ${fmt(limit)} ◆.")
                }
                met[key] = isMet
            }
        }
        return fired
    }

    private fun fmt(n: Double): String = if (n % 1.0 == 0.0) n.toLong().toString() else n.toString()
}
