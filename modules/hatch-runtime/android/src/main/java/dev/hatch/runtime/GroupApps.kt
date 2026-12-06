package dev.hatch.runtime

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * The app travels with its group (SPEC 6.10).
 *
 * Creator: publish() packs the app (.hatch zip) into the group when its code
 * changed (version = hash of dist/). Called on invite and after each change.
 *
 * Members: when a new version arrives it replaces the app's code on this phone
 * (data stays), keeping the old code so Undo can put it back. A member who
 * changed the app themselves has a fork: updates stop for them (open decision,
 * PROGRESS.md "who can change a shared app").
 */
object GroupApps {
  private const val TAG = "HatchGroupApps"
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var hooked = false

  /** Hash of the app's built code (dist/), the version a group sees. */
  fun codeVersion(appId: String): String? {
    val dist = File(HatchPaths.appDir(appId), "dist")
    if (!dist.isDirectory) return null
    val md = MessageDigest.getInstance("SHA-256")
    dist.walkTopDown().filter { it.isFile }.sortedBy { it.path }.forEach { f ->
      md.update(f.relativeTo(dist).invariantSeparatorsPath.toByteArray())
      md.update(0)
      f.inputStream().use { input ->
        val buf = ByteArray(64 * 1024)
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          md.update(buf, 0, n)
        }
      }
    }
    return md.digest().joinToString("") { "%02x".format(it) }.take(16)
  }

  private fun manifest(appId: String): JSONObject? = try {
    JSONObject(File(HatchPaths.appDir(appId), "app.json").readText())
  } catch (_: Exception) {
    null
  }

  private fun patchGroup(appId: String, edit: (JSONObject) -> Unit) {
    val f = File(HatchPaths.appDir(appId), "app.json")
    try {
      val json = JSONObject(f.readText())
      val g = json.optJSONObject("group") ?: JSONObject()
      edit(g)
      json.put("group", g)
      f.writeText(json.toString(2))
    } catch (_: Exception) {
    }
  }

  /** Creator side: sends the current code to every group of this app this phone made. Returns how many got it. */
  suspend fun publish(context: Context, appId: String): Int {
    val version = codeVersion(appId) ?: return 0
    val groups = JSONArray(GroupsEngine.call(context, "list", JSONArray().put(JSONObject().put("appId", appId)), null))
    var n = 0
    for (i in 0 until groups.length()) {
      val g = groups.getJSONObject(i)
      if (g.optBoolean("removed") || g.optString("creator") != g.optString("me")) continue
      val tmp = File(context.cacheDir, "group-app-$appId.hatch")
      try {
        ReceivedApps.pack(appId, tmp)
        val name = manifest(appId)?.optString("name")?.ifEmpty { null } ?: appId
        GroupsEngine.call(context, "setApp", JSONArray().put(g.getString("id")).put(JSONObject().put("path", tmp.absolutePath).put("version", version).put("name", name)), null)
        n += 1
      } finally {
        tmp.delete()
      }
    }
    if (n > 0) patchGroup(appId) { it.put("version", version).put("code", version) }
    return n
  }

  /** Members: listen for new versions. Called once when the groups engine first starts. */
  fun hook(context: Context) {
    if (hooked) return
    hooked = true
    val app = context.applicationContext
    GroupsEngine.onEvent { ev ->
      if (ev.optString("type") == "app") scope.launch { runCatching { maybeUpdate(app, ev.getString("group")) }.onFailure { Log.w(TAG, "update: ${it.message}") } }
    }
  }

  private fun appForGroup(groupId: String): String? {
    val apps = HatchPaths.apps.listFiles() ?: return null
    for (d in apps) {
      val g = manifest(d.name)?.optJSONObject("group") ?: continue
      if (g.optString("id") == groupId) return d.name
    }
    return null
  }

  private suspend fun maybeUpdate(context: Context, groupId: String) {
    val appId = appForGroup(groupId) ?: return
    val g = manifest(appId)?.optJSONObject("group") ?: return
    val info = JSONObject(GroupsEngine.call(context, "info", JSONArray().put(groupId), null))
    if (info.optString("creator") == info.optString("me")) return
    val appRaw = GroupsEngine.call(context, "appInfo", JSONArray().put(groupId), null)
    if (appRaw == "null") return
    val incoming = JSONObject(appRaw).optString("version")
    if (incoming.isEmpty() || incoming == g.optString("version") || incoming == g.optString("skip")) return
    if (g.optBoolean("forked")) return
    // Changed on this phone since the last update: the member's own version, keep it.
    val recorded = g.optString("code")
    if (recorded.isNotEmpty() && codeVersion(appId) != recorded) {
      patchGroup(appId) { it.put("forked", true) }
      return
    }
    val got = JSONObject(GroupsEngine.call(context, "getApp", JSONArray().put(groupId), null))
    val pkg = File(got.getString("path")).inputStream().use { ReceivedApps.unpack(context, it) }
    replaceCode(context, appId, pkg.dir)
    pkg.dir.deleteRecursively()
    patchGroup(appId) { it.put("version", incoming).put("code", codeVersion(appId) ?: "").remove("skip") }
    Log.i(TAG, "$appId updated to $incoming from its group")
    val creatorName = info.optJSONArray("members")?.let { m -> (0 until m.length()).map { m.getJSONObject(it) }.firstOrNull { it.optBoolean("creator") }?.optString("name") }
    GroupUpdateNotice.show(context, appId, manifest(appId)?.optString("name")?.ifEmpty { null } ?: appId, creatorName)
    Share.emitAppsChanged(appId) // an open app reloads by itself (BundleWatcher)
  }

  private fun prevDir(context: Context, appId: String) = File(context.filesDir, "hatch/group-prev/$appId")

  /** Swaps in the new code; app.json keeps this phone's id, origin, sender and group. */
  private fun replaceCode(context: Context, appId: String, from: File) {
    val dir = HatchPaths.appDir(appId)
    val prev = prevDir(context, appId)
    prev.deleteRecursively()
    prev.mkdirs()
    val keep = manifest(appId)
    for (f in dir.listFiles() ?: emptyArray()) {
      if (f.name == ".hatch") continue
      f.copyRecursively(File(prev, f.name), overwrite = true)
    }
    for (f in from.listFiles() ?: emptyArray()) {
      if (f.name == ".hatch") continue
      val dest = File(dir, f.name)
      dest.deleteRecursively()
      f.copyRecursively(dest, overwrite = true)
    }
    val fresh = manifest(appId) ?: JSONObject()
    if (keep != null) for (k in listOf("id", "origin", "from", "group")) if (keep.has(k)) fresh.put(k, keep.get(k))
    File(dir, "app.json").writeText(fresh.toString(2))
  }

  /** Undo the last update from the group: the old code comes back and that version is skipped. */
  fun undoUpdate(context: Context, appId: String): Boolean {
    val prev = prevDir(context, appId)
    if (!prev.isDirectory) return false
    val skipped = manifest(appId)?.optJSONObject("group")?.optString("version")
    replaceCode(context, appId, prev)
    prev.deleteRecursively()
    patchGroup(appId) { g ->
      if (!skipped.isNullOrEmpty()) g.put("skip", skipped)
      g.put("code", codeVersion(appId) ?: "")
    }
    Share.emitAppsChanged(appId) // an open app reloads by itself (BundleWatcher)
    return true
  }
}
