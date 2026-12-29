package dev.hatch.runtime

import android.content.Context
import android.os.Build
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Periodic catch-up for groups (SPEC 6.10): about every 30 minutes, with a
 * network, Hatch's groups engine goes online and picks up what friends wrote. It
 * stops as soon as this phone and the server have the same; a minute at most, when
 * friends can only be met directly. Android decides the exact time (Doze can
 * stretch it to hours). [soon]: once, when something written here is not sent yet.
 */
class GroupsCatchUp(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    if (!Backup.opened()) return Result.retry() // a restore is halfway
    return try {
      GroupsEngine.catchUp(applicationContext, 60_000L)
      SharedApps.finishJoins(applicationContext)
      Result.success()
    } catch (e: Exception) {
      Log.w("HatchGroups", "catch-up failed: ${e.message}")
      Result.success()
    }
  }

  companion object {
    private const val NAME = "hatch-groups-catch-up"

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun soon(context: Context) {
      val req = OneTimeWorkRequestBuilder<GroupsCatchUp>().setConstraints(online)
      // Before Android 12 expedited work needs a notification: there it runs as ordinary work.
      if (Build.VERSION.SDK_INT >= 31) req.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      WorkManager.getInstance(context).enqueueUniqueWork("$NAME-soon", ExistingWorkPolicy.KEEP, req.build())
    }

    fun schedule(context: Context) {
      val req = PeriodicWorkRequestBuilder<GroupsCatchUp>(30, TimeUnit.MINUTES)
        .setConstraints(online)
        .build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
    }
  }
}
