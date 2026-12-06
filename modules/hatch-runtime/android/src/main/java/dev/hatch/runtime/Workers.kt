package dev.hatch.runtime

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.File

/**
 * Apps' own workers (SPEC 6.10): <app>/dist/worker.js running in a Bare process
 * of its own, one per app, so a crash ends only that worker. Messages and bytes
 * go to every listener the app registered (its screen, usually one).
 */
object Workers {
  interface Listener {
    fun onMessage(appId: String, json: String)
    fun onBytes(appId: String, base64: String, meta: String)
    fun onExit(appId: String, code: Int, error: String?)
  }

  private class Entry(val listeners: MutableSet<Listener>) {
    var proc: BareHost.Proc? = null
    var lastError: String? = null
    val alive get() = proc?.exited == false
  }

  private val running = HashMap<String, Entry>()

  fun entry(appId: String): File = File(HatchPaths.appDir(appId), "dist/worker.js")

  @Synchronized
  fun isRunning(appId: String) = running[appId]?.alive == true

  /** Starts the app's worker (or attaches to the running one). */
  @Synchronized
  fun start(context: Context, appId: String, listener: Listener) {
    running[appId]?.let { e ->
      if (e.alive) {
        e.listeners.add(listener)
        return
      }
    }
    val file = entry(appId)
    require(file.isFile) { "This app has no worker" }
    val dir = File(context.filesDir, "hatch/workers/$appId").apply { mkdirs() }
    val entry = Entry(HashSet<Listener>().apply { add(listener) })
    val proc = BareHost.start(context.applicationContext, "worker-$appId", listOf("worker", "--app", appId, "--entry", file.absolutePath, "--dir", dir.absolutePath, "--libs", BareHost.libsDir(context).absolutePath), object : BareHost.Listener {
      override fun onJson(obj: JSONObject) {
        val copy = synchronized(this@Workers) { entry.listeners.toList() }
        if (obj.has("msg")) {
          val msg = obj.get("msg")
          val text = if (msg is String) JSONObject.quote(msg) else msg.toString()
          copy.forEach { runCatching { it.onMessage(appId, text) } }
        } else obj.optJSONObject("ev")?.let { ev ->
          if (ev.optString("type") == "fatal") entry.lastError = ev.optString("message")
        }
      }

      override fun onBin(meta: JSONObject, bytes: ByteArray) {
        val copy = synchronized(this@Workers) { entry.listeners.toList() }
        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val m = meta.optJSONObject("meta")?.toString() ?: "{}"
        copy.forEach { runCatching { it.onBytes(appId, b64, m) } }
      }

      override fun onStderr(line: String) = AppLog.append(appId, "[worker] $line")

      override fun onExit(code: Int) {
        val copy = synchronized(this@Workers) {
          if (running[appId] === entry) running.remove(appId)
          entry.listeners.toList()
        }
        if (code != 0) AppLog.append(appId, "[worker] stopped with code $code")
        copy.forEach { runCatching { it.onExit(appId, code, entry.lastError) } }
      }
    })
    entry.proc = proc
    running[appId] = entry
  }

  @Synchronized
  fun send(appId: String, json: String) {
    val p = running[appId]?.proc ?: throw IllegalStateException("The worker is not running")
    p.sendJson(JSONObject().put("msg", JSONObject("{\"v\":$json}").get("v")))
  }

  @Synchronized
  fun sendBytes(appId: String, base64: String, meta: String) {
    val p = running[appId]?.proc ?: throw IllegalStateException("The worker is not running")
    p.sendBin(JSONObject().put("meta", JSONObject(meta)), Base64.decode(base64, Base64.DEFAULT))
  }

  /** Removes a listener; the worker stops when nobody listens any more (stop = true) or on stop(). */
  @Synchronized
  fun detach(appId: String, listener: Listener, stop: Boolean) {
    val e = running[appId] ?: return
    e.listeners.remove(listener)
    if (stop && e.listeners.isEmpty()) stop(appId)
  }

  @Synchronized
  fun stop(appId: String) {
    val e = running.remove(appId) ?: return
    val p = e.proc ?: return
    runCatching { p.sendJson(JSONObject().put("stop", true)) }
    p.stop()
  }

  @Synchronized
  fun stopAllFor(listener: Listener) {
    for ((id, e) in running.toMap()) {
      e.listeners.remove(listener)
      if (e.listeners.isEmpty()) stop(id)
    }
  }
}
