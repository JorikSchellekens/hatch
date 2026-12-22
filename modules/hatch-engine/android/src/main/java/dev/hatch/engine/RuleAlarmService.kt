package dev.hatch.engine

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Start work during the alarm's wake window. WorkManager alone can defer it during Doze. */
class RuleAlarmService : Service() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var active = 0
  private var latestStart = 0
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val woke = intent?.getLongExtra("woke", System.currentTimeMillis()) ?: System.currentTimeMillis()
    if (active == 0) {
      try {
        val info = Rules.foregroundInfo(this, notificationId = 0x7AFE)
        startForeground(info.notificationId, info.notification, info.foregroundServiceType)
      } catch (e: RuntimeException) {
        Log.w(Rules.TAG, "alarm foreground start refused", e)
        Rules.enqueueDue(this)
        stopSelf(startId)
        return START_NOT_STICKY
      }
      wakeLock = getSystemService(PowerManager::class.java)
        ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hatch:rules")
        ?.apply { setReferenceCounted(false); acquire(120_000L) }
    }
    latestStart = startId
    active++
    scope.launch {
      try {
        withContext(Dispatchers.IO) { Rules.runDue(applicationContext, woke) }
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        Log.e(Rules.TAG, "alarm run failed", e)
      } finally {
        active--
        if (active == 0) {
          releaseWakeLock()
          stopSelf(latestStart)
        }
      }
    }
    return START_REDELIVER_INTENT
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    scope.cancel()
    releaseWakeLock()
    super.onDestroy()
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  companion object {
    fun start(ctx: Context) {
      val intent = Intent(ctx, RuleAlarmService::class.java).putExtra("woke", System.currentTimeMillis())
      try {
        ctx.startForegroundService(intent)
      } catch (e: RuntimeException) {
        Log.w(Rules.TAG, "alarm service start refused", e)
        Rules.enqueueDue(ctx)
      }
    }
  }
}
