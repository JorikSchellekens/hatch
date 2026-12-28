package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** What no app reaches through Expo's file libraries (PrivateFiles.kt). */
class PrivateFilesTest {
  private val top = Files.createTempDirectory("hatch-private").toFile().canonicalFile
  private val data = File(top, "data/dev.hatch")
  private val files = File(data, "files").apply { mkdirs() }
  private val cache = File(data, "cache").apply { mkdirs() }
  private val card = File(top, "card").apply { mkdirs() }
  private val guard = PrivateFiles(data, files, cache, card)

  private fun both(path: String) = "${if (guard.refuses(path, false)) "-" else "r"}${if (guard.refuses(path, true)) "-" else "w"}"
  private fun check(expected: String, vararg paths: String) = paths.forEach { assertEquals(it, expected, both(it)) }

  @Test fun hatchsOwnPrivateFilesAreClosed() = check(
    "--",
    "$files/hatch", "$files/hatch/grants/notes.json", "$files/hatch/data/notes.json", "$files/hatchd-token",
    "$files/engine/bin/claude", "$files/home/.claude/.credentials.json", "$files/update/hatch.apk",
    "$data/shared_prefs/SecureStore.xml", "$data/databases/x.db", "$data/app_webview/Cookies",
    "$data/no_backup/app-copies/de.example/base.apk", "$data/no_backup/app-copy-work/0/resources", "$data/shared_prefs/hatch_app_copies.xml",
    "$cache/engine-tmp/x", "$cache/claude-1.zst", "$cache/share-out/notes.hatch", "/proc/self/environ", "/data/data/other.app/files/x",
  )

  @Test fun whatHoldsThemIsClosedToo() = check("--", "$files", "$files/", "$data", "$top", "/", "$files/photos/../hatch/grants/a.json", "$cache/../files/hatchd-token")

  @Test fun anAppsOwnFilesStayOpen() = check("rw", "$files/photo.jpg", "$files/SQLite/notes.db", "$files/hatching/a", "$cache", "$cache/pdfs/a.pdf", "$cache/share-in/notes/1/a.jpg", "$card/Download/a.txt")

  @Test fun deletingOrMovingAsksAboutTheFileItself() {
    assertEquals(false, guard.refuses("$files/photo.jpg/..", true))
    assertEquals(true, guard.refuses("$files/hatch/..", true))
    assertEquals(true, guard.refuses("$files/photos/..", false))
  }

  @Test fun theHatchFolderOnTheCard() {
    check("--", "$card/Hatch", "$card/Hatch/apps", "$card/Hatch/apps/.git/config", "$card/hatch/APPS/.GIT/HEAD", "$card/Hatch/apps/notes/.hatch/chat.jsonl")
    check("r-", "$card/Hatch/engine.json", "$card/Hatch/theme.json", "$card/Hatch/.incoming/home/app.json", "$card/Hatch/apps/notes/.hatch/icon.png")
    check("rw", "$card/Hatch/apps/notes/index.tsx", "$card/Hatch/apps/notes/data/a.json")
  }

  @Test fun aLinkIsFollowed() {
    File(files, "hatch").mkdirs()
    Files.createSymbolicLink(File(cache, "way-in").toPath(), File(files, "hatch").toPath())
    check("--", "$cache/way-in/grants/a.json")
  }
}
