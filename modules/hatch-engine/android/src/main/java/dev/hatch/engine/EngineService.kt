package dev.hatch.engine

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
import android.util.Log

/**
 * Foreground while hatchd runs a turn (it prints "@@hatch:wake:1"), so One UI
 * does not stop Hatch, and with it hatchd and claude, halfway through making an
 * app. Stops as soon as the last turn ends. Starting it can be refused when
 * Hatch is in the background (Android 12+); the wake lock still holds then.
 */
class EngineService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForegroundCompat()
      stopSelf()
      return START_NOT_STICKY
    }
    try {
      val n = notification()
      if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else startForeground(ID, n)
    } catch (e: Exception) {
      Log.w("HatchEngine", "foreground service refused", e)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true)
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
      .setContentText("Working on your app…") // PLACEHOLDER: no COPY.md key
      .setOngoing(true)
      .setContentIntent(open)
      .build()
  }

  companion object {
    private const val CHANNEL = "engine"
    private const val ID = 7457
    private const val ACTION_STOP = "dev.hatch.engine.STOP"

    fun start(context: Context) {
      try {
        val i = Intent(context, EngineService::class.java)
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(i) else context.startService(i)
      } catch (e: Exception) {
        Log.w("HatchEngine", "could not start the engine service", e)
      }
    }

    fun stop(context: Context) {
      try {
        context.startService(Intent(context, EngineService::class.java).setAction(ACTION_STOP))
      } catch (_: Exception) {
        try { context.stopService(Intent(context, EngineService::class.java)) } catch (_: Exception) {}
      }
    }
  }
}
