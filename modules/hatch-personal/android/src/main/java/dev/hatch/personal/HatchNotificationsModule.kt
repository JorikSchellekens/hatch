package dev.hatch.personal

import android.app.Notification
import android.content.Context
import android.service.notification.StatusBarNotification
import dev.hatch.launcher.HatchNotificationListener
import dev.hatch.launcher.NotificationLog
import dev.hatch.runtime.Grants
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * hatch.notifications: notifications from other apps, one source app at a
 * time. Each source is its own grant, "notifications:<package>", asked per
 * app natively. Uses the notification access Hatch already has for the
 * launcher's dots; without it there is nothing to read (hasAccess false).
 *
 * Events go only to the React instance that asked (this module instance),
 * only for sources that app is still allowed, and carry the app id so the
 * facade of each app in the shared instance takes only its own.
 */
class HatchNotificationsModule : Module() {
  private val ctx: Context get() = Access.context(appContext)

  /** (appId, package) pairs this instance listens to. */
  private val watches = java.util.concurrent.CopyOnWriteArraySet<Pair<String, String>>()

  private val observer: (StatusBarNotification, Boolean) -> Unit = { sbn, posted -> deliver(sbn, posted) }

  override fun definition() = ModuleDefinition {
    Name("HatchNotifications")
    Events("notification", "notificationRemoved")

    OnCreate { HatchNotificationListener.observers.add(observer) }
    OnDestroy {
      HatchNotificationListener.observers.remove(observer)
      watches.clear()
    }

    /** True if Hatch has notification access (Settings, the "dots" permission). */
    Function("hasAccess") { HatchNotificationListener.hasAccess(ctx) }

    /** True if this app may read notifications from `pkg`. No prompt. */
    Function("isAllowed") { appId: String, pkg: String -> Access.has(appContext, appId, Grants.NOTIFICATIONS_PREFIX + pkg) }

    /** The notifications from `pkg` showing now, newest first. */
    AsyncFunction("list") Coroutine { appId: String, pkg: String ->
      checkPkg(pkg)
      Access.require(appContext, appId, Grants.NOTIFICATIONS_PREFIX + pkg)
      val listener = HatchNotificationListener.instance
        ?: throw CodedException("ERR_NOTIFICATIONS_ACCESS", "Hatch does not have notification access", null)
      val active = try {
        listener.activeNotifications ?: emptyArray()
      } catch (e: Exception) {
        throw CodedException("ERR_NOTIFICATIONS_ACCESS", "Android did not give Hatch the notifications: ${e.message}", e)
      }
      active.filter { it.packageName == pkg && !isSummary(it) }.sortedByDescending { it.postTime }.map { describe(ctx, it) }
    }

    /**
     * What `pkg` said in the last day (newest first), from Hatch's private
     * notification log. The log keeps a source from the first time an app
     * allowed to read it asks, so the first call may return little.
     */
    AsyncFunction("history") Coroutine { appId: String, pkg: String, since: Double? ->
      checkPkg(pkg)
      Access.require(appContext, appId, Grants.NOTIFICATIONS_PREFIX + pkg)
      NotificationLog.addSource(ctx, pkg)
      NotificationLog.read(ctx, since?.toLong() ?: 0L, pkg).asReversed().map { j ->
        mapOf(
          "key" to j.optString("key"),
          "package" to pkg,
          "app" to j.optString("app", pkg),
          "title" to j.optString("title").ifEmpty { null },
          "text" to j.optString("text").ifEmpty { null },
          "postedAt" to j.optLong("t").toDouble(),
          "category" to null,
          "ongoing" to false,
        )
      }
    }

    /** Start sending "notification" / "notificationRemoved" events from `pkg` to this app. */
    AsyncFunction("watch") Coroutine { appId: String, pkg: String ->
      checkPkg(pkg)
      val id = Access.require(appContext, appId, Grants.NOTIFICATIONS_PREFIX + pkg)
      watches.add(id to pkg)
      HatchNotificationListener.hasAccess(ctx)
    }

    Function("unwatch") { appId: String, pkg: String ->
      val id = Grants.appIdFor(Access.instanceId(appContext), appId) ?: return@Function false
      watches.remove(id to pkg)
    }
  }

  private fun checkPkg(pkg: String) {
    if (!Regex("^[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+$").matches(pkg)) {
      throw CodedException("ERR_NOTIFICATIONS_SOURCE", "\"$pkg\" is not an Android package name", null)
    }
  }

  private fun deliver(sbn: StatusBarNotification, posted: Boolean) {
    if (watches.isEmpty() || isSummary(sbn)) return
    val inst = Access.instanceId(appContext)
    val cap = Grants.NOTIFICATIONS_PREFIX + sbn.packageName
    for ((appId, pkg) in watches) {
      if (pkg != sbn.packageName) continue
      // Taken back in Permissions: stop at once.
      if (!Grants.isGrantedFor(inst, appId, cap)) {
        watches.remove(appId to pkg)
        continue
      }
      val body = if (posted) describe(ctx, sbn) else mapOf("key" to sbn.key, "package" to sbn.packageName)
      sendEvent(if (posted) "notification" else "notificationRemoved", body + ("appId" to appId))
    }
  }

  companion object {
    fun isSummary(sbn: StatusBarNotification) = (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0

    fun describe(ctx: Context, sbn: StatusBarNotification): Map<String, Any?> {
      val n = sbn.notification
      val ex = n.extras
      val text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: ex.getCharSequence(Notification.EXTRA_TEXT)
      val label = try {
        val pm = ctx.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(sbn.packageName, 0)).toString()
      } catch (_: Exception) {
        sbn.packageName
      }
      return mapOf(
        "key" to sbn.key,
        "package" to sbn.packageName,
        "app" to label,
        "title" to ex.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
        "text" to text?.toString(),
        "postedAt" to sbn.postTime.toDouble(),
        "category" to n.category,
        "ongoing" to ((n.flags and Notification.FLAG_ONGOING_EVENT) != 0),
      )
    }
  }
}
