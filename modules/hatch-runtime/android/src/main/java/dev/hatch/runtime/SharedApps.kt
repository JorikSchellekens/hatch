package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * Apps that travel between phones (SPEC 6.5, 6.10): one package, one transport,
 * one update path, for apps shared by link and apps of a group.
 *
 * Package: the .hatch zip (ReceivedApps.pack), version = hash of dist/ ([codeVersion]).
 * Share as file sends the same zip.
 *
 * Sender: [publish] serves the app on its one link (the groups engine,
 * packages/bare/src/shares.js) and, for groups this phone made, puts that link
 * in the group's "app" record. Called on Share, on invite, and after each change
 * (only for apps already shared or with a group).
 *
 * Receiver: [installFromLink] fetches over P2P, runs the .hatch checks, installs
 * locked (SPEC 13) and follows the link. Group members get the link from the
 * group's "app" record (JoinActivity) and do the same. When the sender serves a
 * new version, [applyUpdate] swaps the code in with Undo; a person who changed
 * their copy has a fork and stops following (open decision, PROGRESS.md "who
 * can change a shared app"). app.json keeps "share": {id, version, code, skip,
 * forked, stopped}. Each group has its own share of the app (rotated when a
 * member is removed); the direct link is separate and lives until Stop sharing.
 */
object SharedApps {
  private const val TAG = "HatchSharedApps"
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var hooked = false

  /** Hash of the app's built code (dist/), the version other phones see. */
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

  private fun patchShare(appId: String, edit: (JSONObject) -> Unit) {
    val f = File(HatchPaths.appDir(appId), "app.json")
    try {
      val json = JSONObject(f.readText())
      val g = json.optJSONObject("share") ?: JSONObject()
      edit(g)
      json.put("share", g)
      f.writeText(json.toString(2))
    } catch (_: Exception) {
    }
  }

  /** The name in "Jorik shared Tip Splitter with you": the groups name, else the phone owner's name. */
  fun myName(context: Context): String? = GroupNames.saved(context) ?: GroupNames.guess(context).ifEmpty { null }

  // ---- sender ----

  /** Serves a packed app: its direct link (scope null) or its own share for one group. */
  private suspend fun serve(context: Context, appId: String, zip: File, version: String, scope: String?): String {
    val name = ReceivedApps.nameOf(HatchPaths.appDir(appId), appId)
    val pkg = JSONObject().put("path", zip.absolutePath).put("name", name).put("version", version)
    if (scope != null) pkg.put("scope", scope)
    val r = JSONObject(GroupsEngine.call(context, "shareApp", JSONArray().put(appId).put(pkg), null))
    // So a phone in a pocket still serves now and then.
    GroupsCatchUp.schedule(context)
    return r.getString("link")
  }

  private fun sharesFile(context: Context) = File(context.filesDir, "hatch/groups/shares.json")

  /** This app's direct link, if it is being shared (read without the engine): {at} or null. */
  fun directLink(context: Context, appId: String): JSONObject? = try {
    JSONObject(sharesFile(context).readText()).optJSONObject(appId)?.takeIf { !it.has("stopped") && it.has("secret") }
  } catch (_: Exception) {
    null
  }

  /**
   * Serves the current code on the app's direct link (if it has one, or [direct])
   * and on the own share of each group this phone made, which the group points
   * at. Called on Share, on invite and after each change. Returns the direct
   * link when one is served.
   */
  suspend fun publish(context: Context, appId: String, direct: Boolean = false): String? {
    if (appId == "home" && !direct) return null
    val version = codeVersion(appId) ?: return null
    val groups = JSONArray(GroupsEngine.call(context, "list", JSONArray().put(JSONObject().put("appId", appId)), null))
    val mine = (0 until groups.length()).map { groups.getJSONObject(it) }
      .filter { !it.optBoolean("removed") && !it.optBoolean("moving") && it.optString("creator") == it.optString("me") }
    val withLink = direct || directLink(context, appId) != null
    if (!withLink && mine.isEmpty()) return null
    myName(context)?.let { GroupsEngine.call(context, "setMe", JSONArray().put(JSONObject().put("name", it)), null) }
    val tmp = File(context.cacheDir, "share-out/$appId.hatch")
    try {
      withContext(Dispatchers.IO) { ReceivedApps.pack(appId, tmp) }
      val name = manifest(appId)?.optString("name")?.ifEmpty { null } ?: appId
      for (g in mine) {
        val id = g.getString("id")
        val link = serve(context, appId, tmp, version, id)
        GroupsEngine.call(context, "setApp", JSONArray().put(id).put(JSONObject().put("link", link).put("version", version).put("name", name)), null)
      }
      return if (withLink) serve(context, appId, tmp, version, null) else null
    } finally {
      tmp.delete()
    }
  }

