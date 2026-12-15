package com.kyaramanager.mobile

import com.kyaramanager.mobile.core.PriceAlertWatch
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class PriceAlertWatchTest {
    private val alerts = JSONArray().put(JSONObject().put("characterId", 7).put("name", "Levi").put("below", 500).put("above", JSONObject.NULL))
    private fun prices(lf: Int) = JSONObject().put("7", JSONObject().put("m7", 900).put("lf", lf))

    @Test
    fun firesOncePerCrossing() {
        val watch = PriceAlertWatch()
        assertEquals(emptyList<Pair<String, String>>(), watch.check(alerts, prices(600)))
        assertEquals(listOf("Alerte prix : Levi" to "480 ◆, sous ton seuil de 500 ◆."), watch.check(alerts, prices(480)))
        assertEquals(0, watch.check(alerts, prices(470)).size)
        watch.check(alerts, prices(650))
        assertEquals(1, watch.check(alerts, prices(400)).size)
    }
}
