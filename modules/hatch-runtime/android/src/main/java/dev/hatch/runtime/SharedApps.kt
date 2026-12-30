package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
 * Receiver: [installFromLink] fetches over P2P, runs the .hatch checks and installs
 * locked (SPEC 13): to try, until [keep], which follows the link. Group members get
 * the link from the group's "app" record (ShareLinkActivity) and keep it at once. When the sender serves a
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
    val name = linkName(appId)
    val pkg = JSONObject().put("path", zip.absolutePath).put("name", name).put("version", version)
    look(appId).let { l -> l.keys().forEach { pkg.put(it, l.get(it)) } }
    if (scope != null) pkg.put("scope", scope)
    val r = JSONObject(GroupsEngine.call(context, "shareApp", JSONArray().put(appId).put(pkg), null))
    // So a phone in a pocket still serves now and then.
    GroupsCatchUp.schedule(context)
    return r.getString("link")
  }

  private fun linkName(appId: String) = if (appId == "home") Copy.HOME_SCREEN else ReceivedApps.nameOf(HatchPaths.appDir(appId), appId)

  /** The app's own drawing and colour, for a link to carry: {icon?, color?}. link.js leaves out a big drawing. */
  fun look(appId: String): JSONObject {
    val out = JSONObject()
    manifest(appId)?.optString("color")?.ifEmpty { null }?.let { out.put("color", it) }
    val svg = File(HatchPaths.appDir(appId), "icon.svg")
    if (svg.isFile && svg.length() < 4000) runCatching { out.put("icon", svg.readText()) }
    return out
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
      val name = linkName(appId)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, Copy.linkMessage(myName(activity), name, link))
      }
      activity.startActivity(Intent.createChooser(send, Copy.linkShareTitle(name)))
      Journal.note("share", appId, "done", more = mapOf("what" to "link"))
      "shared"
    } catch (e: Exception) {
      Journal.failed("share", appId, e, mapOf("what" to "link"))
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
   * .hatch file and installs it locked. It follows the link at once, or with
   * [trial] when the person keeps it. Returns the app id,
   * or null for a home screen (offered with its own question). [onProgress]:
   * percent and package size while blocks arrive.
   */
  suspend fun installFromLink(context: Context, link: String, trial: Boolean = false, onProgress: (Int, Long) -> Unit, onHome: (ReceivedApps.Package, String?) -> Unit): String? {
    val peek = JSONObject(GroupsEngine.call(context, "linkPeek", JSONArray().put(link), null))
    val shareId = peek.getString("id")
    val off = GroupsEngine.onEvent { ev ->
      if (ev.optString("type") != "shareProgress" || ev.optString("id") != shareId) return@onEvent
      val total = ev.optInt("total")
      onProgress(if (total > 0) 100 * ev.optInt("got") / total else 0, ev.optLong("size"))
    }
    val got = try {
      JSONObject(GroupsEngine.call(context, "shareFetch", JSONArray().put(link).put(JSONObject().put("reach", REACH_MS).put("timeout", 170_000)), null))
    } finally {
      off()
    }
    // The name in a link is a claim: recorded only when a phone from a group here signed it.
    // Otherwise the app shows no "From" and updates say "Someone changed".
    val sender = peek.optString("from").takeIf { peek.optBoolean("known") && it.isNotEmpty() }
    val version = got.optString("version")
    val zip = File(got.getString("path"))
    val pkg = try {
      withContext(Dispatchers.IO) { zip.inputStream().use { ReceivedApps.unpack(context, it) } }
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
    // The person's records go along to their other devices, so an app there may have used the id this one asks for.
    val records = JSONArray(GroupsEngine.call(context, "catalog", JSONArray().put(JSONObject()), null))
    val used = (0 until records.length()).map { records.getJSONObject(it).optString("ns") }.toSet()
    val id = withContext(Dispatchers.IO) {
      val id = ReceivedApps.install(context, pkg, sender ?: "", shareId, if (trial) JSONObject().put("link", link).put("version", version).put("at", System.currentTimeMillis()) else null, used)
      val f = File(HatchPaths.appDir(id), "app.json")
      val json = JSONObject(f.readText())
      json.remove("group") // the sender's own state, not this copy's
      json.put("share", JSONObject().put("id", shareId).put("version", version).put("code", codeVersion(id) ?: ""))
      f.writeText(json.toString(2))
      id
    }
    if (!trial) follow(context, link, id, version)
    Journal.note("share", id, "done", more = mapOf("what" to "received"))
    Share.emitAppsChanged(id)
    Instances.scheduleSpare()
    return id
  }

  private suspend fun follow(context: Context, link: String, appId: String, version: String) {
    GroupsEngine.call(context, "shareFollow", JSONArray().put(link).put(JSONObject().put("appId", appId).put("version", version)), null)
    GroupsCatchUp.schedule(context)
  }

  /** The app this link already brought here, tried or kept: the same link again opens it. */
  fun fromLink(context: Context, link: String): String? {
    val shareId = Regex("/a/([0-9a-f]{16})#").find(link)?.groupValues?.get(1) ?: return null
    return ReceivedApps.fromShare(context, shareId)?.takeIf { manifest(it)?.optJSONObject("share")?.optBoolean("forked") != true }
  }

  /** Keep: the tried app goes on the home screen and gets its maker's changes. */
  suspend fun keep(context: Context, appId: String) {
    val t = ReceivedApps.trial(context, appId) ?: return
    ReceivedApps.endTrial(context, appId)
    Share.emitAppsChanged(appId)
    follow(context, t.getString("link"), appId, t.optString("version"))
  }

  /** Apps tried and not kept go after a day, with all they kept. One that is open stays until the next time, one with a group stays. */
  private suspend fun sweepTried(context: Context) {
    for ((id, t) in ReceivedApps.trials(context)) {
      if (System.currentTimeMillis() - t.optLong("at") < TRIAL_MS || MiniAppActivity.running.containsKey(id)) continue
      runCatching {
        // Its records are the data engine's; the rest is AppStores'.
        if (GroupsEngine.call(context, "forget", JSONArray().put(id), null) == "true") ReceivedApps.removeTried(context, id)
      }.onFailure { Log.w(TAG, "tried app $id: ${it.message}") }
    }
  }

  private const val TRIAL_MS = 24 * 60 * 60 * 1000L

  /** Is this app getting its maker's changes? */
  fun follows(appId: String): Boolean = manifest(appId)?.optJSONObject("share").let { it != null && !it.optBoolean("forked") && !it.optBoolean("stopped") }

  /** Stop updates: the app stays as it is now. What a group keeps goes on arriving. */
  suspend fun stopUpdates(context: Context, appId: String) {
    patchShare(appId) { it.put("forked", true) }
    GroupsEngine.call(context, "shareUnfollow", JSONArray().put(appId), null)
    Share.emitAppsChanged(appId)
  }

  /** The app is the person's own from here (Unlock): nothing of its maker's comes in any more, and no old version of theirs goes back over it. */
  fun leaveMaker(context: Context, appId: String) {
    val following = follows(appId)
    if (manifest(appId)?.optJSONObject("share") != null) patchShare(appId) { it.put("forked", true) }
    prevDir(context, appId).deleteRecursively()
    if (following) scope.launch { runCatching { GroupsEngine.call(context, "shareUnfollow", JSONArray().put(appId), null) } }
  }

  /** The person's own app takes no code from anyone, whatever its app.json says. */
  private fun isOwn(context: Context, appId: String) = appId != "home" && !ReceivedApps.isReceived(context, appId)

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
        "joinDone" -> scope.launch { finishJoins(app) }
        "shareUpdate" -> scope.launch { runCatching { update(app, ev) }.onFailure {
          Log.w(TAG, "update: ${it.message}")
          Journal.failed("share", ev.optString("appId"), it, mapOf("what" to "update"))
        } }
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

  // ---- joining a group ----

  /** Links ShareLinkActivity is joining with now: it finishes those itself, on screen. */
  val joiningHere: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
  private val finishing = Mutex()

  /** This phone was let into a group: its app comes with it. Resolves the app's id here. */
  suspend fun appOfGroup(context: Context, groupId: String): String {
    val t0 = System.currentTimeMillis()
    var raw = "null"
    while (raw == "null") {
      raw = GroupsEngine.call(context, "appInfo", JSONArray().put(groupId), null)
      if (raw != "null") break
      if (System.currentTimeMillis() - t0 > 120_000) throw IllegalStateException("the app did not arrive")
      delay(1000)
    }
    val link = JSONObject(raw).getString("link")
    // The app may be here already, from a link or another group of the same maker's.
    val id = fromLink(context, link)?.also { keep(context, it) }
      ?: installFromLink(context, link, onProgress = { _, _ -> }, onHome = { pkg, _ -> pkg.dir.deleteRecursively() })
      ?: throw IllegalStateException("a group cannot carry a home screen")
    GroupsEngine.call(context, "bind", JSONArray().put(groupId).put(id), null)
    GroupsCatchUp.schedule(context)
    return id
  }

  /** Groups someone let this phone into after the person stopped waiting: gets their app and says so. What fails is tried again next time. */
  suspend fun finishJoins(context: Context) = finishing.withLock {
    if (joiningHere.isNotEmpty()) return@withLock
    runCatching {
      val groups = JSONArray(GroupsEngine.call(context, "list", JSONArray(), null))
      for (i in 0 until groups.length()) {
        val g = groups.getJSONObject(i)
        if (g.optBoolean("bound", true) || g.optBoolean("removed")) continue
        runCatching {
          val id = appOfGroup(context, g.getString("id"))
          GroupJoinNotice.show(context, id, g.getString("id"), g.optString("name"))
        }.onFailure { Log.w(TAG, "finish joining: ${it.message}") }
      }
    }.onFailure { Log.w(TAG, "finish joining: ${it.message}") }
  }

  private suspend fun followGroupApp(context: Context, groupId: String) {
    val info = JSONObject(GroupsEngine.call(context, "info", JSONArray().put(groupId), null))
    if (info.optString("creator") == info.optString("me")) return
    val appId = info.optString("appId").takeIf { HatchPaths.isValidId(it) } ?: return
    val share = manifest(appId)?.optJSONObject("share") ?: return
    val raw = GroupsEngine.call(context, "appInfo", JSONArray().put(groupId), null)
    if (raw == "null") return
    val link = JSONObject(raw).optString("link")
    val id = JSONObject(GroupsEngine.call(context, "linkPeek", JSONArray().put(link), null)).getString("id")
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
    if (g == null || isOwn(context, appId)) {
      unfollow() // deleted here, or the person's own now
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
    // The person may have made it theirs while this was fetched. Under the lock Unlock writes with.
    val swapped = synchronized(ReceivedApps) { !isOwn(context, appId) && run { replaceCode(context, appId, pkg.dir); true } }
    pkg.dir.deleteRecursively()
    if (!swapped) return
    patchShare(appId) { it.put("version", incoming).put("code", codeVersion(appId) ?: "").remove("skip") }
    GroupsEngine.call(context, "shareFollowSet", JSONArray().put(appId).put(incoming), null)
    Log.i(TAG, "$appId updated to $incoming")
    Journal.note("share", appId, "done", more = mapOf("what" to "update", "to" to incoming.take(8)))
    // The sender as recorded when it was added (a link's name is only trusted when known then).
    GroupUpdateNotice.show(context, appId, manifest(appId)?.optString("name")?.ifEmpty { null } ?: appId, (ReceivedApps.info(context, appId)?.from ?: manifest(appId)?.optString("from"))?.ifEmpty { null })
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
    ReceivedApps.copyCode(dir, prev)
    ReceivedApps.copyCode(from, dir)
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
      scope.launch { sweepTried(app) }
      val dir = File(app.filesDir, "hatch/groups")
      val any = listOf("shares.json", "follows.json").any { f ->
        runCatching { JSONObject(File(dir, f).readText()).length() > 0 }.getOrDefault(false)
      }
      if (any) scope.launch { runCatching { GroupsEngine.call(app, "shareList", JSONArray(), null) } }
    }
  }
}
