package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * What a link brought ([ShareLinkActivity] reads it), from the question to the open app: "Jorik invited
 * you to Trip to Lisbon", "Someone shared Tip Splitter". Home shows it (app/src/sheet/invite); the work is
 * done here, so it goes on whatever is on screen.
 *
 * One at a time. Until it is answered it is written down, and a restart shows it again. Once somebody
 * said Join, a restart brings no question: the engine keeps asking the group and
 * [SharedApps.finishJoins] does the rest.
 */
object Invites {
  private const val TAG = "HatchInvites"
  private const val HOME_ACTIVITY = "dev.hatch.launcher.HomeActivity"
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  /** [about]: what the link says. [step]: ask, finding, waiting, getting, fetching, nobody, away, failed, in. */
  private class Now(val link: String, val about: JSONObject, var step: String = "ask") {
    var percent = 0
    var size = 0L
    var appId: String? = null
    var groupId: String? = null
  }

  private var now: Now? = null
  private var read = false
  private var work: Job? = null
  private val listeners = java.util.concurrent.CopyOnWriteArraySet<() -> Unit>()

  fun onChanged(l: () -> Unit): () -> Unit {
    listeners.add(l)
    return { listeners.remove(l) }
  }

  private fun prefs(c: Context) = c.getSharedPreferences("hatch-invite", Context.MODE_PRIVATE)

  private fun step(n: Now, step: String) {
    if (now !== n) return
    n.step = step
    listeners.forEach { it() }
  }

  /** A link with a question. Takes the place of an older one: what was being joined goes on by itself. */
  fun offer(activity: Activity, link: String, peek: JSONObject) {
    val app = activity.applicationContext
    later(app)
    val about = JSONObject().put("at", System.currentTimeMillis())
    for (k in listOf("kind", "name", "from", "known", "group", "role", "icon", "color")) about.put(k, peek.opt(k) ?: JSONObject.NULL)
    read = true
    now = Now(link, about)
    prefs(app).edit().putString("link", link).putString("about", about.toString()).remove("joining").apply()
    listeners.forEach { it() }
    activity.startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).setClassName(activity, HOME_ACTIVITY).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  /** What home shows, or null. */
  fun current(context: Context): String? {
    restore(context.applicationContext)
    val n = now ?: return null
    return JSONObject(n.about.toString())
      .put("step", n.step).put("percent", n.percent).put("size", n.size)
      .put("me", GroupNames.saved(context) ?: JSONObject.NULL)
      .put("guess", GroupNames.guess(context))
      .toString()
  }

  private fun restore(app: Context) {
    if (read) return
    read = true
    val p = prefs(app)
    val link = p.getString("link", null) ?: return
    val about = runCatching { JSONObject(p.getString("about", null) ?: "") }.getOrNull() ?: return clear(app)
    if (!p.getBoolean("joining", false)) {
      now = Now(link, about)
      return
    }
    // Android ended Hatch while it was joining. The engine is told once more, in case it did not get to write the link down.
    scope.launch {
      runCatching {
        val here = JSONObject(GroupsEngine.call(app, "linkPeek", JSONArray().put(link), null)).optJSONObject("here")
        if (here == null) GroupsEngine.call(app, "join", JSONArray().put(link).put(JSONObject().put("timeout", 10_000)), null)
      }.onFailure { Log.i(TAG, "joining goes on in the background: ${it.message}") }
      if (p.getString("link", null) == link) p.edit().clear().apply()
      GroupsCatchUp.schedule(app)
      GroupsCatchUp.soon(app)
    }
  }

  private fun clear(app: Context) {
    now = null
    prefs(app).edit().clear().apply()
    listeners.forEach { it() }
  }

  /** Not now, and Later: the question goes. A group that was asked goes on being asked, without a screen. */
  fun later(context: Context) {
    val app = context.applicationContext
    restore(app)
    val n = now ?: return
    work?.cancel()
    work = null
    if (SharedApps.joiningHere.remove(n.link)) GroupsCatchUp.soon(app)
    clear(app)
  }

  // ---- a place in a group ----

