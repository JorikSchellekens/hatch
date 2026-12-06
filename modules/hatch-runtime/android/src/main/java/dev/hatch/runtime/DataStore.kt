package dev.hatch.runtime

import android.content.Context
import org.json.JSONObject
import java.io.File

/**
 * The personal data store (SPEC 6.7): one append-only JSON-lines file per
 * collection in Hatch's private storage, never on /sdcard.
 *
 *   files/hatch/data/<name>.jsonl   first line {"meta":{"owner":<appId>,"created":<ms>}},
 *                                   then record versions {"id","at","app","v"} or deletes {"id","del":1}
 *   files/hatch/data/_grants.json   {"<appId>": {"<collection>": true}} ("Always" answers)
 *
 * The newest line for an id wins. Compaction keeps the meta line and the newest
 * version of every live record; it runs under the same lock as append, so two
 * React instances writing at once never lose a line.
 */
object DataStore {
  private val NAME = Regex("^[a-z][a-z0-9_-]{0,31}(\\.[a-z][a-z0-9_-]{0,31}){1,3}$")

  fun isValidName(name: String) = NAME.matches(name)

  /** Called after every append (automations with a data trigger, SPEC 6.9). Must return fast. */
  @Volatile var onAppended: ((Context, String) -> Unit)? = null

  private fun dir(context: Context) = File(context.filesDir, "hatch/data").apply { mkdirs() }
  private fun file(context: Context, name: String) = File(dir(context), "$name.jsonl")
  private fun grantsFile(context: Context) = File(dir(context), "_grants.json")

  /** Lines of a collection (compacted first when most of them are superseded). */
  @Synchronized
  fun load(context: Context, name: String): List<String> {
    val f = file(context, name)
    if (!f.isFile) return emptyList()
    val lines = f.readLines().filter { it.isNotBlank() }
    if (lines.size > 64) {
      val kept = compacted(lines)
      if (kept.size * 2 < lines.size) {
        write(f, kept)
        return kept
      }
    }
    return lines
  }

  /** Appends one line. A new collection gets its meta line (owner = appId) first. Returns the owner. */
  @Synchronized
  fun append(context: Context, name: String, line: String, appId: String): String {
    val f = file(context, name)
    if (!f.isFile || f.length() == 0L) {
      val meta = JSONObject().put("meta", JSONObject().put("owner", appId).put("created", System.currentTimeMillis()))
      f.writeText(meta.toString() + "\n")
    }
    f.appendText(line.replace('\n', ' ').trim() + "\n")
    try { onAppended?.invoke(context.applicationContext, name) } catch (_: Exception) {}
    return ownerOf(f) ?: appId
  }

  /** [{name, owner}] for every collection on the phone. */
  @Synchronized
  fun list(context: Context): List<Map<String, String?>> =
    (dir(context).listFiles() ?: emptyArray())
      .filter { it.isFile && it.name.endsWith(".jsonl") }
      .map { it.name.removeSuffix(".jsonl") }
      .filter { isValidName(it) }
      .sorted()
      .map { mapOf("name" to it, "owner" to ownerOf(file(context, it))) }

  @Synchronized
  fun owner(context: Context, name: String): String? = ownerOf(file(context, name))

  private fun ownerOf(f: File): String? {
    if (!f.isFile) return null
    return try {
      val first = f.bufferedReader().use { it.readLine() } ?: return null
      JSONObject(first).optJSONObject("meta")?.optString("owner")?.ifEmpty { null }
    } catch (_: Exception) {
      null
    }
  }

  /** Meta lines, then the newest version of each live record, in first-seen order. */
  private fun compacted(lines: List<String>): List<String> {
    val meta = ArrayList<String>()
    val latest = LinkedHashMap<String, String?>()
    for (l in lines) {
      try {
        val o = JSONObject(l)
        if (o.has("meta")) {
          if (meta.isEmpty()) meta.add(l)
          continue
        }
        val id = o.optString("id")
        if (id.isEmpty()) continue
        latest[id] = if (o.optInt("del", 0) == 1) null else l
      } catch (_: Exception) {
        // A torn line (power loss mid-write) is dropped.
      }
    }
    return meta + latest.values.filterNotNull()
  }

  private fun write(f: File, lines: List<String>) {
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(lines.joinToString("\n", postfix = "\n"))
    if (!tmp.renameTo(f)) {
      f.delete()
      tmp.renameTo(f)
    }
  }

  // ---- grants: another app using a collection it does not own ----

  @Synchronized
  fun isGranted(context: Context, appId: String, name: String): Boolean = try {
    val f = grantsFile(context)
    f.isFile && JSONObject(f.readText()).optJSONObject(appId)?.optBoolean(name, false) == true
  } catch (_: Exception) {
    false
  }

  @Synchronized
  fun grant(context: Context, appId: String, name: String) {
    val f = grantsFile(context)
    val json = try {
      if (f.isFile) JSONObject(f.readText()) else JSONObject()
    } catch (_: Exception) {
      JSONObject()
    }
    val forApp = json.optJSONObject(appId) ?: JSONObject().also { json.put(appId, it) }
    forApp.put(name, true)
    write(f, listOf(json.toString()))
  }

  /** {collection: true} saved for an app (for Settings). */
  @Synchronized
  fun grantsOf(context: Context, appId: String): List<String> = try {
    val f = grantsFile(context)
    val o: JSONObject? = if (f.isFile) JSONObject(f.readText()).optJSONObject(appId) else null
    if (o == null) emptyList() else o.keys().asSequence().filter { o.optBoolean(it, false) }.toList()
  } catch (_: Exception) {
    emptyList()
  }

  @Synchronized
  fun revoke(context: Context, appId: String, name: String?) {
    val f = grantsFile(context)
    val json = try {
      if (f.isFile) JSONObject(f.readText()) else return
    } catch (_: Exception) {
      return
    }
    if (name == null) json.remove(appId) else json.optJSONObject(appId)?.remove(name)
    write(f, listOf(json.toString()))
  }
}
