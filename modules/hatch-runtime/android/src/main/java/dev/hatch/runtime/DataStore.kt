package dev.hatch.runtime

import android.content.Context
import org.json.JSONObject
import java.io.File

/**
 * Data grants (SPEC 6.6): which app may use another app's personal records.
 * The records themselves live in the data engine (GroupsEngine, packages/bare);
 * this file keeps only the owner's "Always" answers.
 *
 *   files/hatch/data/_grants.json   {"<appId>": {"<other appId>": true}}
 */
object DataStore {
  private fun dir(context: Context) = File(context.filesDir, "hatch/data").apply { mkdirs() }
  private fun grantsFile(context: Context) = File(dir(context), "_grants.json")

  private fun read(context: Context): JSONObject = try {
    val f = grantsFile(context)
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    JSONObject()
  }

  private fun write(context: Context, json: JSONObject) {
    val f = grantsFile(context)
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(json.toString())
    if (!tmp.renameTo(f)) {
      f.delete()
      tmp.renameTo(f)
    }
  }

  @Synchronized
  fun isGranted(context: Context, appId: String, owner: String): Boolean =
    read(context).optJSONObject(appId)?.optBoolean(owner, false) == true

  @Synchronized
  fun grant(context: Context, appId: String, owner: String) {
    val json = read(context)
    val forApp = json.optJSONObject(appId) ?: JSONObject().also { json.put(appId, it) }
    forApp.put(owner, true)
    write(context, json)
  }

  /** Apps whose records `appId` was allowed with "Always" (for Settings). */
  @Synchronized
  fun grantsOf(context: Context, appId: String): List<String> {
    val o = read(context).optJSONObject(appId) ?: return emptyList()
    return o.keys().asSequence().filter { o.optBoolean(it, false) }.toList()
  }

  @Synchronized
  fun revoke(context: Context, appId: String, owner: String?) {
    val json = read(context)
    if (owner == null) json.remove(appId) else json.optJSONObject(appId)?.remove(owner)
    write(context, json)
  }
}
