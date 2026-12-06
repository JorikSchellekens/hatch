package dev.hatch.engine

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Binder
import android.os.DeadObjectException
import android.os.IBinder
import android.os.Looper
import android.os.Parcel
import android.os.Process
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Wire format between the app process (EngineClient) and the engine process (EngineBinder). */
internal object EngineIpc {
  const val DESCRIPTOR = "dev.hatch.engine.IEngine"
  const val LISTENER_DESCRIPTOR = "dev.hatch.engine.IEngineListener"
  const val CALL = IBinder.FIRST_CALL_TRANSACTION
  const val LISTEN = IBinder.FIRST_CALL_TRANSACTION + 1
  const val STATUS = IBinder.FIRST_CALL_TRANSACTION

  fun encode(m: Map<String, Any?>): String = obj(m).toString()

  private fun obj(m: Map<*, *>): JSONObject {
    val o = JSONObject()
    for ((k, v) in m) o.put(k.toString(), value(v))
    return o
  }

  private fun value(v: Any?): Any = when (v) {
    null -> JSONObject.NULL
    is Map<*, *> -> obj(v)
    is List<*> -> JSONArray().apply { v.forEach { put(value(it)) } }
    else -> v
  }

  fun decode(s: String): Map<String, Any?> = map(JSONObject(s))

  private fun map(o: JSONObject): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    for (k in o.keys()) out[k] = unvalue(o.get(k))
    return out
  }

  private fun unvalue(v: Any?): Any? = when (v) {
    null, JSONObject.NULL -> null
    is JSONObject -> map(v)
    is JSONArray -> (0 until v.length()).map { unvalue(v.get(it)) }
    is Number -> v.toDouble()
    else -> v
  }
}

/**
 * The app process's handle on the engine, which runs in the ":engine" process
 * (EngineService). Binds once and stays bound while the app process lives; the
 * calls are synchronous (JS calls them from its own thread, never the main one).
 * If the engine process dies, Android starts it again for the binding, and the
 * status listener is registered again.
 */
object EngineClient {
  private const val TAG = "HatchEngine"
  private const val WAIT_MS = 10_000L

  private lateinit var app: Context
  @Volatile private var remote: IBinder? = null
  @Volatile private var connected = CountDownLatch(1)
  private var bound = false
  @Volatile private var last: Map<String, Any?>? = null
  private val listeners = mutableListOf<(Map<String, Any?>) -> Unit>()

  /** Status pushes from the engine process. */
  private val callback = object : Binder() {
    override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
      if (code != EngineIpc.STATUS) return super.onTransact(code, data, reply, flags)
      if (getCallingUid() != Process.myUid()) return false
      data.enforceInterface(EngineIpc.LISTENER_DESCRIPTOR)
      val s = try { EngineIpc.decode(data.readString() ?: "{}") } catch (_: Exception) { return true }
      last = s
      val copy = synchronized(listeners) { listeners.toList() }
      for (l in copy) try { l(s) } catch (e: Exception) { Log.w(TAG, "listener", e) }
      return true
    }
  }

  private val conn = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
      remote = service
      if (service != null) listen(service)
      connected.countDown()
    }

    override fun onServiceDisconnected(name: ComponentName?) {
      // The engine process died. Android starts it again because we stay bound.
      Log.w(TAG, "engine process gone; waiting for it to come back")
      remote = null
      connected = CountDownLatch(1)
    }

    override fun onBindingDied(name: ComponentName?) {
      synchronized(this@EngineClient) {
        try { app.unbindService(this) } catch (_: Exception) {}
        bound = false
        remote = null
        connected = CountDownLatch(1)
      }
      bind(app)
    }
  }

  private fun listen(b: IBinder) {
    val data = Parcel.obtain()
    try {
      data.writeInterfaceToken(EngineIpc.DESCRIPTOR)
      data.writeStrongBinder(callback)
      b.transact(EngineIpc.LISTEN, data, null, IBinder.FLAG_ONEWAY)
    } catch (e: Exception) {
      Log.w(TAG, "could not listen to the engine", e)
    } finally {
      data.recycle()
    }
  }

  @Synchronized
  fun bind(context: Context) {
    if (bound) return
    app = context.applicationContext
    bound = try {
      app.bindService(Intent(app, EngineService::class.java), conn, Context.BIND_AUTO_CREATE)
    } catch (e: Exception) {
      Log.w(TAG, "could not bind the engine service", e)
      false
    }
  }

  fun addListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.add(l) }
  fun removeListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.remove(l) }

  /** Last status pushed by the engine, or null before the first one. */
  val lastStatus: Map<String, Any?>? get() = last

  /** Calls EngineV2.[method] in the engine process. Throws when the engine cannot be reached. */
  fun call(context: Context, method: String, arg: String? = null): String {
    bind(context)
    val onMain = Looper.myLooper() == Looper.getMainLooper()
    var lastError: Exception? = null
    repeat(2) {
      val b = remote ?: run {
        // onServiceConnected comes on the main thread: never wait there.
        if (!onMain) connected.await(WAIT_MS, TimeUnit.MILLISECONDS)
        remote
      } ?: throw IllegalStateException("the engine process did not answer in ${WAIT_MS / 1000} s")
      val data = Parcel.obtain()
      val reply = Parcel.obtain()
      try {
        data.writeInterfaceToken(EngineIpc.DESCRIPTOR)
        data.writeString(method)
        data.writeString(arg)
        b.transact(EngineIpc.CALL, data, reply, 0)
        val ok = reply.readInt() == 1
        val result = reply.readString() ?: ""
        if (!ok) throw IllegalStateException(result)
        return result
      } catch (e: DeadObjectException) {
        // Died between calls; onServiceDisconnected follows. Try once more.
        lastError = e
        if (remote === b) {
          remote = null
          connected = CountDownLatch(1)
        }
      } finally {
        data.recycle()
        reply.recycle()
      }
    }
    throw IllegalStateException("the engine process is not reachable", lastError)
  }

  fun status(context: Context): Map<String, Any?> = EngineIpc.decode(call(context, "status")).also { last = it }
}
