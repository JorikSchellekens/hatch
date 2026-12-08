package dev.hatch.runtime

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/**
 * JS side of groups and workers (SPEC 6.10), one module per React instance.
 *
 * Groups: every call is made as an app. For an app from someone else the app id
 * comes from its React instance, so it reaches only its own groups (the
 * engine checks, packages/bare/src/main.js). Groups need no grant: like
 * useShared, the data stays inside Hatch and goes only to the group's members.
 *
 * Workers: a worker has raw sockets, so an app from someone else needs the
 * `net` grant first (asked once, like hatch.net).
 */
class HatchBareModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)
  private val locked: Boolean get() = Instances.isLocked(instanceId)

  /** Group ids this instance has seen: events for other groups are not sent here. */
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

    Events("onGroupEvent", "onWorkerMessage", "onWorkerBytes", "onWorkerExit")

    OnCreate {
      offEvents = GroupsEngine.onEvent { ev ->
        val g = ev.optString("group", "")
        val mine = synchronized(known) { g.isNotEmpty() && known.contains(g) }
        if (mine) runCatching { sendEvent("onGroupEvent", mapOf("json" to ev.toString())) }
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

    /** One groups call as `appId` (ignored for apps from other people: their own id is used). */
    AsyncFunction("groupCall") Coroutine { method: String, argsJson: String, appId: String ->
      val who = caller(appId)
      val args = JSONArray(argsJson)
      if (args.length() > 0 && args.opt(0) is String) synchronized(known) { known.add(args.getString(0)) }
      val out = try {
        GroupsEngine.call(context, method, args, who)
      } catch (e: GroupsEngine.GroupsException) {
        throw CodedException("ERR_GROUP_${e.code}", e.message, null)
      } catch (e: IllegalStateException) {
        throw CodedException("ERR_GROUP_UNAVAILABLE", e.message, null)
      }
      remember(out)
      if (method == "create") GroupsCatchUp.schedule(context)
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
      if (locked && !Grants.checkGrant(instanceId, Grants.NET)) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed to use the network", null)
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
