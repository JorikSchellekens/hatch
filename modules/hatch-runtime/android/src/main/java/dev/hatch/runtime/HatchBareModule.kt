package dev.hatch.runtime

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/**
 * JS side of the data engine and workers (SPEC 6.6, 6.10), one module per
 * React instance.
 *
 * Data: every call is made as an app. For an app from someone else the app id
 * comes from its React instance, so it reaches only its own records and groups
 * (the engine checks, packages/bare/src/route.js). Its own records need no
 * grant: they stay inside Hatch and go only to the owner's devices or the
 * group's members. Another app's records (`ns`) need the owner's answer
 * (HatchDataModule).
 *
 * Workers: a worker is a program of its own that reaches files as Hatch does, so
 * only the person's own apps have one (an app from someone else after Unlock).
 */
class HatchBareModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)
  private val locked: Boolean get() = Instances.isLocked(instanceId)

  /** Group ids a received app's instance has seen: events for other groups are not sent there. */
  private val known = HashSet<String>()
  private var offEvents: (() -> Unit)? = null

  private val workerListener = object : Workers.Listener {
    override fun onMessage(appId: String, json: String) {
      runCatching { sendEvent("onWorkerMessage", mapOf("appId" to appId, "json" to json)) }
    }

    override fun onBytes(appId: String, base64: String, meta: String) {
      runCatching { sendEvent("onWorkerBytes", mapOf("appId" to appId, "base64" to base64, "meta" to meta)) }
    }

    override fun onExit(appId: String, code: Int, error: String?) {
      runCatching { sendEvent("onWorkerExit", mapOf("appId" to appId, "code" to code, "error" to error)) }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HatchBare")

    Events("onEngineEvent", "onWorkerMessage", "onWorkerBytes", "onWorkerExit")

    OnCreate {
      offEvents = GroupsEngine.onEvent { ev ->
        val g = ev.optString("group", "")
        val mine = synchronized(known) { g.isNotEmpty() && known.contains(g) }
        if (mayHear(ev, mine)) runCatching { sendEvent("onEngineEvent", mapOf("json" to ev.toString())) }
        if (ev.optString("type") == "moved") {
          val to = ev.optString("to", "")
          if (mine && to.isNotEmpty()) synchronized(known) { known.add(to) }
        }
      }
    }

    OnDestroy {
      offEvents?.invoke()
      Workers.stopAllFor(workerListener)
    }

    /** True when this Hatch has the Bare runtime (groups and workers). */
    Function("available") { GroupsEngine.available(context) }

    /**
     * One data engine call as `appId` (null: Hatch itself, local instances
     * only). For an app from someone else its own id is used. `ns`: another
     * app's personal records, once the owner allowed it (HatchDataModule).
     */
    AsyncFunction("engineCall") Coroutine { method: String, argsJson: String, appId: String?, ns: String? ->
      val who = if (appId == null && !locked) null else caller(appId ?: "")
      if (ns != null) {
        if (who == null || !HatchPaths.isValidId(ns)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $ns", null)
        if (!HatchDataModule.mayUse(context, instanceId, who, ns)) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed to use $ns's data", null)
      }
      val args = JSONArray(argsJson)
      remember(args)
      // The app travels with the group: friends get it from this phone (SPEC 6.10).
      // Served before the first invite of a group this phone made; later changes
      // are published after each change (MiniAppHost).
      if (method == "invite" && who != null) {
        if (!locked) runCatching { SharedApps.publish(context, who) }
        // The link shows the app's icon before anything is fetched.
        val opts = args.optJSONObject(1) ?: JSONObject().also { args.put(1, it) }
        SharedApps.look(who).let { l -> l.keys().forEach { opts.put(it, l.get(it)) } }
      }
      val out = try {
        GroupsEngine.call(context, method, args, who, ns)
      } catch (e: GroupsEngine.GroupsException) {
        throw CodedException("ERR_DATA_${e.code}", e.message, null)
      } catch (e: IllegalStateException) {
        throw CodedException("ERR_DATA_UNAVAILABLE", e.message, null)
      }
      remember(out)
      if (method == "create" || method == "join") GroupsCatchUp.schedule(context)
      out
    }

    /** Host only: serves this app's current code on its link and in the groups this phone made (on invite, after a change). */
    AsyncFunction("groupPublish") Coroutine { appId: String ->
      if (locked) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed", null)
      if (!HatchPaths.isValidId(appId)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $appId", null)
      SharedApps.publish(context, appId)
      Unit
    }

    /** Host only: puts back the code from before the last update from the sender. */
    AsyncFunction("groupUndoUpdate") Coroutine { appId: String ->
      if (locked && Instances.appIdOf(instanceId) != appId) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed", null)
      if (!HatchPaths.isValidId(appId)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $appId", null)
      SharedApps.undoUpdate(context, appId)
    }

    // ---- workers ----

    AsyncFunction("workerStart") Coroutine { appId: String ->
      val who = caller(appId)
      if (locked) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people have no workers until you unlock them", null)
      if (!GroupsEngine.available(context)) throw CodedException("ERR_WORKER_UNAVAILABLE", "Workers are not in this version of Hatch", null)
      try {
        Workers.start(context, who, workerListener)
      } catch (e: IllegalArgumentException) {
        throw CodedException("ERR_NO_WORKER", e.message, null)
      }
      true
    }

    Function("workerSend") { appId: String, json: String ->
      Workers.send(caller(appId), json)
    }

    Function("workerSendBytes") { appId: String, base64: String, meta: String ->
      Workers.sendBytes(caller(appId), base64, meta)
    }

    Function("workerStop") { appId: String ->
      Workers.stop(caller(appId))
    }
  }

  private fun caller(appId: String): String {
    val who = if (locked) Instances.appIdOf(instanceId) ?: throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed", null) else appId
    if (!HatchPaths.isValidId(who)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $who", null)
    return who
  }

  /**
   * Which engine events this instance hears. Hatch's own instances hear all
   * (the kit filters by scope). A received app hears its own groups and its
   * own personal records.
   */
  private fun mayHear(ev: JSONObject, mineGroup: Boolean): Boolean {
    if (!locked) return true
    if (mineGroup) return true
    if (ev.optString("scope") != "personal" || ev.optString("type") != "change") return false
    val own = Instances.appIdOf(instanceId) ?: return false
    val ns = ev.optString("ns", "")
    return ns.isEmpty() || ns == own
  }

  /** Group ids in a call's args ({scope} or a group id first). */
  private fun remember(args: JSONArray) {
    val first = args.opt(0)
    val g = when (first) {
      is String -> first
      is JSONObject -> first.optString("scope", "")
      else -> ""
    }
    if (g.length == 64) synchronized(known) { known.add(g) }
  }

  /** Adds group ids found in a result (a group, or a list of them). */
  private fun remember(json: String) {
    try {
      val t = json.trim()
      if (t.startsWith("[")) {
        val a = JSONArray(t)
        for (i in 0 until a.length()) a.optJSONObject(i)?.optString("id")?.takeIf { it.length == 64 }?.let { synchronized(known) { known.add(it) } }
      } else if (t.startsWith("{")) {
        JSONObject(t).optString("id").takeIf { it.length == 64 }?.let { synchronized(known) { known.add(it) } }
      }
    } catch (_: Exception) {
    }
  }
}
