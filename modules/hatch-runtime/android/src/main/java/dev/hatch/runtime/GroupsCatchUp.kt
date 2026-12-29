package dev.hatch.runtime

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Periodic catch-up for groups (SPEC 6.10): about every 30 minutes, with a
 * network, Hatch's groups engine goes online for a minute and picks up what
 * friends wrote. Android decides the exact time (Doze can stretch it to hours).
 */
class GroupsCatchUp(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    if (!Backup.opened()) return Result.retry() // a restore is halfway
    return try {
      GroupsEngine.catchUp(applicationContext, 60_000L)
      Result.success()
    } catch (e: Exception) {
      Log.w("HatchGroups", "catch-up failed: ${e.message}")
      Result.success()
    }
  }

  companion object {
    private const val NAME = "hatch-groups-catch-up"

    fun schedule(context: Context) {
      val req = PeriodicWorkRequestBuilder<GroupsCatchUp>(30, TimeUnit.MINUTES)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
    }
  }
}
