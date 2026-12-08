package dev.hatch.runtime

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * "{sender} changed {app}" with Undo (SPEC 6.5): shown when the person who
 * shared an app (by link or in a group) sent a new version and it replaced the
 * app's code here. Undo puts the old code back and skips that version
 * (SharedApps.undoUpdate).
 */
object GroupUpdateNotice {
  private const val CHANNEL = "hatch-groups"
  private const val ACTION_UNDO = "dev.hatch.GROUP_UNDO"

  fun show(context: Context, appId: String, appName: String, sender: String?) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, Copy.GROUP_CHANNEL, NotificationManager.IMPORTANCE_LOW))
    }
    val id = 7600 + (appId.hashCode() and 0xff)
    val undo = Intent(context, GroupUndoReceiver::class.java).setAction(ACTION_UNDO).putExtra("id", appId).putExtra("n", id)
    val pi = PendingIntent.getBroadcast(context, id, undo, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_sync) // PLACEHOLDER until the kit has a monochrome Hatch glyph
      .setContentTitle(Copy.groupUpdateTitle(sender, appName))
      .setContentText(Copy.GROUP_UPDATE_BODY)
      .setAutoCancel(true)
      .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, Copy.GROUP_UPDATE_UNDO, pi).build())
      .build()
    runCatching { nm.notify(id, n) } // no notification permission: the update still happened
  }
}

class GroupUndoReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val appId = intent.getStringExtra("id") ?: return
    if (!HatchPaths.isValidId(appId)) return
    val pending = goAsync()
    Thread {
      try {
        SharedApps.undoUpdate(context, appId)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(intent.getIntExtra("n", 0))
      } finally {
        pending.finish()
      }
    }.start()
  }
}
