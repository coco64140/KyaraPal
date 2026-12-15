package com.kyaramanager.mobile.core

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** The card for a Telegram reveal, like desktop/src/main/card-reveal.ts: steps 1 and 2 blurred, then the picture. */
object CardPicture {
    private const val WIDTH = 460
    /** Width the picture is shrunk to before being enlarged again: the smaller, the blurrier. */
    private val BLUR_WIDTHS = mapOf(1 to 7, 2 to 22)
    private val pictures = ConcurrentHashMap<Int, Bitmap>()

    /** JPEG bytes, or null when the picture cannot be had. Blocks on the network: call it off the main thread. */
    fun draw(characterId: Int, step: Int, findUrl: () -> String?): ByteArray? {
        val picture = pictures[characterId] ?: run {
            val url = findUrl() ?: return null
            val conn = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 10_000; readTimeout = 10_000 }
            val bmp = try {
                if (conn.responseCode !in 200..299) return null
                conn.inputStream.use { BitmapFactory.decodeStream(it) }
            } finally {
                conn.disconnect()
            } ?: return null
            bmp.also { pictures[characterId] = it }
        }
        val height = picture.height * WIDTH / picture.width
        // Shrinking loses the detail for good: the hidden card cannot be read from the file sent.
        val shown = BLUR_WIDTHS[step]?.let { w -> Bitmap.createScaledBitmap(picture, w, maxOf(1, picture.height * w / picture.width), true) } ?: picture
        val out = ByteArrayOutputStream()
        Bitmap.createScaledBitmap(shown, WIDTH, height, true).compress(Bitmap.CompressFormat.JPEG, 90, out)
        return out.toByteArray()
    }
}
