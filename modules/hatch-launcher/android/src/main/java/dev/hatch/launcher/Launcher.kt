package dev.hatch.launcher

import android.app.AlarmManager
import android.app.WallpaperColors
import android.app.WallpaperManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.LauncherApps
import android.content.pm.ShortcutInfo
import android.content.res.Configuration
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.UserHandle
import android.os.UserManager
import android.util.Log
import java.lang.ref.WeakReference

/**
 * Process-wide launcher state shared by every HatchLauncher module instance
 * (one per React instance: home and shared). Owns the LauncherApps callback,
 * the wallpaper colours listener and the alarm and battery receivers, and
 * fans their events out to every live module.
 */
object Launcher {
  private const val TAG = "HatchLauncher"
  /**
   * Apps opened from Hatch's home (an Android package, or "hatch:<app id>" for a
   * mini-app), for rules with an "appOpened" trigger (SPEC 6.9, Rules.kt). Hatch is
   * the launcher, so this sees what the owner opens from home; not other launches.
   */
  val launchObservers = java.util.concurrent.CopyOnWriteArrayList<(String) -> Unit>()

  fun launched(what: String) {
    launchObservers.forEach { runCatching { it(what) } }
  }
  private val modules = ArrayList<WeakReference<HatchLauncherModule>>()
  private val main = Handler(Looper.getMainLooper())
  private var initialised = false
  lateinit var app: Context
    private set

  @Synchronized
  fun register(m: HatchLauncherModule) {
    modules.removeAll { it.get() == null || it.get() === m }
    modules.add(WeakReference(m))
  }

  @Synchronized
  fun unregister(m: HatchLauncherModule) {
    modules.removeAll { it.get() == null || it.get() === m }
  }

  fun emit(name: String, body: Map<String, Any?>) {
    val live = synchronized(this) { modules.mapNotNull { it.get() } }
    for (m in live) {
      try {
        m.emit(name, body)
      } catch (e: Throwable) {
        Log.w(TAG, "emit $name failed", e)
      }
    }
  }

  @Synchronized
  fun init(ctx: Context) {
    if (initialised) return
    initialised = true
    app = ctx.applicationContext
    val la = app.getSystemService(LauncherApps::class.java)
    la.registerCallback(appsCallback, main)

    if (Build.VERSION.SDK_INT >= 27) {
      try {
        WallpaperManager.getInstance(app).addOnColorsChangedListener({ _, which ->
          if (which and WallpaperManager.FLAG_SYSTEM != 0) emitColors(app)
        }, main)
      } catch (e: Throwable) {
        Log.w(TAG, "no wallpaper colours listener", e)
      }
    }

    registerSystem(object : BroadcastReceiver() {
      override fun onReceive(c: Context, i: Intent) = emit("onAlarmChanged", mapOf("nextAlarm" to nextAlarm()))
    }, IntentFilter(AlarmManager.ACTION_NEXT_ALARM_CLOCK_CHANGED))

    registerSystem(object : BroadcastReceiver() {
      override fun onReceive(c: Context, i: Intent) {
        val b = batteryOf(i)
        if (b != lastBattery) {
          lastBattery = b
          emit("onBatteryChanged", b)
        }
      }
    }, IntentFilter(Intent.ACTION_BATTERY_CHANGED))

    Bubble.start(app)
  }

  /** System broadcasts only; NOT_EXPORTED still receives them and satisfies Android 14. */
  private fun registerSystem(r: BroadcastReceiver, f: IntentFilter) {
    if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else app.registerReceiver(r, f)
  }

  // ---- apps -------------------------------------------------------------

  fun userSerial(user: UserHandle): Long = app.getSystemService(UserManager::class.java).getSerialNumberForUser(user)

  fun userFor(serial: Number?): UserHandle {
    if (serial == null) return Process.myUserHandle()
    return app.getSystemService(UserManager::class.java).getUserForSerialNumber(serial.toLong()) ?: Process.myUserHandle()
  }

