package dev.hatch.engine

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import dev.hatch.runtime.HatchPaths
import dev.hatch.runtime.MiniAppActivity
import org.json.JSONObject
import java.io.File

/**
 * "Tip Splitter is ready" while the owner is in another app (owner request
 * 2026-12-06). hatchd decides when (hatchd/src/appStatus.mjs: only when no
 * Hatch window is on screen, and home/ui.json status.notify is not false) and
 * prints "@@hatch:notice {json}"; EngineV2 hands the JSON here.
 *
 *   {op:"post", appId, state:"ready"|"needs", title, body}  one quiet notification per app
 *   {op:"cancel", appId}                                     the app was opened, or works again
 *   {op:"working", text}                                     the engine's own silent "while working" line
 *
 * Quiet channel (low importance: no sound, no pop-up). Nothing here asks for
 * the notification permission: without it, Android drops the post and the
 * icons and the Hatch bar still show the state.
 */
object AppNotices {
  private const val TAG = "HatchNotices"
  private const val CHANNEL = "changes"
  private const val BASE_ID = 7600

  /** The line the engine's foreground notification shows while Claude works (null: the default). */
  @Volatile var workingText: String? = null
    private set

  fun handle(context: Context, json: String) {
    val m = try { JSONObject(json) } catch (e: Exception) { return }
    when (m.optString("op")) {
      "post" -> post(context, m.optString("appId"), m.optString("title"), m.optString("body"))
      "cancel" -> cancel(context, m.optString("appId"))
      "working" -> {
        workingText = if (m.isNull("text")) null else m.optString("text").ifEmpty { null }
        EngineService.refresh(context)
      }
    }
  }

  private fun idFor(appId: String) = BASE_ID + (appId.hashCode() and 0xffff)

  private fun post(context: Context, appId: String, title: String, body: String) {
    if (appId.isEmpty() || title.isEmpty()) return
    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    if (!nm.areNotificationsEnabled()) return
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Ready and needs you", NotificationManager.IMPORTANCE_LOW)) // notify.changes.channel
    }
    // The app itself when it is still on the phone; otherwise (a new app that never worked) home.
    val exists = HatchPaths.isValidId(appId) && File(HatchPaths.appDir(appId), "app.json").isFile
    val open = if (exists) {
      MiniAppActivity.intentFor(context, appId, null, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    } else {
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    val pi = open?.let { PendingIntent.getActivity(context, idFor(appId), it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(context)
    val n = b.setSmallIcon(android.R.drawable.stat_notify_sync) // PLACEHOLDER until the kit has a monochrome Hatch glyph
      .setContentTitle(title)
      .setContentText(body)
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(pi)
      .build()
    try {
      nm.notify(idFor(appId), n)
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  private fun cancel(context: Context, appId: String) {
    if (appId.isEmpty()) return
    try {
      context.getSystemService(NotificationManager::class.java)?.cancel(idFor(appId))
    } catch (_: Exception) {
    }
  }
}
