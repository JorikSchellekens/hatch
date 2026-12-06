package dev.hatch.engine

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Parcel
import android.os.Process
import android.os.RemoteException
import android.util.Log

/**
 * Hosts the v2 engine in its own process, ":engine" (see the manifest), so that
 * closing a Hatch window in Recents does not kill hatchd, a running turn or a
 * sign-in. Before this, hatchd and claude were child processes of the app
 * process, and "remove task" killed them together with it.
 *
 * Three jobs:
 * - Bound: the app process (EngineClient) binds and calls EngineV2 through
 *   [EngineBinder]; status changes go back to it. While Hatch is on screen the
 *   binding keeps this process as important as Hatch.
 * - Started (not foreground): EngineV2.start keeps the service started. Android
 *   does not kill a process with a started service on "remove task", and
 *   stopWithTask="false" keeps the service itself running. Android stops it once
 *   Hatch has been in the background for about a minute; hatchd keeps running
 *   then, but the process is cached and may be frozen or reclaimed.
 * - Foreground while hatchd works (a turn or a sign-in: "@@hatch:wake:1"), so
 *   One UI neither stops nor freezes the engine halfway. A foreground service
 *   also stops "remove task" from killing any Hatch process.
 */
class EngineService : Service() {
  private val binder by lazy { EngineBinder(applicationContext) }
  private var foreground = false

  override fun onCreate() {
    super.onCreate()
    instance = this
    EngineV2.init(applicationContext)
    EngineV2.addListener(EngineBinder.forward)
  }

  override fun onDestroy() {
    // hatchd keeps running: it is a child of this process, not of the service.
    EngineV2.removeListener(EngineBinder.forward)
    if (instance === this) instance = null
    foreground = false
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder = binder

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_BUSY) {
      // Started with startForegroundService: startForeground must be called, even
      // if the turn already ended; then drop it again.
      setForeground(true)
      if (!wantBusy) setForeground(false)
    }
    // ACTION_KEEP: being started is the point.
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    Log.i(TAG, "task removed; the engine keeps running (foreground=$foreground)")
  }

  private fun setForeground(on: Boolean) {
    if (on) {
      if (foreground) return
      try {
        val n = notification()
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(ID, n)
        foreground = true
        Log.i(TAG, "engine service in the foreground")
      } catch (e: Exception) {
        // Android 12+ refuses this while Hatch is in the background. The wake lock still holds.
        Log.w(TAG, "foreground service refused", e)
      }
    } else if (foreground) {
      foreground = false
      if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true)
      Log.i(TAG, "engine service back in the background")
    }
  }

  private fun notification(): Notification {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      // PLACEHOLDER copy: COPY.md has no key for this channel or notification yet.
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Hatch engine", NotificationManager.IMPORTANCE_LOW))
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    return b.setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("Hatch engine") // settings.engine
      // hatchd's line for what works now ("Making Tip Splitter…", "2 changes working…"), AppNotices.
      .setContentText(AppNotices.workingText ?: "Working on your app…") // bar.away.*; fallback PLACEHOLDER
      .setOnlyAlertOnce(true)
      .setOngoing(true)
      .setContentIntent(open)
      .build()
  }

  companion object {
    private const val TAG = "HatchEngine"
    private const val CHANNEL = "engine"
    private const val ID = 7457
    private const val ACTION_KEEP = "dev.hatch.engine.KEEP"
    private const val ACTION_BUSY = "dev.hatch.engine.BUSY"

    /** The running service (this process only). Touched on the main thread. */
    @Volatile private var instance: EngineService? = null
    @Volatile private var wantBusy = false
    private val main by lazy { Handler(Looper.getMainLooper()) }

    private fun intent(context: Context, action: String) = Intent(context, EngineService::class.java).setAction(action)

    /** Keeps the service started (engine process). Refused in the background on Android 8+; fine then. */
    fun keep(context: Context) {
      try {
        context.startService(intent(context, ACTION_KEEP))
      } catch (e: Exception) {
        Log.w(TAG, "could not keep the engine service started: $e")
      }
    }

    /** The working line changed: redraw the foreground notification if it is up. Engine process only. */
    fun refresh(context: Context) {
      main.post {
        val svc = instance ?: return@post
        if (!svc.foreground) return@post
        try {
          svc.getSystemService(NotificationManager::class.java)?.notify(ID, svc.notification())
        } catch (e: Exception) {
          Log.w(TAG, "could not update the engine notification", e)
        }
      }
    }

    /** Foreground while hatchd works, background again when it is done. Engine process only. */
    fun busy(context: Context, on: Boolean) {
      wantBusy = on
      main.post {
        val svc = instance
        if (svc != null) {
          svc.setForeground(wantBusy)
        } else if (wantBusy) {
          try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent(context, ACTION_BUSY))
            else context.startService(intent(context, ACTION_BUSY))
          } catch (e: Exception) {
            Log.w(TAG, "could not start the engine service", e)
          }
        }
      }
    }
  }
}