  /** Shared links: when this app's link was made, with Stop sharing (SPEC 6.5). */
  suspend fun manageLinks(activity: Activity, appId: String): String {
    val rec = directLink(activity, appId) ?: return "none"
    val name = ReceivedApps.nameOf(HatchPaths.appDir(appId), appId)
    val since = java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(rec.optLong("at")))
    val answer = kotlinx.coroutines.CompletableDeferred<Boolean>()
    withContext(Dispatchers.Main) {
      Dialogs.builder(activity)
        .setTitle(Copy.linksTitle(name))
        .setMessage(Copy.linksBody(since, name))
        .setPositiveButton(Copy.LINKS_STOP) { _, _ -> answer.complete(true) }
        .setNegativeButton(Copy.CLOSE) { _, _ -> answer.complete(false) }
        .setOnCancelListener { answer.complete(false) }
        .show()
    }
    if (!answer.await()) return "kept"
    GroupsEngine.call(activity, "shareStop", JSONArray().put(appId), null)
    withContext(Dispatchers.Main) { Dialogs.toast(activity, Copy.LINKS_STOPPED) }
    return "stopped"
  }

  /** Share: serve the app, then the share sheet with "Jorik shared Tip Splitter with you: <link>". */
  suspend fun shareLink(activity: Activity, appId: String): String {
    if (!GroupsEngine.available(activity)) {
      Dialogs.toast(activity, Copy.LINK_UNAVAILABLE)
      return "failed"
    }
    return try {
      val link = publish(activity, appId, direct = true) ?: throw IllegalStateException("$appId has no built bundle yet")
      val name = ReceivedApps.nameOf(HatchPaths.appDir(appId), appId)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, Copy.linkMessage(myName(activity), name, link))
      }
      activity.startActivity(Intent.createChooser(send, Copy.linkShareTitle(name)))
      "shared"
    } catch (e: Exception) {
      Log.w(TAG, "share link failed: ${e.message}")
      Dialogs.toast(activity, Copy.LINK_SHARE_FAILED)
      "failed"
    }
  }

  /** hatch.share.link: the same link Share sends, as text (made or reused, and served from now on). */
  suspend fun link(context: Context, appId: String): String {
    if (!GroupsEngine.available(context)) throw expo.modules.kotlin.exception.CodedException("ERR_UNAVAILABLE", Copy.LINK_UNAVAILABLE, null)
    return publish(context, appId, direct = true)
      ?: throw expo.modules.kotlin.exception.CodedException("ERR_NO_BUNDLE", "$appId has no built bundle yet", null)
  }

  // ---- receiver ----

  class NotAnApp(message: String) : Exception(message)

  /**
   * Fetches the app behind [link] from the sender's phone, checks it like a
   * .hatch file, installs it locked and follows the link. Returns the app id,
   * or null for a home screen (offered with its own question). [onProgress]:
   * percent and package size while blocks arrive.
   */
  suspend fun installFromLink(activity: Activity, link: String, from: String?, onProgress: (Int, Long) -> Unit, onHome: (ReceivedApps.Package, String?) -> Unit): String? {
    val peek = JSONObject(GroupsEngine.call(activity, "sharePeek", JSONArray().put(link), null))
    val shareId = peek.getString("id")
    val off = GroupsEngine.onEvent { ev ->
      if (ev.optString("type") != "shareProgress" || ev.optString("id") != shareId) return@onEvent
      val total = ev.optInt("total")
      onProgress(if (total > 0) 100 * ev.optInt("got") / total else 0, ev.optLong("size"))
    }
    val got = try {
      JSONObject(GroupsEngine.call(activity, "shareFetch", JSONArray().put(link).put(JSONObject().put("reach", REACH_MS).put("timeout", 170_000)), null))
    } finally {
      off()
    }
    // The name in a link is only a claim: shown as is only when it is someone in a group here.
    // Unknown names are not recorded: the app shows no "From" and updates say "Someone changed".
    val sender = from?.takeIf { peek.optBoolean("known") }
    val version = got.optString("version")
    val zip = File(got.getString("path"))
    val pkg = try {
      withContext(Dispatchers.IO) { zip.inputStream().use { ReceivedApps.unpack(activity, it) } }
    } catch (e: IllegalArgumentException) {
      throw NotAnApp(e.message ?: "not a Hatch app")
    } finally {
      zip.delete()
    }
    if (pkg.id == "home") {
      // A home screen asks its own question (SPEC 6.5) and does not follow the link.
      withContext(Dispatchers.Main) { onHome(pkg, sender) }
      return null
    }
    val id = withContext(Dispatchers.IO) {
      val id = ReceivedApps.install(activity, pkg, sender ?: "")
      val f = File(HatchPaths.appDir(id), "app.json")
      val json = JSONObject(f.readText())
      json.remove("group") // the sender's own state, not this copy's
      json.put("share", JSONObject().put("id", shareId).put("version", version).put("code", codeVersion(id) ?: ""))
      f.writeText(json.toString(2))
      id
    }
    GroupsEngine.call(activity, "shareFollow", JSONArray().put(link).put(JSONObject().put("appId", id).put("version", version)), null)
    GroupsCatchUp.schedule(activity)
    Share.emitAppsChanged(id)
    Foreground.application?.let { Instances.warmSpare(it) }
    return id
  }

  /** How long to look for the sender's phone before saying it isn't reachable. Needs measuring on phones. */
  const val REACH_MS = 45_000

  /** Listen for new versions. Called once when the groups engine first starts. */
  fun hook(context: Context) {
    if (hooked) return
    hooked = true
    val app = context.applicationContext
    GroupsEngine.onEvent { ev ->
      when (ev.optString("type")) {
        // The group points at another link (a member was removed, so its share rotated): follow that one.
        "app" -> scope.launch { runCatching { followGroupApp(app, ev.getString("group")) }.onFailure { Log.w(TAG, "group app: ${it.message}") } }
        "shareUpdate" -> scope.launch { runCatching { update(app, ev) }.onFailure { Log.w(TAG, "update: ${it.message}") } }
        // The sender stopped sharing, or the group moved on without this phone: keep the copy, quietly.
        "shareStopped" -> ev.optString("appId").takeIf { HatchPaths.isValidId(it) }?.let { id ->
          if (manifest(id)?.optJSONObject("share")?.optString("id") == ev.optString("id")) {
            patchShare(id) { it.put("stopped", true) }
            Share.emitAppsChanged(id)
          }
        }
      }
    }
  }

  private suspend fun followGroupApp(context: Context, groupId: String) {
    val info = JSONObject(GroupsEngine.call(context, "info", JSONArray().put(groupId), null))
    if (info.optString("creator") == info.optString("me")) return
    val appId = info.optString("appId").takeIf { HatchPaths.isValidId(it) } ?: return
    val share = manifest(appId)?.optJSONObject("share") ?: return
    val raw = GroupsEngine.call(context, "appInfo", JSONArray().put(groupId), null)
    if (raw == "null") return
    val link = JSONObject(raw).optString("link")
    val id = JSONObject(GroupsEngine.call(context, "sharePeek", JSONArray().put(link), null)).getString("id")
    if (id == share.optString("id") || share.optBoolean("forked")) return
    patchShare(appId) { it.put("id", id).remove("stopped") }
    GroupsEngine.call(context, "shareFollow", JSONArray().put(link).put(JSONObject().put("appId", appId).put("version", share.optString("version"))), null)
  }

  /**
   * The sender served a new version ({type:"shareUpdate", appId, version, from}):
   * skips a version already here or undone, stops for a fork, else swaps the
   * code in with Undo and says "{sender} changed {app}".
   */
  private suspend fun update(context: Context, ev: JSONObject) {
    val appId = ev.optString("appId")
    if (!HatchPaths.isValidId(appId)) return
    val unfollow = suspend { GroupsEngine.call(context, "shareUnfollow", JSONArray().put(appId), null) }
    val g = manifest(appId)?.optJSONObject("share")
    if (g == null) {
      unfollow() // deleted here
      return
    }
    val incoming = ev.optString("version")
    if (incoming.isEmpty() || incoming == g.optString("version") || incoming == g.optString("skip") || g.optBoolean("forked") || g.optBoolean("stopped")) return
    val recorded = g.optString("code")
    if (recorded.isNotEmpty() && codeVersion(appId) != recorded) {
      patchShare(appId) { it.put("forked", true) }
      unfollow()
      return
    }
    val zip = File(JSONObject(GroupsEngine.call(context, "shareFollowGet", JSONArray().put(appId), null)).getString("path"))
    val pkg = try {
      zip.inputStream().use { ReceivedApps.unpack(context, it) }
    } finally {
      zip.delete()
    }
    replaceCode(context, appId, pkg.dir)
    pkg.dir.deleteRecursively()
    patchShare(appId) { it.put("version", incoming).put("code", codeVersion(appId) ?: "").remove("skip") }
    GroupsEngine.call(context, "shareFollowSet", JSONArray().put(appId).put(incoming), null)
    Log.i(TAG, "$appId updated to $incoming")
    // The sender as recorded when it was added (a link's name is only trusted when known then).
    GroupUpdateNotice.show(context, appId, manifest(appId)?.optString("name")?.ifEmpty { null } ?: appId, manifest(appId)?.optString("from")?.ifEmpty { null })
    Share.emitAppsChanged(appId) // an open app reloads by itself (BundleWatcher)
  }

  private fun prevDir(context: Context, appId: String) = File(context.filesDir, "hatch/share-prev/$appId")

  /** Swaps in the new code; app.json keeps this phone's id, origin, sender and share state. */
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
    fresh.remove("share")
    if (keep != null) for (k in listOf("id", "origin", "from", "share")) if (keep.has(k)) fresh.put(k, keep.get(k))
    File(dir, "app.json").writeText(fresh.toString(2))
  }

  /** Undo the last update: the old code comes back and that version is skipped. */
  fun undoUpdate(context: Context, appId: String): Boolean {
    val prev = prevDir(context, appId)
    if (!prev.isDirectory) return false
    val skipped = manifest(appId)?.optJSONObject("share")?.optString("version")
    replaceCode(context, appId, prev)
    prev.deleteRecursively()
    patchShare(appId) { g ->
      if (!skipped.isNullOrEmpty()) g.put("skip", skipped)
      g.put("code", codeVersion(appId) ?: "")
    }
    Share.emitAppsChanged(appId) // an open app reloads by itself (BundleWatcher)
    return true
  }

  // ---- the engine runs when there is something to serve or follow ----

  /** Start the engine when Hatch comes on screen if this phone shares or follows anything. */
  fun startSeeding(context: Context) {
    val app = context.applicationContext
    Foreground.onChange { front ->
      if (!front || !GroupsEngine.available(app)) return@onChange
      val dir = File(app.filesDir, "hatch/groups")
      val any = listOf("shares.json", "follows.json").any { f ->
        runCatching { JSONObject(File(dir, f).readText()).length() > 0 }.getOrDefault(false)
      }
      if (any) scope.launch { runCatching { GroupsEngine.call(app, "shareList", JSONArray(), null) } }
    }
  }

  /** Anything to serve or follow (the catch-up job keeps the engine up for a minute then). */
  suspend fun busy(context: Context): Boolean {
    val shares = JSONArray(GroupsEngine.call(context, "shareList", JSONArray(), null)).length()
    val follows = JSONArray(GroupsEngine.call(context, "shareFollowList", JSONArray(), null)).length()
    return shares + follows > 0
  }
}
