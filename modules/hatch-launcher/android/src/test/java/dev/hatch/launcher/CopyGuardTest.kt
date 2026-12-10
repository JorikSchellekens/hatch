package dev.hatch.launcher

import java.io.ByteArrayInputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class CopyGuardTest {
  @get:Rule val tmp = TemporaryFolder()

  private fun apk(vararg dex: ByteArray): File {
    val file = tmp.newFile("app.apk")
    ZipOutputStream(file.outputStream()).use { zip ->
      dex.forEachIndexed { i, bytes ->
        zip.putNextEntry(ZipEntry(if (i == 0) "classes.dex" else "classes${i + 1}.dex"))
        zip.write(bytes)
        zip.closeEntry()
      }
      zip.putNextEntry(ZipEntry("assets/notes.txt"))
      zip.write("Lcom/pairip/ in an asset is not code".toByteArray())
      zip.closeEntry()
    }
    return file
  }

  private fun dex(vararg types: String) = ("dex\n035\u0000" + types.joinToString("\u0000")).toByteArray()

  @Test fun bankingAndPaymentAppsAreRefused() {
    for (pkg in listOf("com.chase.sig.android", "com.paypal.android.p2pmobile", "com.revolut.revolut",
        "com.google.android.apps.walletnfcrel", "com.samsung.android.spay", "uk.co.hsbc.hsbcukmobilebanking",
        "com.coinbase.android", "com.squareup.cash")) {
      assertTrue(pkg, CopyGuard.isMoneyApp(pkg))
    }
    for (pkg in listOf("de.danoeh.antennapod", "org.cryptomator", "com.example.purchaselist", "org.fdroid.fdroid")) {
      assertFalse(pkg, CopyGuard.isMoneyApp(pkg))
    }
  }

  @Test fun licenceCheckPermissionIsRefused() {
    val clean = apk(dex("Lde/danoeh/antennapod/Main;"))
    assertNull(CopyGuard.refusal("de.danoeh.antennapod", listOf("android.permission.INTERNET"), listOf(clean)))
    assertEquals(CopyGuard.CHECKS_COPIES,
      CopyGuard.refusal("org.example.game", listOf("com.android.vending.CHECK_LICENSE"), listOf(clean)))
  }

  @Test fun integrityAndLicensingClassesInAnyDexAreRefused() {
    for (type in listOf("Lcom/google/android/vending/licensing/LicenseChecker;",
        "Lcom/google/android/play/core/integrity/IntegrityManager;",
        "Lcom/google/android/gms/safetynet/SafetyNet;", "Lcom/pairip/licensecheck/LicenseClient;")) {
      tmp.root.listFiles()?.forEach { it.delete() }
      val file = apk(dex("La/b;"), dex("Lc/d;", type))
      assertEquals(type, CopyGuard.CHECKS_COPIES, CopyGuard.refusal("org.example.app", emptyList(), listOf(file)))
    }
  }

  @Test fun searchFindsNeedlesAcrossReadBoundaries() {
    val needle = "Lcom/pairip/"
    val padding = ByteArray((1 shl 16) - 5) { 'x'.code.toByte() }
    val bytes = padding + needle.toByteArray() + "tail".toByteArray()
    assertEquals(needle, CopyGuard.find(ByteArrayInputStream(bytes), listOf(needle)))
    assertNull(CopyGuard.find(ByteArrayInputStream(padding), listOf(needle)))
  }
}
