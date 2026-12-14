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
 * Which apps are received is recorded in Hatch's private storage
 * (files/hatch/received.json), not trusted from app.json on /sdcard: a received
 * app must not be able to make itself local by editing its own folder. app.json
 * also gets origin "received" and from "<sender>", for display.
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

  @Synchronized
  private fun read(context: Context): JSONObject = try {
    val f = file(context)
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    JSONObject()
  }

  @Synchronized
  private fun write(context: Context, json: JSONObject) {
    val f = file(context)
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(json.toString())
    tmp.renameTo(f)
  }

  fun isReceived(context: Context, id: String): Boolean = read(context).has(id)

  fun any(context: Context): Boolean = read(context).length() > 0

  fun info(context: Context, id: String): Info? {
    val o = read(context).optJSONObject(id) ?: return null
    return Info(id, o.optString("name", id), o.optString("from", ""))
  }

  /** Unlock (SPEC 13): the app becomes local and runs in the shared instance from its next open. */
  @Synchronized
  fun unlock(context: Context, id: String) {
    val json = read(context)
    json.remove(id)
    write(context, json)
    patchManifest(id) { it.put("origin", "local") }
  }

  @Synchronized
  fun forget(context: Context, id: String) {
    val json = read(context)
    if (json.has(id)) {
      json.remove(id)
      write(context, json)
    }
  }

  // ---- packing ----

  /** False for a link, or anything behind one: what it points to is not part of the app, so it is never packed or copied. */
  private fun own(dir: File, f: File): Boolean =
    f == dir || f.canonicalPath == dir.canonicalPath + File.separator + f.relativeTo(dir).path

  /** Copies an app folder's own files (not .hatch/) into [to], replacing what has the same top-level name there. */
  fun copyCode(from: File, to: File) {
    for (f in from.listFiles() ?: emptyArray()) {
      if (f.name == ".hatch") continue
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
        .onEnter { d -> d == dir || d.name !in setOf(".hatch", "node_modules", ".git") && own(dir, d) }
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
          val first = name.substringBefore('/')
          if (first == ".hatch" || first == "node_modules" || first == ".git") continue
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
   * app gets the next free id ("tip-splitter-2"). Returns the installed id.
   */
  @Synchronized
  fun install(context: Context, pkg: Package, from: String): String {
    var id = pkg.id
    var n = 2
    while (HatchPaths.appDir(id).exists()) {
      val base = pkg.id.take(60)
      id = "$base-$n"
      n += 1
    }
    val dest = HatchPaths.appDir(id)
    dest.parentFile?.mkdirs()
    if (!pkg.dir.renameTo(dest)) {
      // Private cache and /sdcard are different file systems: copy instead.
      pkg.dir.copyRecursively(dest, overwrite = false)
      pkg.dir.deleteRecursively()
    }
    val json = read(context)
    json.put(id, JSONObject().put("name", pkg.name).put("from", from).put("at", System.currentTimeMillis()))
    write(context, json)
    patchManifest(id) { it.put("id", id).put("origin", "received").put("from", from) }
    return id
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
