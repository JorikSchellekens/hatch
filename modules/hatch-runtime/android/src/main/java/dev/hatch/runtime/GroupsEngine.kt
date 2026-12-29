package dev.hatch.runtime

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.util.Base64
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
 * When it is on the network: while any Hatch screen is in front, and for 2 minutes
 * after (so a message sent just before leaving still goes out). Otherwise only for a
 * call that needs other phones, which the engine decides and ends itself
 * (packages/bare/src/net.js), and shortly about every 30 minutes (GroupsCatchUp), so a
 * phone in a pocket still picks up what friends wrote. When the phone moves to
 * another network, the engine connects again on that one at once. If the
 * process dies it restarts after 1, 2, 4 ... 60 s while something needs it.
 */
object GroupsEngine {
  private const val TAG = "HatchGroups"
  private const val MAX_FILE = 64 * 1024 * 1024
  private const val B64_PART = 256 * 1024 // a multiple of 4: each piece decodes by itself
  private const val IMPORT_TAG = "HatchImport"
  private const val LINGER_MS = 2 * 60 * 1000L
  const val LINK_BASE = "https://hatch.mempoolsurfer.com"
  /** The mailbox (packages/mailbox) this Hatch uses unless the person chose otherwise: its public key, or empty for none. */
  private const val SERVER = ""
  /** Calls that wait on other phones: up to 3 minutes. */
  private val LONG_CALLS = setOf("join", "joinDevice", "fileGet", "shareFetch", "shareFollowGet", "catchUp")
  /** Writes every record and new file out for a backup (Backup.kt): as long as the phone needs. */
  private const val EXPORT_MS = 30 * 60_000L

  private val main = Handler(Looper.getMainLooper())
  private var proc: BareHost.Proc? = null
  private val nextId = AtomicLong(1)
  private val waiting = HashMap<Long, CompletableDeferred<JSONObject>>()
  private var ready = CompletableDeferred<Unit>()
  private var backoffMs = 1000L
  private val listeners = ArrayList<(JSONObject) -> Unit>()
  private var lifecycleHooked = false

  fun available(context: Context) = BareHost.available(context)

  /** Events from the engine: change, members, status, app, joined, joinDone, unsent, moved, devicePaired, error, shareProgress, shareUpdate. */
  fun onEvent(fn: (JSONObject) -> Unit): () -> Unit {
    synchronized(listeners) { listeners.add(fn) }
    return { synchronized(listeners) { listeners.remove(fn) } }
  }

