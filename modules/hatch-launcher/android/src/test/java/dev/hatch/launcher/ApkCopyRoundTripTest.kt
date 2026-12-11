package dev.hatch.launcher

import java.io.File
import java.util.zip.ZipFile
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * The whole toolchain on a real APK, on the JVM: decode, copy identity, Ask Hatch
 * hook, an edit through the journal, build. Runs only when
 * HATCH_COPY_ROUNDTRIP_APK names an APK (for example AntennaPod from F-Droid):
 *   HATCH_COPY_ROUNDTRIP_APK=/path/antennapod.apk ./gradlew :hatch-launcher:testDebugUnitTest
 */
class ApkCopyRoundTripTest {
  @get:Rule val tmp = TemporaryFolder()

  @Test fun decodeHookEditAndBuild() {
    val input = System.getenv("HATCH_COPY_ROUNDTRIP_APK")?.let(::File)
    assumeTrue(input != null && input.isFile)
    val project = tmp.newFolder("project")
    val tree = File(project, "tree")
    ApkCopyProject.decode(input!!, tree)
    val manifest = File(tree, "AndroidManifest.xml")
    val original = ManifestDiff.parse(manifest.readText()).documentElement.getAttribute("package")
    val copyId = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"
    ApkCopyProject.setCopyIdentity(tree, original, copyId)

    // An edit that adds the camera: listed for the person before it is built.
    val before = manifest.readText()
    val after = before.replaceFirst("<application", "<uses-permission android:name=\"android.permission.CAMERA\"/>\n  <application")
    assertEquals(listOf("New permission: use the camera (android.permission.CAMERA)"), ManifestDiff.changes(before, after))
    val overlay = tmp.newFolder("overlay")
    val edit = File(overlay, "AndroidManifest.xml").apply { writeText(after) }
    val journal = Journal(project)
    journal.begin()
    journal.replace("AndroidManifest.xml", edit)
    journal.backup("AndroidManifest.xml")
    manifest.writeText(ApkCopyHook.inject(manifest.readText(), copyId))
    val assets = File("src/main/assets/copyhook")
    ApkCopyHook.installSmali(tree, assets.listFiles()!!.associate { it.name to it.readBytes() })
    assertEquals(emptyList<String>(), ManifestDiff.changes(after, manifest.readText()))

    val apk = File(project, "copy.apk")
    ApkCopyProject.build(tree, apk, copyId)
    journal.commit()
    ZipFile(apk).use { zip ->
      val dexes = zip.entries().toList().map { it.name }.filter { it.matches(Regex("classes[0-9]*\\.dex")) }.sorted()
      val last = dexes.maxByOrNull { it.removePrefix("classes").removeSuffix(".dex").ifEmpty { "1" }.toInt() }!!
      val bytes = zip.getInputStream(zip.getEntry(last)).readBytes()
      assertTrue("hook in $last of $dexes", String(bytes, Charsets.ISO_8859_1).contains("Ldev/hatch/copyhook/AskHatchProvider;"))
    }
    println("round trip: ${apk.length()} bytes")
  }
}
