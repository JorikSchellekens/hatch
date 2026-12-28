package dev.hatch.launcher

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * The :apkcopy process (ApkCopyService) never runs Launcher.init, so any use of
 * the Launcher singleton there crashes (phone test 2026-12-11: every copy failed
 * with "lateinit property app has not been initialized" from
 * Launcher.userSerial in ApkCopies.prepare). This keeps the copier's code free
 * of Launcher, HomeActivity and the module, which only exist in the launcher
 * process.
 */
class ApkCopyProcessTest {
  private val src = File("src/main/java/dev/hatch/launcher")

  /** Everything ApkCopyService.handle can reach: the service class, and the code it calls. */
  private fun copierSources(): Map<String, String> {
    val files = listOf("ApkCopies.kt", "CopyGuard.kt", "ManifestDiff.kt", "ApkCopyProject.java", "OldAskHatchTab.kt", "CopyCatalog.kt")
    val out = files.associateWith { File(src, it).readText() }.toMutableMap()
    // ApkCopyService.kt also holds ApkCopyClient (launcher side): only the service part runs in :apkcopy.
    val service = File(src, "ApkCopyService.kt").readText()
    val clientAt = service.indexOf("internal object ApkCopyClient")
    assertTrue("ApkCopyClient moved: update this test", clientAt > 0)
    out["ApkCopyService.kt (service)"] = service.substring(0, clientAt)
    return out
  }

  @Test
  fun copierNeverTouchesLauncherProcessSingletons() {
    val banned = Regex("""\b(Launcher|HomeActivity|HatchLauncherModule|IconCache|Widgets)\s*\.""")
    for ((name, text) in copierSources()) {
      val code = text.lines().filterNot { it.trimStart().let { l -> l.startsWith("//") || l.startsWith("*") || l.startsWith("/*") } }
      for ((i, line) in code.withIndex()) {
        val hit = banned.find(line) ?: continue
        fail("$name line ${i + 1} uses ${hit.value} which is not set up in the :apkcopy process: $line")
      }
    }
  }
}
