package dev.hatch.engine

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Runs the timed rules while the alarm's short allowance to start work lasts; WorkManager
 * alone can wait out a whole Doze. In the foreground only while a rule runs. When Android refuses it (no exact
 * alarms, right after boot, the day's dataSync time is used up) WorkManager does the work.
 */
class RuleAlarmService : Service() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var active = 0
  private var latestStart = 0
  private val wakeLock by lazy {
    getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hatch:rules").apply { setReferenceCounted(false) }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val woke = intent?.getLongExtra("woke", 0L)?.takeIf { it > 0 } ?: System.currentTimeMillis()
    if (active == 0) {
      try {
        val info = Rules.foregroundInfo(this, notificationId = 0x7AFD)
        startForeground(info.notificationId, info.notification, info.foregroundServiceType)
      } catch (e: RuntimeException) {
        Log.w(Rules.TAG, "alarm foreground start refused", e)
        Rules.enqueueDue(this)
        stopSelf(startId)
        return START_NOT_STICKY
      }
    }
    // Bounded, from the newest alarm. A long Claude turn is kept awake by the engine's own lock.
    wakeLock.acquire(120_000L)
    latestStart = startId
    active++
    scope.launch {
      try {
        withContext(Dispatchers.IO) { Rules.runDue(applicationContext, woke) }
      } catch (e: Exception) {
        Log.w(Rules.TAG, "alarm run ended early", e)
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

  /** Android 15: dataSync has had its 6 hours for today. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() {
    scope.cancel()
    releaseWakeLock()
    super.onDestroy()
  }

  private fun releaseWakeLock() {
    if (wakeLock.isHeld) wakeLock.release()
  }

  companion object {
    fun start(ctx: Context) {
      try {
        ctx.startForegroundService(Intent(ctx, RuleAlarmService::class.java).putExtra("woke", System.currentTimeMillis()))
      } catch (e: RuntimeException) {
        Log.w(Rules.TAG, "alarm service start refused", e)
        Rules.enqueueDue(ctx)
      }
    }
  }
}
