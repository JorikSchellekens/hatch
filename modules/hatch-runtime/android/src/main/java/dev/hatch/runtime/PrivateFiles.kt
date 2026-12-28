package dev.hatch.runtime

import java.io.File
import java.io.IOException

/**
 * Hatch's own files, which no app reaches through Expo's file libraries, in any React
 * instance (SPEC 13): permission answers, keys and records of other apps, the engine with
 * its token and sign-in, and what steers every app (the version history, engine.json,
 * PREFERENCES.md). Asked for every path by the patched FilePermissionService
 * (patches/expo-modules-core). Plain Java files only, so it runs in a unit test.
 *
 * A new private file in filesDir belongs in [IN_FILES]: gates.test.ts reads the Kotlin and
 * fails when one is missing.
 */
class PrivateFiles(dataDir: File, filesDir: File, cacheDir: File, sdcard: File) {
  private val data = real(dataDir)
  private val files = real(filesDir)
  private val cache = real(cacheDir)
  private val root = real(sdcard).lowercase() + "/hatch"

  /** May [path], as the caller wrote it, not be read (or, with [write], not be changed)? */
  fun refuses(path: String, write: Boolean): Boolean {
    // Expo's older calls ask about "<file>/.." before they delete or move <file>: it is <file> that goes.
    if (write && path.endsWith("/..")) return refuses(path.removeSuffix("/..").trimEnd('/'), true)
    val p = try {
      File(path).canonicalPath
    } catch (_: IOException) {
      return true
    }
    // Another process of Hatch's, its environment and open files.
    if (within(p, "/proc") || OTHER_DATA.any { within(p, it) && !within(p, data) }) return true
    // A folder that holds private ones: reading or moving it would take them along.
    if (p == files || within(data, p)) return true
    if (within(p, files)) return first(p, files) in IN_FILES
    if (within(p, cache)) return p != cache && first(p, cache).let { it in IN_CACHE || it.startsWith("claude-") }
    // Preferences, databases, web views: nobody's files.
    if (within(p, data)) return true
    return onSdcard(p, write)
  }

  /** The Hatch folder on shared storage, where names match in any case: apps may change their own files in it, and nothing else. */
  private fun onSdcard(path: String, write: Boolean): Boolean {
    val p = path.lowercase()
    if (p == root || p == "$root/apps") return true // holds the private ones below
    if (!within(p, root)) return false
    val parts = p.removePrefix("$root/").split('/')
    if (parts[0] == "apps" && parts.getOrNull(1) == ".git") return true
    if (parts[0] == "apps" && parts.getOrNull(2) == ".hatch") return write || parts.getOrNull(3) !in SEEN
    if (parts[0] in RESTORE) return true
    return write && parts[0] != "apps"
  }

  private fun within(path: String, dir: String) = path == dir || path.startsWith(if (dir == "/") dir else "$dir/")
  private fun first(path: String, dir: String) = path.removePrefix("$dir/").substringBefore('/')
  private fun real(f: File): String = f.canonicalPath

  companion object {
    /** Hatch's own names in filesDir. Every other name there is an app's. */
    val IN_FILES = setOf("hatch", "hatchd-token", "hatchd-token.tmp", "nightly.json", "engine", "home", "update")
    /** Work on its way through the cache: the engine's, and apps being packed or unpacked. */
    val IN_CACHE = setOf("engine-tmp", "bare-tmp", "hatch-incoming", "share-out")
    /** Every app's folder again, on its way in from a backup or kept from before one (packages/bare/src/backup/restore.js). */
    private val RESTORE = setOf(".restore", ".before-restore")
    /** Pictures Hatch makes for apps to show. */
    private val SEEN = setOf("icon.png", "snaps", "selftest")
    private val OTHER_DATA = listOf("/data/data", "/data/user", "/data/user_de", "/data_mirror")
  }
}
