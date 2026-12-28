package dev.hatch.runtime

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/**
 * Apps from other people (SPEC 6.5, 13), and the .hatch zip format.
 *
 * Which apps are received is recorded in Hatch's private storage, not trusted
 * from app.json on /sdcard: a received app, or a turn on it, must not be able to
 * make itself local by editing its own folder. app.json also gets origin
 * "received" and from "<sender>", for display. Two records, read the same way by
 * the engine (hatchd/src/received.mjs, which explains them):
 * received.json (written only here: {id: {name, from, at}}, or {id: {local: true}}
 * after Unlock and for apps Hatch itself puts there) and own-apps.json (written
 * only by the engine: the apps made on this phone). An app in neither is locked.
 *
 * A .hatch file is a zip of the app folder: source, NOTES.md, app.json and the
 * built dist/app.js. Never .hatch/ (sessions, chat, grants), node_modules/ or .git.
 */
object ReceivedApps {
  /** Largest .hatch accepted, unpacked. Apps are source plus one JS bundle. */
  private const val MAX_UNPACKED = 64L * 1024 * 1024
  private const val MAX_ENTRIES = 2000

  data class Info(val id: String, val name: String, val from: String)
  data class Package(val dir: File, val id: String, val name: String)

  private fun file(context: Context) = File(context.filesDir, "hatch/received.json").apply { parentFile?.mkdirs() }

  private fun ownFile(context: Context) = File(context.filesDir, "hatch/own-apps.json")

  /** A record: empty when there is no file yet, null when it cannot be read. */
  private fun record(f: File): JSONObject? = try {
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    null
  }

  @Synchronized
  private fun read(context: Context): JSONObject = record(file(context)) ?: JSONObject()

  @Synchronized
  private fun write(f: File, json: JSONObject) {
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(json.toString())
    tmp.renameTo(f)
  }

  private fun saysReceived(id: String): Boolean = try {
    JSONObject(File(HatchPaths.appDir(id), "app.json").readText()).optString("origin") == "received"
  } catch (_: Exception) {
    false
  }

  /** True for an app from someone else, and for any app Hatch cannot say is the person's own (hatchd received.mjs isReceived). */
  @Synchronized
  fun isReceived(context: Context, id: String): Boolean {
    if (id == "home") return false
    val sent = record(file(context)) ?: return true
    if (sent.has(id)) return sent.optJSONObject(id)?.opt("local") != true
    val f = ownFile(context)
    if (!f.isFile) return saysReceived(id) // the engine has not started since own-apps.json exists
    val own = record(f)?.optJSONArray("ids") ?: return true
    return (0 until own.length()).none { own.optString(it) == id } || saysReceived(id)
  }

  /** Every id either record has. Removed apps too: entries are never taken out. */
  fun known(context: Context): List<String> {
    val own = record(ownFile(context))?.optJSONArray("ids")
    return read(context).keys().asSequence().toList() + (0 until (own?.length() ?: 0)).map { own!!.optString(it) }
  }

  fun any(context: Context): Boolean = read(context).let { r -> r.keys().asSequence().any { r.optJSONObject(it)?.opt("local") != true } }

  fun info(context: Context, id: String): Info? {
    if (!isReceived(context, id)) return null
    // No entry: an app Hatch has no record of (copied in by hand). Its sender is unknown, and Unlock works on it too.
    val o = read(context).optJSONObject(id)
    val name = o?.optString("name")?.ifEmpty { null } ?: nameOf(HatchPaths.appDir(id), id)
    return Info(id, name, o?.optString("from") ?: "")
  }

  // ---- trying an app before keeping it (design/SHARING.md) ----

  /** The link a tried app came with ({link, version, at}), until the person keeps it. Written only here, never by the app. */
  fun trial(context: Context, id: String): JSONObject? = read(context).optJSONObject(id)?.optJSONObject("trial")

  fun trials(context: Context): Map<String, JSONObject> = read(context).let { r ->
    r.keys().asSequence().mapNotNull { id -> r.optJSONObject(id)?.optJSONObject("trial")?.let { id to it } }.toMap()
  }

