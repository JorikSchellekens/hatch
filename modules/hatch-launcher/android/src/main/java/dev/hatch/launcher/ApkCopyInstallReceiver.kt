package dev.hatch.launcher

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Bundle
import android.util.Log

/**
 * Android's answer to installing a copy (ApkCopies.install; explicit
 * PendingIntent only, not exported). When Android wants the person to confirm:
 * if Hatch home is in front, its installer screen opens now; otherwise a
 * notification "Your copy of X is ready to install" opens it later. A Claude
 * turn can take minutes, so the person has often moved on by then.
 */
class ApkCopyInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val original = intent.getStringExtra(EXTRA_ORIGINAL) ?: return
    val label = intent.getStringExtra(EXTRA_LABEL)?.takeIf { it.isNotBlank() } ?: "your app"
    val nm = context.getSystemService(NotificationManager::class.java)
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val confirm = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        } else {
          @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_INTENT)
        } ?: return
        val home = HomeActivity.current?.get()
        if (home != null && HomeActivity.inFront) {
          try {
            home.startActivity(confirm)
            return
          } catch (e: Exception) {
            Log.w(TAG, "couldn't open the installer", e)
          }
        }
        post(context, original, "Your copy of $label is ready to install", "Tap to install it.", confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) // copy.ready.title, copy.ready.body
      }
      PackageInstaller.STATUS_SUCCESS -> {
        nm?.cancel(TAG, original.hashCode())
        ApkCopyClient.call(context, "installed", Bundle().apply { putString("original", original) }) {}
      }
      PackageInstaller.STATUS_FAILURE_ABORTED -> nm?.cancel(TAG, original.hashCode())
      else -> {
        Log.w(TAG, "install of the $original copy failed: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        post(context, original, "Your copy of $label couldn't be installed", "Open Hatch and ask again.", null) // copy.failed.title, copy.failed.body
      }
    }
  }

  private fun post(context: Context, original: String, title: String, body: String, open: Intent?) {
    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    if (!nm.areNotificationsEnabled()) return
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "App copies", NotificationManager.IMPORTANCE_DEFAULT)) // copy.channel
    }
    val builder = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(title)
      .setContentText(body)
      .setAutoCancel(true)
    if (open != null) {
      builder.setContentIntent(PendingIntent.getActivity(context, original.hashCode(), open,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    try {
      nm.notify(TAG, original.hashCode(), builder.build())
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  companion object {
    private const val TAG = "HatchAppCopies"
    private const val CHANNEL = "app-copies"
    const val EXTRA_ORIGINAL = "dev.hatch.extra.COPY_ORIGINAL"
    const val EXTRA_LABEL = "dev.hatch.extra.COPY_LABEL"
  }
}