  @Synchronized
  private fun ensure(context: Context): BareHost.Proc {
    proc?.let { if (!it.exited) return it }
    val app = context.applicationContext
    hookLifecycle(app)
    if (!BareHost.available(app)) throw IllegalStateException("Groups are not in this version of Hatch")
    val dir = File(app.filesDir, "hatch/groups").apply { mkdirs() }
    ready = CompletableDeferred()
    val front = Foreground.inForeground
    val p = BareHost.start(app, "groups", listOf("groups", "--dir", dir.absolutePath, "--legacy", File(app.filesDir, "hatch").absolutePath, "--link-base", LINK_BASE, "--asleep", if (front) "0" else "1") + (if (SERVER.isEmpty()) emptyList() else listOf("--server", SERVER)), object : BareHost.Listener {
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
        // Something is only on this phone, and the network is off: send it as soon as Android allows.
        if (ev.optString("type") == "unsent") GroupsCatchUp.soon(app)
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
    if (Foreground.inForeground != front) tellFront(!front) // changed while it started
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
    val id = nextId.getAndIncrement()
    val d = CompletableDeferred<JSONObject>()
    synchronized(waiting) { waiting[id] = d }
    val msg = JSONObject().put("id", id).put("m", method).put("a", args)
    if (asApp != null) msg.put("as", asApp)
    if (ns != null) msg.put("ns", ns)
    var file: File? = null
    val reply = try {
      if (method == "filePut") file = fileOf(context, msg)
      p.sendJson(msg)
      withTimeout(if (method == "exportData") EXPORT_MS else if (method in LONG_CALLS) 180_000L else 60_000L) { d.await() }
    } catch (e: BareHost.TooBigException) {
      throw GroupsException("TOO_BIG", "That is too big to save at once")
    } finally {
      synchronized(waiting) { waiting.remove(id) }
      file?.delete()
    }
    reply.optJSONObject("e")?.let { e ->
      throw GroupsException(e.optString("code", "ERROR"), e.optString("message", "That did not work"))
    }
    val r = reply.opt("r")
    return if (r == null || r == JSONObject.NULL) "null" else if (r is String) JSONObject.quote(r) else r.toString()
  }

  /**
   * A file's bytes go to the engine as a path, never through the pipe: 64 MB as text
   * would be held several times over. Only native code can set `file` (route.js).
   */
  private fun fileOf(context: Context, msg: JSONObject): File? {
    val o = msg.getJSONArray("a").optJSONObject(0) ?: return null
    val text = (o.opt("base64") as? String)?.takeIf { it.isNotEmpty() }?.let { t -> if (t.any { it <= ' ' }) t.filter { it > ' ' } else t } ?: return null
    if (text.length > MAX_FILE / 3 * 4 + 8) throw GroupsException("TOO_BIG", "Files are at most 64 MB")
    val dir = File(context.cacheDir, "bare-tmp").apply { mkdirs() }
    val out = File.createTempFile("file-", null, dir)
    try {
      out.outputStream().buffered().use { to ->
        var at = 0
        while (at < text.length) {
          val end = minOf(text.length, at + B64_PART)
          to.write(Base64.decode(text.substring(at, end), Base64.DEFAULT))
          at = end
        }
      }
    } catch (e: IllegalArgumentException) {
      out.delete()
      throw GroupsException("BAD_ARGS", "The file did not arrive as base64")
    } catch (e: Throwable) {
      out.delete()
      throw e
    }
    o.remove("base64")
    msg.put("file", out.absolutePath)
    return out
  }

  class GroupsException(val code: String, message: String) : Exception(message)

  /** Hatch is about to start again (Backup.kt). */
  @Synchronized
  fun stop() {
    proc?.stop()
  }

  private fun tellFront(front: Boolean) {
    val p = proc ?: return
    runCatching { p.sendJson(JSONObject().put("id", nextId.getAndIncrement()).put("m", if (front) "resume" else "suspend").put("a", JSONArray())) }
    Log.i(TAG, if (front) "Hatch is in front" else "Hatch is in the background: network only when needed")
  }

  private val leaveLater = Runnable { if (!Foreground.inForeground) tellFront(false) }

  private val moved = Runnable {
    runCatching { proc?.sendJson(JSONObject().put("id", nextId.getAndIncrement()).put("m", "network").put("a", JSONArray())) }
    Log.i(TAG, "another network")
  }

  private fun hookLifecycle(app: Context) {
    if (lifecycleHooked) return
    lifecycleHooked = true
    runCatching {
      app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
        private var last: Network? = null

        override fun onAvailable(network: Network) {
          val other = last != null && last != network
          last = network
          if (!other) return
          main.removeCallbacks(moved)
          main.postDelayed(moved, 300)
        }
      })
    }.onFailure { Log.w(TAG, "no network callback: ${it.message}") }
    Foreground.onChange { front ->
      main.removeCallbacks(leaveLater)
      if (front) tellFront(true) else main.postDelayed(leaveLater, LINGER_MS)
    }
  }

  /** Catch-up job: on the network until there is nothing left to fetch or send, at most `ms`, if there is anyone to hear from. */
  suspend fun catchUp(context: Context, ms: Long) {
    if (available(context)) call(context, "catchUp", JSONArray().put(ms), null)
  }
}