  /** The app a link brought here. From Hatch's own record: an app cannot say it is another one. */
  fun fromShare(context: Context, share: String): String? = read(context).let { r ->
    r.keys().asSequence().firstOrNull { r.optJSONObject(it)?.optString("share") == share && isReceived(context, it) && HatchPaths.bundle(it).isFile }
  }

  fun endTrial(context: Context, id: String) = endTrial(file(context), id)

  /** Nothing else of the app changes: it stays someone else's, under the id its files and records are kept by. */
  @Synchronized
  internal fun endTrial(f: File, id: String) {
    val json = record(f) ?: return
    if (json.optJSONObject(id)?.remove("trial") != null) write(f, json)
  }

  /** The name an ask shows: for an app from someone else the one it arrived with, not one it gave itself since. */
  fun displayName(context: Context, id: String): String = info(context, id)?.name ?: nameOf(HatchPaths.appDir(id), id)

  /** Unlock (SPEC 13): the app becomes local and runs in the shared instance from its next open. Its data comes along. */
  @Synchronized
  fun unlock(context: Context, id: String) {
    val json = read(context)
    AppStores.unlocked(id)
    json.put(id, JSONObject().put("local", true).put("at", System.currentTimeMillis()))
    write(file(context), json)
    patchManifest(id) { it.put("origin", "local") }
  }

  /** An app Hatch itself put there (DefaultApps). An id someone's app has had stays received. */
  @Synchronized
  fun markOwn(context: Context, id: String) {
    val json = record(file(context)) ?: return
    if (json.has(id)) return
    json.put(id, JSONObject().put("local", true).put("at", System.currentTimeMillis()))
    write(file(context), json)
  }

  // ---- packing ----

  /** False for a link, or anything behind one: what it points to is not part of the app, so it is never packed or copied. */
  private fun own(dir: File, f: File): Boolean =
    f == dir || f.canonicalPath == dir.canonicalPath + File.separator + f.relativeTo(dir).path

  /** Copies an app folder's own files (not .hatch/) into [to], replacing what has the same top-level name there. */
  fun copyCode(from: File, to: File) {
    for (f in from.listFiles() ?: emptyArray()) {
      if (f.name.equals(".hatch", ignoreCase = true)) continue // shared storage does not tell .HATCH from .hatch
      delete(to, File(to, f.name))
      f.walkTopDown().onEnter { own(from, it) }.filter { it.isFile && own(from, it) }
        .forEach { it.copyTo(File(to, it.relativeTo(from).path), overwrite = true) }
    }
  }

  /** deleteRecursively, except that a link goes and what it points to stays. */
  private fun delete(dir: File, f: File) {
    if (f.isDirectory && own(dir, f)) f.listFiles()?.forEach { delete(dir, it) }
    f.delete()
  }

  /** Zips /sdcard/Hatch/apps/<id> into [out]. Requires a built bundle. */
  fun pack(id: String, out: File) {
    val dir = HatchPaths.appDir(id)
    require(File(dir, "app.json").isFile) { "No app.json for $id" }
    require(HatchPaths.bundle(id).isFile) { "$id has no built bundle yet" }
    out.parentFile?.mkdirs()
    ZipOutputStream(out.outputStream().buffered()).use { zip ->
      dir.walkTopDown()
        .onEnter { d -> d == dir || d.name.lowercase() !in setOf(".hatch", "node_modules", ".git") && own(dir, d) }
        .filter { it.isFile && own(dir, it) }
        .forEach { f ->
          val rel = f.relativeTo(dir).invariantSeparatorsPath
          zip.putNextEntry(ZipEntry(rel))
          f.inputStream().use { it.copyTo(zip) }
          zip.closeEntry()
        }
    }
  }

  /** The app name from app.json in a folder, else the id. */
  fun nameOf(dir: File, fallback: String): String = try {
    JSONObject(File(dir, "app.json").readText()).optString("name").ifEmpty { fallback }
  } catch (_: Exception) {
    fallback
  }

  // ---- unpacking ----