/**
 * The engine process's side of the app <-> engine calls. A small hand-written
 * binder (no AIDL): CALL(method, arg) -> (ok, result) and LISTEN(callback).
 * Status maps travel as JSON (EngineIpc). Only Hatch's own uid may call.
 */
internal class EngineBinder(private val ctx: Context) : Binder() {
  override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
    if (code == INTERFACE_TRANSACTION) return super.onTransact(code, data, reply, flags)
    if (getCallingUid() != Process.myUid()) return false
    when (code) {
      EngineIpc.CALL -> {
        data.enforceInterface(EngineIpc.DESCRIPTOR)
        val method = data.readString() ?: ""
        val arg = data.readString()
        val (ok, result) = try {
          true to handle(method, arg)
        } catch (e: Exception) {
          Log.w("HatchEngine", "engine call $method failed", e)
          false to (e.message ?: e.toString())
        }
        reply?.writeInt(if (ok) 1 else 0)
        reply?.writeString(result)
        return true
      }
      EngineIpc.LISTEN -> {
        data.enforceInterface(EngineIpc.DESCRIPTOR)
        val cb = data.readStrongBinder() ?: return true
        addCallback(cb)
        // The current status at once, so a new app process starts in step.
        send(cb, EngineIpc.encode(EngineV2.status))
        return true
      }
    }
    return super.onTransact(code, data, reply, flags)
  }

  private fun handle(method: String, arg: String?): String {
    EngineV2.init(ctx)
    return when (method) {
      "status" -> EngineIpc.encode(EngineV2.status)
      "start" -> { EngineV2.start(ctx); "" }
      "restart" -> { EngineV2.restart(ctx); "" }
      "mode" -> EngineV2.mode()
      "setMode" -> { EngineV2.setMode(ctx, arg ?: ""); "" }
      else -> throw IllegalArgumentException("unknown engine call $method")
    }
  }

  companion object {
    private val callbacks = mutableListOf<IBinder>()

    private fun addCallback(cb: IBinder) {
      synchronized(callbacks) { if (callbacks.contains(cb)) return; callbacks.add(cb) }
      try {
        cb.linkToDeath({ synchronized(callbacks) { callbacks.remove(cb) } }, 0)
      } catch (_: RemoteException) {
        synchronized(callbacks) { callbacks.remove(cb) }
      }
    }

    private fun send(cb: IBinder, json: String) {
      val p = Parcel.obtain()
      try {
        p.writeInterfaceToken(EngineIpc.LISTENER_DESCRIPTOR)
        p.writeString(json)
        cb.transact(EngineIpc.STATUS, p, null, FLAG_ONEWAY)
      } catch (_: RemoteException) {
        synchronized(callbacks) { callbacks.remove(cb) }
      } finally {
        p.recycle()
      }
    }

    /** EngineV2 listener: every status change goes to every app process listening. */
    val forward: (Map<String, Any?>) -> Unit = { s ->
      val json = EngineIpc.encode(s)
      val copy = synchronized(callbacks) { callbacks.toList() }
      for (cb in copy) send(cb, json)
    }
  }
}
