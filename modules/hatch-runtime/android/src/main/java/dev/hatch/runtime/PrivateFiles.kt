package dev.hatch.runtime

import java.io.File
import java.nio.file.Files
import java.io.IOException

/**
 * Which files an app reaches, in any React instance (SPEC 13). Hatch's own are nobody's:
 * permission answers, keys and records of other apps, the engine with its token and sign-in,
 * and what steers every app (the version history, engine.json, PREFERENCES.md). An app from
 * someone else also reaches nothing of any other app. Asked for every path by the patched
 * FilePermissionService, and for every address any library is given (Addresses.kt). Plain Java
 * files only, so it runs in a unit test.
 *
 * A new private file in filesDir belongs in [IN_FILES]: gates.test.ts reads the Kotlin and
 * fails when one is missing.
 */
class PrivateFiles(dataDir: File, private val filesDir: File, private val cacheDir: File, sdcard: File) {
  /**
   * An app from someone else. [id] is null while its instance has no app yet: then nothing is
   * its own. [files]: was it allowed "your files"? Only looked up when it matters. [data]: may
   * it use the records of this other app?
   */
  class Received(val id: String?, val data: (String) -> Boolean = { false }, files: () -> Boolean) {
    val files by lazy(files)
  }

  private val data = real(dataDir)
  private val files = real(filesDir)
  private val cache = real(cacheDir)
  private val card = real(sdcard).lowercase()
  private val root = "$card/hatch"

  /**
   * May [path], as the caller wrote it, not be read (or, with [write], not be changed)?
   * [by] is the app from someone else that asks, null for the person's own apps.
   */
  fun refuses(path: String, write: Boolean, by: Received? = null): Boolean {
    // Expo's older calls ask about "<file>/.." before they delete or move <file>: it is <file> that goes.
    if (write && path.endsWith("/..")) return refuses(path.removeSuffix("/..").trimEnd('/'), true, by)
    val p = real(path) ?: return true
    // Another process of Hatch's, its environment and open files.
    if (within(p, "/proc") || OTHER_DATA.any { within(p, it) && !within(p, data) }) return true
    // A folder that holds private ones: reading or moving it would take them along.
    if (p == files || within(data, p)) return true
    recordFileOf(p)?.let { app -> return write || (by != null && app != by.id && !by.data(app)) }
    if (by != null) return refusesReceived(p, write, by)
    if (within(p, files)) return first(p, files) in IN_FILES
    if (within(p, cache)) return p != cache && first(p, cache).let { it in IN_CACHE || it.startsWith("claude-") }
    // Preferences, databases, web views: nobody's files.
    if (within(p, data)) return true
    return onSdcard(p, write)
  }

  private fun refusesReceived(p: String, write: Boolean, by: Received): Boolean {
    if (within(p, data)) return by.id == null || own(by.id).none { within(p, it) } && (write || !p.startsWith("$cache/$ICONS/"))
    val low = p.lowercase()
    if (within(low, root)) return by.id == null || !within(low, "$root/apps/${by.id}") || onSdcard(p, write)
    if (within(low, card) || SHARED.any { within(p, it) }) return !by.files
    return false
  }

  /**
   * The app a file in the records is from ("<files>/hatch/groups/files/<scope>/<app>/<name>",
   * packages/bare engine.js fileGet), null for any other path. An app gets the address from
   * records.files.uri and shows it; the names cannot be guessed, and the folders stay closed.
   */
  private fun recordFileOf(p: String): String? {
    if (!p.startsWith("$files/hatch/groups/files/")) return null
    return p.removePrefix("$files/hatch/groups/files/").split('/').takeIf { it.size == 3 }?.get(1)
  }

  /** The folders in Hatch's storage that belong to the app from someone else [id]. */
  private fun own(id: String) = listOf("$files/$STORES/$id", "$cache/$APPS/$id", "$cache/share-in/$id")

  /** Where the app from someone else [id] finds "its" files folder and cache. */
  fun filesOf(id: String) = File(File(filesDir, STORES), id)
  fun cacheOf(id: String) = File(File(cacheDir, APPS), id)

  /** The folder the person's own apps keep their files in (Paths.document). Hatch's own are there too, so nobody lists it. */
  fun holdsApps(path: String): Boolean = real(path) == files

  /** All of them go. False when some of it is still there. */
  fun forget(id: String): Boolean = own(id).map { clear(File(it)) }.all { it }

  /** What a link points to stays. */
  private fun clear(f: File): Boolean {
    if (!Files.isSymbolicLink(f.toPath())) f.listFiles()?.forEach(::clear)
    return f.delete() || !f.exists()
  }

  /** Is this in Hatch's storage, or on the shared one? The path of a web address may only look like it. */
  fun inHatch(path: String): Boolean = real(path).let { it == null || within(it, data) }
  fun onCard(path: String): Boolean = real(path).let { it == null || within(it.lowercase(), card) }

  private fun real(path: String): String? = try {
    File(path).canonicalPath
  } catch (_: IOException) {
    null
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
    /** Each app's own secrets, databases and (from someone else) files: AppStores.kt. */
    const val STORES = "stores"
    /** The same for the cache of apps from someone else. */
    const val APPS = "apps"
    /** Hatch's own names in filesDir. Every other name there is an app's. "SQLite" held every app's databases together. */
    val IN_FILES = setOf("hatch", "hatchd-token", "hatchd-token.tmp", "nightly.json", "engine", "home", "update", "stores", "SQLite")
    /** Work on its way through the cache: the engine's, and apps being packed or unpacked. */
    val IN_CACHE = setOf("engine-tmp", "bare-tmp", "hatch-incoming", "share-out", "apps")
    /** The app icons Hatch draws (AppIcon.kt): any app may show one, but not see which there are. */
    const val ICONS = "app-icons"
    /** Every app's folder again, on its way in from a backup or kept from before one (packages/bare/src/backup/restore.js). */
    private val RESTORE = setOf(".restore", ".before-restore")
    /** Pictures Hatch makes for apps to show. */
    private val SEEN = setOf("icon.png", "snaps", "selftest")
    private val OTHER_DATA = listOf("/data/data", "/data/user", "/data/user_de", "/data_mirror")
    private val SHARED = listOf("/storage", "/mnt", "/sdcard")
  }
}