  /**
   * Unpacks a .hatch stream into a fresh staging folder in private storage and
   * checks it: safe paths only, app.json with a valid id, and dist/app.js.
   * Throws IllegalArgumentException with a short reason if it is not a Hatch app.
   */
  fun unpack(context: Context, input: InputStream): Package {
    val staging = File(context.cacheDir, "hatch-incoming/" + System.nanoTime())
    staging.mkdirs()
    var total = 0L
    var count = 0
    try {
      ZipInputStream(input.buffered()).use { zip ->
        while (true) {
          val e = zip.nextEntry ?: break
          count += 1
          require(count <= MAX_ENTRIES) { "too many files" }
          val name = e.name.replace('\\', '/')
          require(!name.startsWith("/") && name.split('/').none { it == ".." }) { "unsafe path $name" }
          // At any depth and in any case: git and Hatch would take a nested .git or .HATCH for their own.
          val parts = name.lowercase().split('/')
          if (parts[0] == "node_modules" || parts.any { it == ".hatch" || it == ".git" }) continue
          val target = File(staging, name)
          require(target.canonicalPath.startsWith(staging.canonicalPath + File.separator)) { "unsafe path $name" }
          if (e.isDirectory) {
            target.mkdirs()
            continue
          }
          target.parentFile?.mkdirs()
          target.outputStream().use { out ->
            val buf = ByteArray(64 * 1024)
            while (true) {
              val n = zip.read(buf)
              if (n < 0) break
              total += n
              require(total <= MAX_UNPACKED) { "too big" }
              out.write(buf, 0, n)
            }
          }
        }
      }
      val manifest = File(staging, "app.json")
      require(manifest.isFile) { "no app.json" }
      require(File(staging, "dist/app.js").isFile) { "no built bundle" }
      val json = JSONObject(manifest.readText())
      val id = json.optString("id").ifEmpty { "app" }
      require(HatchPaths.isValidId(id)) { "bad id" }
      return Package(staging, id, json.optString("name").ifEmpty { id })
    } catch (e: Exception) {
      staging.deleteRecursively()
      throw if (e is IllegalArgumentException) e else IllegalArgumentException(e.message ?: "unreadable", e)
    }
  }

  /**
   * Installs an unpacked app as received and locked. If the id is taken, the
   * app gets the next free id ("tip-splitter-2"). Taken too: an id a removed app
   * kept data or permissions under. Returns the installed id.
   * [share]: the link it came with. [trial]: only being tried. [used]: more ids to leave alone.
   */
  @Synchronized
  fun install(context: Context, pkg: Package, from: String, share: String? = null, trial: JSONObject? = null, used: Set<String> = emptySet()): String {
    var id = pkg.id
    var n = 2
    while (id in used || HatchPaths.appDir(id).exists() || AppStores.holds(context, id)) {
      val base = pkg.id.take(60)
      id = "$base-$n"
      n += 1
    }
    // The record first: there is no moment when the app is there and nothing says it is someone else's.
    val json = read(context)
    json.put(id, JSONObject().put("name", pkg.name).put("from", from).put("at", System.currentTimeMillis()).put("share", share).put("trial", trial))
    write(file(context), json)
    val dest = HatchPaths.appDir(id)
    dest.parentFile?.mkdirs()
    if (!pkg.dir.renameTo(dest)) {
      // Private cache and /sdcard are different file systems: copy instead.
      pkg.dir.copyRecursively(dest, overwrite = false)
      pkg.dir.deleteRecursively()
    }
    patchManifest(id) { it.put("id", id).put("origin", "received").put("from", from) }
    return id
  }

  /** Takes an app that was only tried off this phone, with all it kept. When that throws it is still a tried one, and goes the next time. */
  fun removeTried(context: Context, id: String) {
    if (trial(context, id) == null) return
    val dir = HatchPaths.appDir(id)
    delete(dir.parentFile ?: return, dir)
    AppStores.forget(context, id)
    endTrial(context, id)
  }

  private fun patchManifest(id: String, edit: (JSONObject) -> Unit) {
    val f = File(HatchPaths.appDir(id), "app.json")
    try {
      val json = JSONObject(f.readText())
      edit(json)
      f.writeText(json.toString(2))
    } catch (_: Exception) {
    }
  }
}