  /** [name]: what the group sees. Nothing happens without one. */
  fun join(context: Context, name: String) {
    val app = context.applicationContext
    val n = now ?: return
    if (name.isNotBlank()) GroupNames.save(app, name)
    if (GroupNames.saved(app) == null || work?.isActive == true) return
    prefs(app).edit().putBoolean("joining", true).apply()
    SharedApps.joiningHere.add(n.link)
    step(n, "finding")
    work = scope.launch {
      val slow = launch {
        delay(6000)
        step(n, "waiting")
      }
      try {
        GroupsEngine.call(app, "setMe", JSONArray().put(JSONObject().put("name", GroupNames.saved(app) ?: "")), null)
        val info = JSONObject(GroupsEngine.call(app, "join", JSONArray().put(n.link).put(JSONObject().put("timeout", 150_000)), null))
        slow.cancel()
        val groupId = info.getString("id")
        step(n, "getting")
        n.appId = SharedApps.appOfGroup(app, groupId)
        n.groupId = groupId
        n.about.put("group", info.optString("name").ifEmpty { n.about.optString("group") })
        SharedApps.joiningHere.remove(n.link)
        prefs(app).edit().clear().apply()
        // Somewhere else by now: a notice says it, and the app is on home.
        if (Foreground.current()?.javaClass?.name != HOME_ACTIVITY) {
          GroupJoinNotice.show(app, n.appId!!, groupId, info.optString("name"))
          clear(app)
        } else step(n, "in")
      } catch (e: Exception) {
        if (e is CancellationException && e !is TimeoutCancellationException) throw e
        Log.w(TAG, "join failed: ${e.message}")
        Journal.failed("share", null, e, mapOf("what" to "group"))
        slow.cancel()
        SharedApps.joiningHere.remove(n.link)
        // The engine keeps asking (it wrote the link down) and the background job finishes the rest (SharedApps.finishJoins).
        GroupsCatchUp.schedule(app)
        val code = (e as? GroupsEngine.GroupsException)?.code
        val nobody = code == "NOBODY_ONLINE" || code == "NOT_REACHABLE" || e is TimeoutCancellationException
        step(n, if (nobody) "nobody" else "failed")
      }
    }
  }

  /** In: the app opens on the group it was invited to (useOpenTarget: {group}). */
  fun enter(context: Context) {
    val n = now ?: return
    val id = n.appId ?: return
    Foreground.current()?.let { Dialogs.toast(it, Copy.joined(n.about.optString("group"))) }
    clear(context.applicationContext)
    HatchRuntimeModule.openMiniApp(Foreground.current() ?: context, id, null, null, open = JSONObject().put("group", n.groupId).toString())
  }

  // ---- an app ----

  fun fetch(context: Context) {
    val app = context.applicationContext
    val n = now ?: return
    if (work?.isActive == true) return
    n.percent = 0
    n.size = 0
    step(n, "fetching")
    work = scope.launch {
      try {
        val id = SharedApps.installFromLink(
          app, n.link, trial = true,
          onProgress = { pct, size ->
            scope.launch {
              n.percent = pct
              n.size = size
              step(n, "fetching")
            }
          },
          onHome = { pkg, sender ->
            clear(app)
            Foreground.current()?.let { Share.offerHome(it, pkg, sender, lookOnly = sender == null) {} } ?: pkg.dir.deleteRecursively()
          },
        ) ?: return@launch
        val here = Foreground.current()?.takeIf { it.javaClass.name == HOME_ACTIVITY }
        clear(app)
        // Left meanwhile: it is on home to be tried, and nothing opens over another app.
        here?.let { HatchRuntimeModule.openMiniApp(it, id, null, null) }
      } catch (e: Exception) {
        if (e is CancellationException && e !is TimeoutCancellationException) throw e
        Log.w(TAG, "fetch failed: ${e.message}")
        Journal.failed("share", null, e, mapOf("what" to "received"))
        val code = (e as? GroupsEngine.GroupsException)?.code
        val told = when {
          e is SharedApps.NotAnApp -> Copy.LINK_NOT_AN_APP
          code == "STOPPED" -> Copy.LINK_STOPPED
          code == "BAD_LINK" || code == "BAD_SECRET" -> Copy.LINK_BAD
          else -> null
        }
        if (told != null) {
          Foreground.current()?.let { Dialogs.toast(it, told) }
          clear(app)
          return@launch
        }
        step(n, if (code == "NOT_REACHABLE" || e is TimeoutCancellationException) "away" else "failed")
      }
    }
  }
}
