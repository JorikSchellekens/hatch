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
    "$cache/engine-tmp/x", "$cache/claude-1.zst", "$cache/share-out/notes.hatch",
    "$files/stores", "$files/stores/notes/SQLite/notes.db", "$files/stores/.moved.json", "$files/SQLite/notes.db", "$cache/apps/theirs/a.jpg",
    "/proc/self/environ", "/data/data/other.app/files/x",
  )

  @Test fun whatHoldsThemIsClosedToo() = check("--", "$files", "$files/", "$data", "$top", "/", "$files/photos/../hatch/grants/a.json", "$cache/../files/hatchd-token")

  @Test fun anAppsOwnFilesStayOpen() = check("rw", "$files/photo.jpg", "$files/hatching/a", "$cache", "$cache/pdfs/a.pdf", "$cache/share-in/notes/1/a.jpg", "$card/Download/a.txt")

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

  private fun theirs(expected: String, allowed: Boolean, vararg paths: String) = paths.forEach {
    val by = PrivateFiles.Received("theirs") { allowed }
    assertEquals(it, expected, "${if (guard.refuses(it, false, by)) "-" else "r"}${if (guard.refuses(it, true, by)) "-" else "w"}")
  }

  @Test fun anAppFromSomeoneElseHasItsOwnPlaceOnly() {
    for (allowed in listOf(false, true)) {
      theirs("rw", allowed, "${guard.filesOf("theirs")}", "$files/stores/theirs/SQLite/a.db", "${guard.cacheOf("theirs")}/ImagePicker/a.jpg", "$cache/share-in/theirs/1/a.jpg", "$card/Hatch/apps/theirs/index.tsx")
      theirs(
        "--", allowed,
        "$files", "$files/photo.jpg", "$files/stores", "$files/stores/notes/SQLite/notes.db", "$files/stores/theirs2/a", "$files/stores/theirs/../notes/a",
        "$files/SQLite/notes.db", "$files/hatch/grants/theirs.json", "$cache", "$cache/ImagePicker/a.jpg", "$cache/apps/notes/a", "$cache/share-in/notes/a.jpg", "$cache/app-icons",
        "$data/shared_prefs/SecureStore.xml", "$card/Hatch/apps/notes/data/a.json", "$card/Hatch/apps", "$card/Hatch/PREFERENCES.md", "$card/HATCH/apps/theirs/.hatch/chat.jsonl", "$card/Hatch/apps/theirs/../notes/a",
      )
      theirs("r-", allowed, "$cache/app-icons/notes-1.png", "$card/Hatch/apps/theirs/.hatch/icon.png")
    }
    theirs("--", false, "$card/Download/a.txt", "/storage/ABCD-1234/a.jpg", "/mnt/media_rw/a")
    theirs("rw", true, "$card/Download/a.txt", "/storage/ABCD-1234/a.jpg")
  }

  @Test fun aFileInTheRecordsCanBeShownByTheAppsThatMayReadThem() {
    val file = "$files/hatch/groups/files/0123456789abcdef/notes/0123456789abcdef-0-9"
    check("r-", file)
    check("--", "$files/hatch/groups/files", "$files/hatch/groups/files/0123456789abcdef", "$files/hatch/groups/files/0123456789abcdef/notes", "$file/x", "$files/hatch/groups/index.json", "$files/hatch/groups/files/a/b/../../../index.json")
    val by = { id: String?, others: Set<String> -> PrivateFiles.Received(id, { it in others }) { true } }
    assertEquals(false, guard.refuses(file, false, by("notes", emptySet())))
    assertEquals(true, guard.refuses(file, true, by("notes", emptySet())))
    assertEquals(true, guard.refuses(file, false, by("theirs", emptySet())))
    assertEquals(false, guard.refuses(file, false, by("theirs", setOf("notes"))))
    assertEquals(true, guard.refuses(file, false, by(null, emptySet())))
  }

  @Test fun beforeItHasAnAppNothingIsItsOwn() {
    val spare = PrivateFiles.Received(null) { false }
    for (p in listOf("$files/stores/theirs/a", "$files/stores/null/a", "$cache/apps/theirs/a", "$card/Hatch/apps/theirs/index.tsx")) assertEquals(p, true, guard.refuses(p, false, spare))
  }

  @Test fun aLinkOutOfItsPlaceIsFollowed() {
    val own = guard.filesOf("theirs").apply { mkdirs() }
    File(files, "hatch").mkdirs()
    Files.createSymbolicLink(File(own, "out").toPath(), File(files, "hatch").toPath())
    theirs("--", true, "$own/out/grants/a.json")
  }

  @Test fun aLinkIsFollowed() {
    File(files, "hatch").mkdirs()
    Files.createSymbolicLink(File(cache, "way-in").toPath(), File(files, "hatch").toPath())
    check("--", "$cache/way-in/grants/a.json")
  }
}
