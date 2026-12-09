package dev.hatch.runtime

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicLong

/**
 * The data engine (SPEC 6.6): one long-lived Bare process running
 * packages/bare/src/main.js `groups`, the phone's one Corestore in
 * files/hatch/groups (Hatch's private storage, never /sdcard, not in Auto
 * Backup). It holds every app's personal records, every group and the
 * owner's devices; nothing else opens that store.
 *
 * When it runs: while any Hatch screen is in front, and for 2 minutes after
 * (so a message sent just before leaving still goes out); then the swarm is
 * suspended. GroupsCatchUp (WorkManager, about every 30 minutes) resumes it for
 * a minute so a phone in a pocket still picks up what friends wrote. If the
 * process dies it restarts after 1, 2, 4 ... 60 s while something needs it.
 */
object GroupsEngine {
  private const val TAG = "HatchGroups"
  private const val IMPORT_TAG = "HatchImport"
  private const val LINGER_MS = 2 * 60 * 1000L
  const val LINK_BASE = "https://hatch.mempoolsurfer.com"
  /** Calls that wait on other phones: up to 3 minutes. */
  private val LONG_CALLS = setOf("join", "joinDevice", "fileGet", "shareFetch", "shareFollowGet")

  private val main = Handler(Looper.getMainLooper())
  private var proc: BareHost.Proc? = null
  private var ctx: Context? = null
  private val nextId = AtomicLong(1)
  private val waiting = HashMap<Long, CompletableDeferred<JSONObject>>()
  private var ready = CompletableDeferred<Unit>()
  private var backoffMs = 1000L
  private var suspended = false
  private val listeners = ArrayList<(JSONObject) -> Unit>()
  private var lifecycleHooked = false

  fun available(context: Context) = BareHost.available(context)

  /** Events from the engine: change, members, status, app, joined, moved, devicePaired, error, shareProgress, shareUpdate. */
  fun onEvent(fn: (JSONObject) -> Unit): () -> Unit {
    synchronized(listeners) { listeners.add(fn) }
    return { synchronized(listeners) { listeners.remove(fn) } }
  }

  @Synchronized
  private fun ensure(context: Context): BareHost.Proc {
    proc?.let { if (!it.exited) return it }
    val app = context.applicationContext
    ctx = app
    hookLifecycle()
    if (!BareHost.available(app)) throw IllegalStateException("Groups are not in this version of Hatch")
    val dir = File(app.filesDir, "hatch/groups").apply { mkdirs() }
    ready = CompletableDeferred()
    val p = BareHost.start(app, "groups", listOf("groups", "--dir", dir.absolutePath, "--legacy", File(app.filesDir, "hatch").absolutePath, "--link-base", LINK_BASE), object : BareHost.Listener {
      override fun onJson(obj: JSONObject) {
        val id = obj.optLong("id", 0)
        if (id != 0L) {
          val w = synchronized(waiting) { waiting.remove(id) }
          w?.complete(obj)
          return
        }
        val ev = obj.optJSONObject("ev") ?: return
        if (ev.optString("type") == "ready") {
          backoffMs = 1000L
          ready.complete(Unit)
        }
        // The one-time import's outcome (packages/bare/src/legacy.js importLines):
        // app ids, collection names and counts only. `adb logcat -d -s HatchImport`.
        if (ev.optString("type") == "import") {
          val lines = ev.optJSONArray("lines") ?: JSONArray()
          for (i in 0 until lines.length()) {
            val line = lines.optString(i)
            Log.i(IMPORT_TAG, line)
            AppLog.append("groups", line)
          }
        }
        val copy = synchronized(listeners) { listeners.toList() }
        copy.forEach { runCatching { it(ev) } }
      }

      override fun onStderr(line: String) {
        Log.i(TAG, line)
        AppLog.append("groups", line)
      }

      override fun onExit(code: Int) {
        val pending = synchronized(waiting) { waiting.values.toList().also { waiting.clear() } }
        pending.forEach { it.completeExceptionally(IllegalStateException("The groups engine stopped")) }
        synchronized(this@GroupsEngine) { proc = null }
        if (code != 0 && Foreground.inForeground) {
          val wait = backoffMs
          backoffMs = (backoffMs * 2).coerceAtMost(60_000L)
          main.postDelayed({ runCatching { ensure(app) } }, wait)
        }
      }
    })
    proc = p
    suspended = false
    SharedApps.hook(app)
    return p
  }

  /**
   * One call. `asApp` is null for Hatch itself, else the calling app's id: the
   * engine then lets it reach only its own records and groups
   * (packages/bare/src/route.js). `ns` is another app's personal records, for
   * an app the owner allowed (HatchDataModule). Resolves the JSON result as a string.
   */
  suspend fun call(context: Context, method: String, args: JSONArray, asApp: String?, ns: String? = null): String {
    val p = ensure(context)
    withTimeout(30_000) { ready.await() }
    if (suspended && method != "suspend") resume(context)
    val id = nextId.getAndIncrement()
    val d = CompletableDeferred<JSONObject>()
    synchronized(waiting) { waiting[id] = d }
    val msg = JSONObject().put("id", id).put("m", method).put("a", args)
    if (asApp != null) msg.put("as", asApp)
    if (ns != null) msg.put("ns", ns)
    p.sendJson(msg)
    val reply = withTimeout(if (method in LONG_CALLS) 180_000 else 60_000) { d.await() }
    reply.optJSONObject("e")?.let { e ->
      throw GroupsException(e.optString("code", "ERROR"), e.optString("message", "That did not work"))
    }
    val r = reply.opt("r")
    return if (r == null || r == JSONObject.NULL) "null" else if (r is String) JSONObject.quote(r) else r.toString()
  }

  class GroupsException(val code: String, message: String) : Exception(message)

  private suspend fun resume(context: Context) {
    suspended = false
    runCatching { call(context, "resume", JSONArray(), null) }
  }

  private val suspendLater = Runnable {
    val c = ctx ?: return@Runnable
    if (Foreground.inForeground || proc == null) return@Runnable
    suspended = true
    runCatching { proc?.sendJson(JSONObject().put("id", nextId.getAndIncrement()).put("m", "suspend").put("a", JSONArray())) }
    Log.i(TAG, "suspended (Hatch in the background) ${c.packageName}")
  }

  private fun hookLifecycle() {
    if (lifecycleHooked) return
    lifecycleHooked = true
    Foreground.onChange { front ->
      main.removeCallbacks(suspendLater)
      if (front) {
        if (suspended) proc?.let { p ->
          suspended = false
          runCatching { p.sendJson(JSONObject().put("id", nextId.getAndIncrement()).put("m", "resume").put("a", JSONArray())) }
        }
      } else main.postDelayed(suspendLater, LINGER_MS)
    }
  }

  /** Catch-up job: start or resume for about a minute, then suspend again. */
  suspend fun catchUp(context: Context, ms: Long) {
    if (!available(context)) return
    val list = call(context, "list", JSONArray(), null)
    if (JSONArray(list).length() == 0 && !SharedApps.busy(context)) return
    kotlinx.coroutines.delay(ms)
    if (!Foreground.inForeground) {
      suspended = true
      runCatching { call(context, "suspend", JSONArray(), null) }
    }
  }
}
