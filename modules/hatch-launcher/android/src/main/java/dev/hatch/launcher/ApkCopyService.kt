package dev.hatch.launcher

import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.util.Log
import java.io.IOException

/**
 * The APK toolchain (decode, build, sign, install) in its own process,
 * ":apkcopy" (AndroidManifest.xml), on its own thread. Decoding a large app can
 * use hundreds of MB and minutes: here it never blocks the launcher's calls
 * (listApps, icons) and running out of memory ends only this process, never
 * home. Not exported: only Hatch can bind. [ApkCopyClient] is the launcher side.
 */
class ApkCopyService : Service() {
  private lateinit var thread: HandlerThread
  private lateinit var messenger: Messenger

  override fun onCreate() {
    super.onCreate()
    largeHeap()
    thread = HandlerThread("apk-copy").apply { start() }
    messenger = Messenger(Handler(thread.looper) { msg -> handle(msg); true })
  }

  override fun onBind(intent: Intent?): IBinder = messenger.binder

  override fun onDestroy() {
    thread.quitSafely()
    super.onDestroy()
  }

  private fun handle(msg: Message) {
    val args = msg.data ?: Bundle()
    val out = Bundle()
    try {
      when (val op = args.getString("op")) {
        "begin" -> out.putString("result", ApkCopies.begin(this, need(args, "original"), args.getDouble("serial").takeIf { args.containsKey("serial") }, args.getString("request").orEmpty()))
        "build" -> {
          val r = ApkCopies.build(this, need(args, "id"), args.getString("accept"))
          @Suppress("UNCHECKED_CAST")
          (r["changes"] as? List<String>)?.let { out.putStringArrayList("changes", ArrayList(it)) }
          (r["fingerprint"] as? String)?.let { out.putString("fingerprint", it) }
          out.putBoolean("ready", r["ready"] == true)
        }
        "discard" -> ApkCopies.discard(this, need(args, "id"))
        "install" -> ApkCopies.install(this, need(args, "original"), args.getString("label").orEmpty(), args.getString("request"), args.getString("commit"))
        "undo" -> out.putBoolean("result", ApkCopies.undo(this, need(args, "original")))
        "installed" -> ApkCopies.installed(this, need(args, "original"))
        "revert" -> out.putString("result", ApkCopies.revert(this, need(args, "original")))
        "redo" -> out.putStringArrayList("requests", ArrayList(ApkCopies.redo(this, need(args, "original"))))
        "forget" -> ApkCopies.forget(this, need(args, "copy"))
        "prune" -> ApkCopies.prune(this)
        else -> throw IllegalArgumentException("Unknown app copy step $op")
      }
      out.putBoolean("ok", true)
    } catch (e: Throwable) {
      Log.w(TAG, "${args.getString("op")} failed", e)
      out.putString("error", message(e))
    }
    try {
      msg.replyTo?.send(Message.obtain(null, msg.what).apply { data = out })
    } catch (e: Exception) {
      Log.w(TAG, "the launcher went away", e)
    }
  }

  /**
   * android:largeHeap is app-wide, so it is not set (the launcher stays on the normal
   * heap). This process alone asks for the large heap the way Android does for
   * largeHeap apps (VMRuntime.clearGrowthLimit). AntennaPod's decode needed more than
   * the standard 256 MiB on a Pixel 7. If Android refuses, the copier keeps the normal
   * heap and a too-big app fails with a plain out-of-memory message.
   */
  private fun largeHeap() {
    val before = Runtime.getRuntime().maxMemory()
    try {
      val vm = Class.forName("dalvik.system.VMRuntime")
      val runtime = vm.getDeclaredMethod("getRuntime").invoke(null)
      vm.getDeclaredMethod("clearGrowthLimit").invoke(runtime)
    } catch (e: Throwable) {
      Log.w(TAG, "large heap unavailable", e)
    }
    Log.i(TAG, "copier heap limit ${before shr 20} MiB -> ${Runtime.getRuntime().maxMemory() shr 20} MiB")
  }

