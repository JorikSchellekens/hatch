package dev.hatch.engine

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Log
import dev.hatch.launcher.HatchNotificationListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Android settings (not Hatch's own per-app grants) that rules and cards need,
 * and that only the owner can switch on: notification access, usage access,
 * location, exact alarms, Do Not Disturb access, calendar, Bluetooth names,
 * photos (new screenshots for media rules), posting notifications. Hatch never turns these on itself; open() shows the
 * owner the switch.
 *
 * The same kind names are used by hatch.automations.needs/has/openSettings,
 * the kit's NeedsAccess, the bar's done card and hatchd (rules/core.mjs
 * accessOf mirrors of()). The current state is written to rules/access.json
 * so hatchd can tell Claude what the phone allows instead of guessing.
 */
object RuleAccess {
  private const val TAG = Rules.TAG

  val KINDS = listOf("notifications", "notificationAccess", "usageAccess", "backgroundLocation", "location", "exactAlarm", "dndAccess", "calendar", "bluetooth", "photos", "phone")

  /** Reading every picture (not only picked ones): screenshots and photos as they are taken. */
  val PHOTOS_PERMISSION: String get() = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE

  private fun granted(ctx: Context, perm: String) = ctx.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED

  fun hasUsageAccess(ctx: Context): Boolean = try {
    val ops = ctx.getSystemService(AppOpsManager::class.java)
    ops?.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName) == AppOpsManager.MODE_ALLOWED
  } catch (_: Exception) {
    false
  }

  /** True when the phone allows [kind] now. Unknown kinds are false. */
  fun has(ctx: Context, kind: String): Boolean = when (kind) {
    "notifications" -> Build.VERSION.SDK_INT < 33 || granted(ctx, Manifest.permission.POST_NOTIFICATIONS)
    "notificationAccess" -> HatchNotificationListener.hasAccess(ctx)
    "usageAccess" -> hasUsageAccess(ctx)
    "backgroundLocation" -> RuleWatchers.hasBackgroundLocation(ctx)
    "location" -> granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
    "exactAlarm" -> Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() != false
    "dndAccess" -> ctx.getSystemService(NotificationManager::class.java)?.isNotificationPolicyAccessGranted == true
    "calendar" -> granted(ctx, Manifest.permission.READ_CALENDAR)
    "bluetooth" -> Build.VERSION.SDK_INT < 31 || granted(ctx, Manifest.permission.BLUETOOTH_CONNECT)
    // "Selected photos only" (Android 14) does not see new screenshots: it counts as not allowed.
    "photos" -> granted(ctx, PHOTOS_PERMISSION)
    "phone" -> granted(ctx, Manifest.permission.READ_PHONE_STATE)
    else -> false
  }

  /**
   * The Android settings one rule needs to work fully. Mirror of core.mjs
   * accessOf: keep them in step. appOpened on an Android app works without
   * usage access only for opens from Hatch's home, so it is listed.
   */
  fun of(r: JSONObject): List<String> {
    val out = HashSet<String>()
    val t = r.optJSONObject("when") ?: JSONObject()
    when (t.optString("type")) {
      "notification" -> out.add("notificationAccess")
      "appOpened", "appClosed" -> if (t.optString("package").isNotEmpty()) out.add("usageAccess")
      "place" -> out.add("backgroundLocation")
      "wifi", "sun" -> out.add("location")
      "calendar" -> out.add("calendar")
      "bluetooth" -> out.add("bluetooth")
      "media" -> out.add("photos")
      "call" -> out.add("phone")
    }
    if (t.optString("type") in Rules.TIMED) out.add("exactAlarm")
    val ifs = r.optJSONArray("if") ?: JSONArray()
    for (i in 0 until ifs.length()) when (ifs.optJSONObject(i)?.optString("type")) {
      "place" -> out.add("backgroundLocation")
      "wifi" -> out.add("location")
    }
    val steps = r.optJSONArray("do") ?: JSONArray()
    for (i in 0 until steps.length()) when (steps.optJSONObject(i)?.optString("type")) {
      // A notification, or "Tap to ..." when Hatch is not in front.
      "notify", "open", "timer", "alarm" -> out.add("notifications")
      "claude" -> {
        out.add("notifications")
        if (Rules.readsLog(steps.optJSONObject(i)!!)) out.add("notificationAccess")
      }
      // Starting a song and knowing it plays both need the music app's media session.
      "play" -> {
        out.add("notifications")
        out.add("notificationAccess")
      }
      "dnd", "ringer" -> out.add("dndAccess")
    }
    return KINDS.filter { it in out }
  }

  /** What [r] needs and the phone does not allow now. */
  fun lacking(ctx: Context, r: JSONObject): List<String> = of(r).filter { !has(ctx, it) }

  /** What the enabled rules need and the phone does not allow, in KINDS order. */
  fun needs(ctx: Context, rules: List<JSONObject>): List<String> {
    val wanted = rules.flatMap { of(it) }.toSet()
    return KINDS.filter { it in wanted && !has(ctx, it) }
  }

  private fun file(ctx: Context) = File(Rules.dir(ctx), "access.json")

  /** {kind: allowed, ..., t} for hatchd (rules.mjs phoneAccess). Written when it changed. */
  @Synchronized
  fun write(ctx: Context) {
    try {
      val o = JSONObject()
      for (k in KINDS) o.put(k, has(ctx, k))
      val prev = Rules.readJson(file(ctx)).apply { remove("t") }
      if (prev.toString() == o.toString()) return
      Rules.writeJson(file(ctx), o.put("t", System.currentTimeMillis()))
    } catch (e: Exception) {
      Log.w(TAG, "could not write access.json", e)
    }
  }

  /** Shows the owner the Android screen or prompt for [kind]. Never grants anything itself. */
  fun open(ctx: Context, activity: Activity?, kind: String): Boolean {
    fun ask(vararg perms: String): Boolean {
      val a = activity ?: return false
      a.requestPermissions(arrayOf(*perms), 0x7A1)
      return true
    }
    fun open(intent: Intent): Boolean = try {
      (activity ?: ctx).startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: Exception) {
      false
    }
    val pkg = Uri.parse("package:${ctx.packageName}")
    return when (kind) {
      "notifications" -> if (Build.VERSION.SDK_INT >= 33) ask(Manifest.permission.POST_NOTIFICATIONS) else false
      "notificationAccess" -> {
        val me = ComponentName(ctx, HatchNotificationListener::class.java)
        (Build.VERSION.SDK_INT >= 30 && open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, me.flattenToString()))) ||
          open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
      }
      // The list of apps; Android has no screen for one app's usage access switch on every phone.
      "usageAccess" -> open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, pkg)) || open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
      // Android asks "Allow all the time" on its own page, after the location ask.
      "backgroundLocation" -> if (!granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION)) ask(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) else ask(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
      "location" -> ask(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
      "exactAlarm" -> if (Build.VERSION.SDK_INT >= 31) open(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg)) else false
      "dndAccess" -> open(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
      "calendar" -> ask(Manifest.permission.READ_CALENDAR)
      "bluetooth" -> if (Build.VERSION.SDK_INT >= 31) ask(Manifest.permission.BLUETOOTH_CONNECT) else false
      "photos" -> ask(PHOTOS_PERMISSION)
      "phone" -> ask(Manifest.permission.READ_PHONE_STATE)
      else -> open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
    }
  }
}