  fun isInstalled(pkg: String): Boolean = runCatching { app.packageManager.getPackageInfo(pkg, 0) }.isSuccess

  /**
   * Every launchable app, for the drawer, home, the kit and bar search. App copies
   * stand in for their originals (CopyCatalog); [all] (Settings) keeps every row.
   */
  fun listApps(all: Boolean = false): List<Map<String, Any?>> =
    CopyCatalog.apply(rawApps(), runCatching { ApkCopies.catalog(app) }.getOrDefault(emptyMap()), all)

  /** A copy started or stopped standing in for its original. */
  fun copiesChanged(packages: List<String>) {
    ApkCopies.invalidate()
    Bubble.appsChanged()
    emit("onAppsChanged", mapOf("reason" to "changed", "packages" to packages, "user" to userSerial(Process.myUserHandle())))
  }

  private fun rawApps(): List<Map<String, Any?>> {
    val la = app.getSystemService(LauncherApps::class.java)
    val um = app.getSystemService(UserManager::class.java)
    val me = Process.myUserHandle()
    val out = ArrayList<Map<String, Any?>>()
    for (user in la.profiles) {
      val serial = um.getSerialNumberForUser(user)
      val quiet = user != me && um.isQuietModeEnabled(user)
      for (info in la.getActivityList(null, user)) {
        val ai = info.applicationInfo
        val pkg = info.componentName.packageName
        out.add(
          mapOf(
            "key" to "${info.componentName.flattenToShortString()}#$serial",
            "package" to pkg,
            "activity" to info.componentName.className,
            "label" to info.label.toString(),
            "user" to serial,
            "work" to (user != me),
            "paused" to quiet,
            "category" to (if (Build.VERSION.SDK_INT >= 26) categoryName(ai.category) else null),
            "suspended" to ((ai.flags and ApplicationInfo.FLAG_SUSPENDED) != 0),
            "system" to ((ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0),
            "installed" to info.firstInstallTime.toDouble(),
            "hatch" to (pkg == app.packageName),
          )
        )
      }
    }
    return out
  }

  private fun categoryName(c: Int): String? = when (c) {
    ApplicationInfo.CATEGORY_GAME -> "game"
    ApplicationInfo.CATEGORY_AUDIO -> "audio"
    ApplicationInfo.CATEGORY_VIDEO -> "video"
    ApplicationInfo.CATEGORY_IMAGE -> "image"
    ApplicationInfo.CATEGORY_SOCIAL -> "social"
    ApplicationInfo.CATEGORY_NEWS -> "news"
    ApplicationInfo.CATEGORY_MAPS -> "maps"
    ApplicationInfo.CATEGORY_PRODUCTIVITY -> "productivity"
    else -> if (Build.VERSION.SDK_INT >= 31 && c == ApplicationInfo.CATEGORY_ACCESSIBILITY) "accessibility" else null
  }

  private fun changed(reason: String, packages: Array<out String>, user: UserHandle) {
    ApkCopies.invalidate()
    Bubble.appsChanged()
    for (p in packages) IconCache.invalidate(app, p)
    // An app copy uninstalled outside Hatch: its project goes too, and the original comes back.
    if (reason == "removed") packages.filter { ApkCopies.copyName.matches(it) }.forEach { copy ->
      ApkCopyClient.call(app, "forget", android.os.Bundle().apply { putString("copy", copy) }) {}
    }
    emit("onAppsChanged", mapOf("reason" to reason, "packages" to packages.toList(), "user" to userSerial(user)))
  }

  private val appsCallback = object : LauncherApps.Callback() {
    override fun onPackageRemoved(packageName: String, user: UserHandle) = changed("removed", arrayOf(packageName), user)
    override fun onPackageAdded(packageName: String, user: UserHandle) = changed("added", arrayOf(packageName), user)
    override fun onPackageChanged(packageName: String, user: UserHandle) = changed("changed", arrayOf(packageName), user)
    override fun onPackagesAvailable(packageNames: Array<out String>, user: UserHandle, replacing: Boolean) =
      changed("available", packageNames, user)
    override fun onPackagesUnavailable(packageNames: Array<out String>, user: UserHandle, replacing: Boolean) =
      changed("unavailable", packageNames, user)
    override fun onPackagesSuspended(packageNames: Array<out String>, user: UserHandle) = changed("suspended", packageNames, user)
    override fun onPackagesUnsuspended(packageNames: Array<out String>, user: UserHandle) = changed("unsuspended", packageNames, user)
    override fun onShortcutsChanged(packageName: String, shortcuts: MutableList<ShortcutInfo>, user: UserHandle) {
      emit("onShortcutsChanged", mapOf("package" to packageName, "user" to userSerial(user)))
    }
  }

  // ---- wallpaper and colours ------------------------------------------

  /** Android 12+ Material You palettes as hex, keyed like "accent1_600". */
  fun systemPalette(ctx: Context): Map<String, String>? {
    if (Build.VERSION.SDK_INT < 31) return null
    val res = ctx.resources
    val out = HashMap<String, String>()
    for (pal in listOf("accent1", "accent2", "accent3", "neutral1", "neutral2")) {
      for (shade in listOf(0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000)) {
        val rid = res.getIdentifier("system_${pal}_$shade", "color", "android")
        if (rid != 0) out["${pal}_$shade"] = hex(ctx.getColor(rid))
      }
    }
    return out
  }

  fun hex(c: Int) = String.format("#%06X", 0xFFFFFF and c)

  fun colors(ctx: Context): Map<String, Any?> {
    var wc: WallpaperColors? = null
    try {
      if (Build.VERSION.SDK_INT >= 27) wc = WallpaperManager.getInstance(ctx).getWallpaperColors(WallpaperManager.FLAG_SYSTEM)
    } catch (_: Throwable) {
    }
    val hints = if (wc != null && Build.VERSION.SDK_INT >= 31) wc.colorHints else 0
    val night = (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    return mapOf(
      "primary" to wc?.primaryColor?.toArgb()?.let(::hex),
      "secondary" to wc?.secondaryColor?.toArgb()?.let(::hex),
      "tertiary" to wc?.tertiaryColor?.toArgb()?.let(::hex),
      "supportsDarkText" to (Build.VERSION.SDK_INT >= 31 && (hints and WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0),
      "supportsDarkTheme" to (Build.VERSION.SDK_INT >= 31 && (hints and WallpaperColors.HINT_SUPPORTS_DARK_THEME) != 0),
      "dark" to night,
      "palette" to systemPalette(ctx),
    )
  }

  private var lastColors: Map<String, Any?>? = null

  fun emitColors(ctx: Context) {
    // One UI applies a new palette through a config change shortly after the wallpaper changes; send only real changes.
    main.post {
      val c = colors(ctx)
      if (c != lastColors) {
        lastColors = c
        emit("onColorsChanged", c)
      }
    }
  }

  // ---- pinned items --------------------------------------------------

  private val pins = ArrayList<Map<String, Any?>>()

  /** Kept until the home app takes them, in case home JS is not running when the request comes in. */
  fun pin(item: Map<String, Any?>) {
    synchronized(pins) { pins.add(item) }
    emit("onPinRequest", item)
  }

  fun takePins(): List<Map<String, Any?>> = synchronized(pins) { pins.toList().also { pins.clear() } }

  // ---- alarm and battery -----------------------------------------------

  fun nextAlarm(): Double? = app.getSystemService(AlarmManager::class.java).nextAlarmClock?.triggerTime?.toDouble()

  private var lastBattery: Map<String, Any?>? = null

  private fun batteryOf(i: Intent): Map<String, Any?> {
    val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
    val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
    val status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
    return mapOf(
      "level" to (if (level >= 0 && scale > 0) level * 100 / scale else null),
      "charging" to (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL),
      "full" to (status == BatteryManager.BATTERY_STATUS_FULL),
    )
  }

  fun battery(): Map<String, Any?>? {
    lastBattery?.let { return it }
    val i = app.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null
    return batteryOf(i).also { lastBattery = it }
  }
}