  private fun need(args: Bundle, key: String) = requireNotNull(args.getString(key)) { "Missing $key" }

  private fun message(e: Throwable): String = when (e) {
    is OutOfMemoryError -> "This app needs more memory than this phone can give Hatch for copying."
    is IllegalArgumentException, is IllegalStateException, is IOException -> e.message ?: "Couldn't make the copy. Try again."
    is android.content.pm.PackageManager.NameNotFoundException -> "This app isn't installed."
    is SecurityException -> "Android didn't allow that. Check that Hatch may install apps."
    else -> "Couldn't make the copy. Try again."
  }

  companion object {
    private const val TAG = "HatchAppCopies"
  }
}

/**
 * The launcher side of [ApkCopyService]: one bound connection while steps are
 * pending, unbound a little after the last one so Android can end the process
 * and give its memory back. Callbacks run on the main thread.
 */
internal object ApkCopyClient {
  private const val TAG = "HatchAppCopies"
  private const val IDLE_MS = 30_000L
  private val main = Handler(Looper.getMainLooper())
  private val pending = HashMap<Int, (Bundle) -> Unit>()
  private val queued = ArrayList<Message>()
  private var nextId = 1
  private var service: Messenger? = null
  private var bound = false
  private var app: Context? = null

  private val replies = Messenger(Handler(Looper.getMainLooper()) { msg ->
    val reply = synchronized(this) { pending.remove(msg.what) }
    ApkCopies.invalidate()
    reply?.invoke(msg.data ?: Bundle())
    scheduleIdle()
    true
  })

  private val connection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
      val messenger = Messenger(binder)
      val flush = synchronized(this@ApkCopyClient) {
        service = messenger
        queued.toList().also { queued.clear() }
      }
      for (m in flush) send(messenger, m)
    }

    override fun onServiceDisconnected(name: ComponentName?) = lost()
    override fun onBindingDied(name: ComponentName?) {
      lost()
      synchronized(this@ApkCopyClient) {
        if (bound) runCatching { app?.unbindService(this) }
        bound = false
      }
    }
  }

  /** Runs one step in the :apkcopy process; [done] gets its reply bundle (ok, error, result...). */
  fun call(context: Context, op: String, args: Bundle = Bundle(), done: (Bundle) -> Unit) {
    main.removeCallbacks(idle)
    val msg = Message.obtain()
    synchronized(this) {
      app = context.applicationContext
      val id = nextId++
      msg.what = id
      msg.data = Bundle(args).apply { putString("op", op) }
      msg.replyTo = replies
      pending[id] = done
      val ready = service
      if (ready != null) {
        send(ready, msg)
        return
      }
      queued += msg
      if (!bound) {
        bound = context.applicationContext.bindService(
          Intent(context.applicationContext, ApkCopyService::class.java), connection, Context.BIND_AUTO_CREATE,
        )
        if (!bound) {
          queued.remove(msg)
          pending.remove(id)
          done(Bundle().apply { putString("error", "Hatch couldn't start its app copier.") })
        }
      }
    }
  }

  private fun send(to: Messenger, msg: Message) {
    try {
      to.send(msg)
    } catch (e: Exception) {
      Log.w(TAG, "couldn't reach the app copier", e)
      lost()
    }
  }

  /** The process ended (most often: out of memory). Every waiting step fails, plainly. */
  private fun lost() {
    val failed = synchronized(this) {
      service = null
      pending.values.toList().also { pending.clear() }
    }
    val error = Bundle().apply {
      putString("error", "Hatch's app copier stopped, probably out of memory. Close some apps and try again.")
    }
    main.post { failed.forEach { it(error) } }
  }

  private val idle = Runnable {
    synchronized(this) {
      if (pending.isNotEmpty() || !bound) return@Runnable
      runCatching { app?.unbindService(connection) }
      bound = false
      service = null
    }
  }

  private fun scheduleIdle() {
    main.removeCallbacks(idle)
    main.postDelayed(idle, IDLE_MS)
  }
}
