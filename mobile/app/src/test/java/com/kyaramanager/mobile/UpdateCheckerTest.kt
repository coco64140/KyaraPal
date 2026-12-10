package com.kyaramanager.mobile

import com.kyaramanager.mobile.core.UpdateChecker
import com.kyaramanager.mobile.core.UpdateHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckerTest {
    @Test
    fun detectsNewerReleaseVersionAndApkAssetUrl() {
        val fakeHttp = object : UpdateHttpClient {
            override fun get(url: String): Pair<Int, String> = Pair(
                200,
                """
                {
                  "name": "KyaraPal Mobile v1.2.0",
                  "tag_name": "mobile-latest",
                  "body": "## Nouveautés\n- Échanges auto inter-comptes natifs\n- Bouclier doublons & historique détaillé\n- Thème Material 3 Expressive + Aurora",
                  "html_url": "https://github.com/coco64140/KyaraPal/releases/tag/mobile-latest",
                  "assets": [
                    {
                      "name": "Kyara-Manager-Mobile-1.2.0.apk",
                      "size": 15482880,
                      "browser_download_url": "https://github.com/coco64140/KyaraPal/releases/download/mobile-latest/Kyara-Manager-Mobile-1.2.0.apk"
                    }
                  ]
                }
                """.trimIndent()
            )
        }

        val checker = UpdateChecker("1.0.0", fakeHttp)
        val info = checker.checkForUpdate()
        assertTrue(info.hasUpdate)
        assertEquals("1.2.0", info.latestVersion)
        assertEquals(15482880L, info.apkSizeBytes)
        assertTrue(info.releaseNotes.any { it.contains("Échanges auto inter-comptes") })
        assertTrue(info.downloadUrl!!.endsWith(".apk"))

        val upToDate = UpdateChecker("1.2.0", fakeHttp).checkForUpdate()
        assertFalse(upToDate.hasUpdate)
        assertEquals(0, UpdateChecker.compareSemver("1.2.0", "1.2.0"))
        assertTrue(UpdateChecker.compareSemver("1.3.0", "1.2.9") > 0)
    }
}
