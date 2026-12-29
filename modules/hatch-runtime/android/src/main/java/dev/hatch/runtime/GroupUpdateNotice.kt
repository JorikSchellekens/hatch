package dev.hatch.runtime

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.io.File

/**
 * "{sender} changed {app}" with Undo (SPEC 6.5): shown when the person who
 * shared an app (by link or in a group) sent a new version and it replaced the
 * app's code here. Undo puts the old code back and skips that version
 * (SharedApps.undoUpdate).
 */
object GroupUpdateNotice {
  const val CHANNEL = "hatch-groups"
  private const val ACTION_UNDO = "dev.hatch.GROUP_UNDO"

  fun manager(context: Context): NotificationManager {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, Copy.GROUP_CHANNEL, NotificationManager.IMPORTANCE_LOW))
    }
    return nm
  }

  fun show(context: Context, appId: String, appName: String, sender: String?) {
    val nm = manager(context)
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

/** "You're in {group}": a link opened earlier worked while Hatch was away. A tap opens the group. */
object GroupJoinNotice {
  /** Whether Android would show it. */
  fun shows(context: Context): Boolean {
    val nm = GroupUpdateNotice.manager(context)
    return nm.areNotificationsEnabled() && nm.getNotificationChannel(GroupUpdateNotice.CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
  }

  fun show(context: Context, appId: String, groupId: String, groupName: String) {
    val nm = GroupUpdateNotice.manager(context)
    val id = 7900 + (groupId.hashCode() and 0xff)
    val app = runCatching { JSONObject(File(HatchPaths.appDir(appId), "app.json").readText()) }.getOrNull()
    val intent = MiniAppActivity.intentFor(context, appId, app?.optString("name"), app?.optString("color"), null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    MiniAppActivity.putOpen(intent, JSONObject().put("group", groupId).toString())
    val open = PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val n = Notification.Builder(context, GroupUpdateNotice.CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_sync) // PLACEHOLDER until the kit has a monochrome Hatch glyph
      .setContentTitle(Copy.joined(groupName))
      .setContentText(Copy.JOINED_LATER_BODY)
      .setAutoCancel(true)
      .setContentIntent(open)
      .build()
    runCatching { nm.notify(id, n) }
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
