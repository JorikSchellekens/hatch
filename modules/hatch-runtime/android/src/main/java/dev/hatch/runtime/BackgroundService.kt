package dev.hatch.runtime

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * Background mode (SPEC 8), the part nearby-chat needs: while a mini-app with
 * `"background": true` is open, a foreground service (connectedDevice) keeps
 * Hatch's process, and so that app's React instance, alive with the screen
 * off. A partial wake lock keeps the CPU awake for it. The notification lists
 * the running apps, each with Stop, which closes that app.
 *
 * The app's activity stays alive behind the service. Its JS keeps running for
 * native events (Nearby payloads, BLE, sockets) and promises. JS timers
 * (setTimeout/setInterval) pause while the app is not on screen: React Native
 * drives them from frame callbacks that stop when its host is paused.
 */
class BackgroundService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP_APP) {
      intent.getStringExtra(EXTRA_ID)?.let { id ->
        MiniAppActivity.running[id]?.get()?.finishAndRemoveTask()
        remove(id)
      }
    }
    val apps = synchronized(running) { running.toMap() }
    if (apps.isEmpty()) {
      stopForegroundCompat()
      stopSelf()
      return START_NOT_STICKY
    }
    val n = notification(apps)
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
      else startForeground(NOTIFICATION_ID, n)
    } catch (e: Exception) {
      Log.e(TAG, "could not start in the foreground", e)
      stopSelf()
      return START_NOT_STICKY
    }
    if (wakeLock == null) {
      wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hatch:background").apply {
          setReferenceCounted(false)
          acquire()
        }
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    super.onDestroy()
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true)
  }

  private fun notification(apps: Map<String, String>): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, Copy.BG_CHANNEL, NotificationManager.IMPORTANCE_LOW))
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    val b = Notification.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_sync) // PLACEHOLDER until the kit has a monochrome Hatch glyph
      .setContentTitle(Copy.BG_TITLE)
      .setContentText(apps.values.joinToString(", ")) // notify.background.body: {names}
      .setOngoing(true)
      .setContentIntent(open)
    // Android shows at most three actions; with more apps the first three get a Stop.
    apps.entries.take(3).forEachIndexed { i, (id, name) ->
      val stop = Intent(this, BackgroundService::class.java).setAction(ACTION_STOP_APP).putExtra(EXTRA_ID, id)
      val pi = PendingIntent.getService(this, 100 + i, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val label = if (apps.size == 1) Copy.BG_STOP else "${Copy.BG_STOP} $name"
      b.addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, label, pi).build())
    }
    return b.build()
  }

  companion object {
    private const val TAG = "HatchBackground"
    private const val CHANNEL = "hatch-background"
    private const val NOTIFICATION_ID = 7457
    private const val ACTION_STOP_APP = "dev.hatch.STOP_APP"
    private const val EXTRA_ID = "id"

    /** appId -> name, in the order they started. */
    private val running = LinkedHashMap<String, String>()

    /** True if app.json says `"background": true`. */
    fun wantsBackground(appId: String): Boolean = try {
      JSONObject(File(HatchPaths.appDir(appId), "app.json").readText()).optBoolean("background", false)
    } catch (_: Exception) {
      false
    }

    fun add(context: Context, appId: String, name: String) {
      synchronized(running) { running[appId] = name }
      refresh(context)
    }

    fun remove(appId: String) {
      synchronized(running) { running.remove(appId) }
    }

    fun stop(context: Context, appId: String) {
      val had = synchronized(running) { running.remove(appId) != null }
      if (had) refresh(context)
    }

    private fun refresh(context: Context) {
      val intent = Intent(context, BackgroundService::class.java)
      try {
        if (synchronized(running) { running.isEmpty() }) context.startService(intent)
        else context.startForegroundService(intent)
      } catch (e: Exception) {
        // Starting from the background is blocked on Android 12+; it starts next time the app is opened.
        Log.w(TAG, "could not update the background service", e)
      }
    }
  }
}
