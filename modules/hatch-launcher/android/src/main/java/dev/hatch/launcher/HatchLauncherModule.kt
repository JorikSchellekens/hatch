package dev.hatch.launcher

import android.app.Application
import android.app.ActivityOptions
import android.app.Activity
import android.app.WallpaperManager
import android.app.role.RoleManager
import android.app.usage.UsageStatsManager
import android.app.AppOpsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.LauncherApps
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Process
import android.os.Trace
import android.os.UserManager
import android.provider.Settings
import android.speech.RecognizerIntent
import android.util.Log
import android.view.View
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * HatchLauncher: everything the home screen needs from Android (SPEC 3.1,
 * LAUNCHER_FEATURES "Native items"). One instance per React instance; shared
 * state and events live in [Launcher]. JS facade: modules/hatch-launcher/index.ts.
 */
class HatchLauncherModule : Module() {
  private var copySpeech: Promise? = null
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private fun copyHome(): HomeActivity =
    appContext.currentActivity as? HomeActivity
      ?: throw CodedException("ERR_APP_COPY_HOME", "Open app copies from Hatch home.", null)

  /** One-time note the person accepted before their first copy (review fix 6), kept on this phone only. */
  private fun copyPrefs() = context.getSharedPreferences("hatch_app_copies", Context.MODE_PRIVATE)
  private fun acknowledged(pkg: String) =
    copyPrefs().contains(ACK_PREFIX + pkg) || ApkCopies.records(context).any { it.original == pkg || it.copyId == pkg }

  private fun copier(promise: Promise, op: String, args: Bundle, result: (Bundle) -> Any?) {
    ApkCopyClient.call(context, op, args) { reply ->
      val error = reply.getString("error")
      if (error != null) promise.reject("ERR_APP_COPY", error, null)
      else try {
        promise.resolve(result(reply))
      } catch (e: Exception) {
        promise.reject("ERR_APP_COPY", e.message ?: "Couldn't finish that.", e)
      }
    }
  }

  fun emit(name: String, body: Map<String, Any?>) = sendEvent(name, body)

  override fun definition() = ModuleDefinition {
    Name("HatchLauncher")

    Events(
      "onAppsChanged", "onShortcutsChanged", "onNotificationCounts", "onMediaChanged", "onColorsChanged",
      "onHomePressed", "onHomeBack", "onHomeShown", "onHomeHidden", "onHomeGone", "onPinRequest", "onAlarmChanged", "onBatteryChanged",
      "onWidgetsRestored", "onAppCopyInstall", "onBubbleUndo", "onBubbleFront",
    )

    OnCreate {
      Launcher.init(context)
      Launcher.register(this@HatchLauncherModule)
    }

    OnDestroy { Launcher.unregister(this@HatchLauncherModule) }

    OnActivityResult { activity, payload ->
      Widgets.onActivityResult(activity, payload.requestCode, payload.resultCode)
      if (payload.requestCode == APP_COPY_SPEECH) {
        val pending = copySpeech
        copySpeech = null
        val text = if (payload.resultCode == Activity.RESULT_OK) {
          payload.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        } else null
        pending?.resolve(text)
      }
    }

    // ---- apps ---------------------------------------------------------
    AsyncFunction("listApps") { opts: Map<String, Any?>? -> Launcher.listApps(all = opts?.get("all") == true) }

    // ---- app copies (ApkCopies; the work runs in ApkCopyService's process) ----
    // Each step resolves later from the copier's reply, so a decode or build that takes
    // minutes never holds Expo's queue for listApps or icons.
    // The "starts fresh" note: once per app, before its first copy, until the person accepts it
    // (per app, not once per phone: build 264 never showed it, a one-time flag from build 260 had
    // already been set). An app that has a copy already is past its first copy.
    Function("appCopyAcknowledged") { pkg: String -> acknowledged(pkg) }
    Function("acknowledgeAppCopy") { pkg: String -> copyPrefs().edit().putLong(ACK_PREFIX + pkg, System.currentTimeMillis()).apply() }
    AsyncFunction("beginAppCopy") { pkg: String, user: Double?, request: String, promise: Promise ->
      if (!acknowledged(pkg)) {
        promise.reject("ERR_APP_COPY_ACK", "Read and accept the note about copies first.", null)
        return@AsyncFunction
      }
      copier(promise, "begin", Bundle().apply {
        putString("original", pkg)
        user?.let { putDouble("serial", it) }
        putString("request", request)
      }) { it.getString("result") }
    }
    // Why Hatch won't change this app (CopyGuard), or null: asked when the menu opens, before anyone types.
    AsyncFunction("appCopyRefusal") Coroutine { pkg: String ->
      withContext(Dispatchers.IO) { runCatching { ApkCopies.refusal(context, pkg) }.getOrNull() }
    }
    AsyncFunction("discardAppCopy") { id: String, promise: Promise ->
      copier(promise, "discard", Bundle().apply { putString("id", id) }) { null }
    }
    AsyncFunction("buildAppCopy") { id: String, accept: String?, promise: Promise ->
      copier(promise, "build", Bundle().apply { putString("id", id); putString("accept", accept) }) { r ->
        val changes = r.getStringArrayList("changes")
        if (changes != null) mapOf("ready" to false, "changes" to changes, "fingerprint" to r.getString("fingerprint"))
        else mapOf("ready" to true)
      }
    }
    AsyncFunction("installAppCopy") { pkg: String, request: String?, commit: String?, promise: Promise ->
      val label = runCatching { context.packageManager.let { pm -> pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() } }.getOrDefault("")
      copier(promise, "install", Bundle().apply {
        putString("original", pkg)
        putString("label", label)
        request?.let { putString("request", it) }
        commit?.let { putString("commit", it) }
      }) { null }
    }
    // Undo of the last change: stages the version before it. False: the first change (go back to the original instead).
    AsyncFunction("undoAppCopy") { pkg: String, promise: Promise ->
      copier(promise, "undo", Bundle().apply { putString("original", pkg) }) { it.getBoolean("result") }
    }
    // Android's answers to installs not taken yet (CopyInstallResults), oldest first.
    Function("takeAppCopyResults") { CopyInstallResults.take(context).map(CopyInstallResults::toMap) }
    // Home is in front (an installed change may open the app at once).
    // Read by test builds only (app/src/engine/testState.ts). Only adb can set a debug property.
    Function("testState") {
      runCatching { Class.forName("android.os.SystemProperties").getMethod("get", String::class.java).invoke(null, "debug.hatch.state") as? String }.getOrNull().orEmpty()
    }

    Function("homeInFront") { HomeActivity.inFront }
    AsyncFunction("revertAppCopy") { pkg: String, promise: Promise ->
      copier(promise, "revert", Bundle().apply { putString("original", pkg) }) { r ->
        Launcher.copiesChanged(listOf(pkg, r.getString("result").orEmpty()))
        r.getString("result")
      }
    }
    AsyncFunction("redoAppCopy") { pkg: String, promise: Promise ->
      copier(promise, "redo", Bundle().apply { putString("original", pkg) }) { it.getStringArrayList("requests")?.toList() ?: emptyList<String>() }
    }
    // ---- the Hatch bubble (Bubble.kt; the sheet is BubbleSheetActivity) ----
    Function("bubbleStatus") { Bubble.status() }
    Function("setBubbleOn") { on: Boolean ->
      Bubble.setOn(on)
      Bubble.status()
    }
    Function("setBubbleHidden") { pkg: String, hidden: Boolean -> Bubble.setHidden(pkg, hidden) }
    Function("showBubbleEverywhere") { Bubble.showEverywhere() }
    Function("openOverlaySettings") { Bubble.openOverlaySettings(context) }
    Function("bubbleTurn") { pkg: String, phase: String, requestId: String?, undo: Boolean -> Bubble.setTurn(pkg, phase, requestId, undo) }
    Function("bubbleLook") { look: Map<String, Any?> -> Bubble.setLook(look) }
    Function("closeBubbleSheet") { BubbleSheetActivity.close() }
    AsyncFunction("dictateAppCopy") { promise: Promise ->
      val activity = copyHome()
      if (copySpeech != null) {
        promise.reject("ERR_APP_COPY_SPEECH", "Voice input is already open.", null)
        return@AsyncFunction
      }
      copySpeech = promise
      try {
        activity.startActivityForResult(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }, APP_COPY_SPEECH)
      } catch (e: Exception) {
        copySpeech = null
        promise.reject("ERR_APP_COPY_SPEECH", "Voice input is unavailable.", e)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("icon") Coroutine { pkg: String, opts: Map<String, Any?>? ->
      withContext(iconDispatcher) {
        Trace.beginSection("Hatch/AndroidIcon")
        try {
          // An active copy shows the original's icon (CopyCatalog), while the original is installed.
          val shown = ApkCopies.catalog(context)[pkg]?.takeIf { it.active && Launcher.isInstalled(it.original) }?.original ?: pkg
          IconCache.appIcon(context, shown, opts?.get("activity") as? String, Launcher.userFor(opts?.get("user") as? Number), iconOptions(opts))
        } finally {
          Trace.endSection()
        }
      }
    }

    AsyncFunction("clearIconCache") Coroutine { ->
      withContext(iconDispatcher) { IconCache.clear(context) }
    }

    Function("launch") { pkg: String, opts: Map<String, Any?>? ->
      val la = context.getSystemService(LauncherApps::class.java)
      val user = Launcher.userFor(opts?.get("user") as? Number)
      val activity = opts?.get("activity") as? String
      val info = la.getActivityList(pkg, user).let { l -> l.firstOrNull { activity == null || it.componentName.className == activity } ?: l.firstOrNull() }
        ?: return@Function false
      val (bounds, options) = transition(opts?.get("rect"))
      try {
        la.startMainActivity(info.componentName, user, bounds, options)
        Launcher.launched(pkg)
        true
      } catch (e: Exception) {
        Log.w(TAG, "launch $pkg failed", e)
        false
      }
    }

    /** Opens a mini-app from its icon, with the same grow-from-icon transition. */
    Function("launchMiniApp") { id: String, opts: Map<String, Any?>? ->
      requireId(id)
      val ctx = appContext.currentActivity ?: context
      val intent = Intent().apply {
        setClassName(context.packageName, "dev.hatch.runtime.MiniAppActivity")
        data = Uri.parse("hatch://app/$id")
        action = Intent.ACTION_VIEW
        putExtra("dev.hatch.extra.NAME", opts?.get("name") as? String ?: id)
        putExtra("dev.hatch.extra.COLOR", opts?.get("color") as? String)
        // "Change it" from the home menu: the app's Hatch bar opens in typing mode.
        (opts?.get("bar") as? String)?.let {
          putExtra("dev.hatch.extra.BAR", it)
          // A relaunch from Recents later replays this intent: the bar ignores a stale request.
          putExtra("dev.hatch.extra.BAR_AT", System.currentTimeMillis())
        }
        addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
        if (ctx !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      // Mini-apps grow out of their icon with a clip reveal (INTERACTION 4.8 step 4); reveal "scale" keeps the old look.
      val clip = (opts?.get("reveal") as? String ?: "clip") == "clip"
      val (_, options) = transition(opts?.get("rect"), clip)
      ctx.startActivity(intent, options)
      Launcher.launched("hatch:$id")
      true
    }

    AsyncFunction("shortcuts") { pkg: String, opts: Map<String, Any?>? ->
      val la = context.getSystemService(LauncherApps::class.java)
      if (!la.hasShortcutHostPermission()) return@AsyncFunction emptyList<Map<String, Any?>>()
      val user = Launcher.userFor(opts?.get("user") as? Number)
      val q = LauncherApps.ShortcutQuery().setPackage(pkg).setQueryFlags(
        LauncherApps.ShortcutQuery.FLAG_MATCH_DYNAMIC or LauncherApps.ShortcutQuery.FLAG_MATCH_MANIFEST or LauncherApps.ShortcutQuery.FLAG_MATCH_PINNED
      )
      val list = try {
        la.getShortcuts(q, user) ?: emptyList()
      } catch (e: Exception) {
        Log.w(TAG, "shortcuts $pkg failed", e)
        emptyList()
      }
      val o = iconOptions(opts)
      list.filter { it.isEnabled && (it.isDynamic || it.isDeclaredInManifest || it.isPinned) }
        .sortedWith(compareBy({ !it.isDeclaredInManifest }, { it.rank }))
        .take(8)
        .map { s ->
          mapOf(
            "id" to s.id,
            "package" to s.`package`,
            "shortLabel" to s.shortLabel?.toString(),
            "longLabel" to s.longLabel?.toString(),
            "pinned" to s.isPinned,
            "user" to Launcher.userSerial(s.userHandle),
            "icon" to IconCache.shortcutIcon(context, s, o),
          )
        }
    }

    // What apps offer the home screen, by name: chats, playlists, "New note". The ones an app put there
    // for this person come before the ones it has for everybody.
    AsyncFunction("findShortcuts") { text: String, max: Int, opts: Map<String, Any?>? ->
      val la = context.getSystemService(LauncherApps::class.java)
      val said = text.trim().lowercase()
      if (said.isEmpty() || !la.hasShortcutHostPermission()) return@AsyncFunction emptyList<Map<String, Any?>>()
      val q = LauncherApps.ShortcutQuery().setQueryFlags(
        LauncherApps.ShortcutQuery.FLAG_MATCH_DYNAMIC or LauncherApps.ShortcutQuery.FLAG_MATCH_MANIFEST or LauncherApps.ShortcutQuery.FLAG_MATCH_PINNED
      )
      val all = try {
        la.getShortcuts(q, android.os.Process.myUserHandle()) ?: emptyList()
      } catch (e: Exception) {
        Log.w(TAG, "findShortcuts failed", e)
        emptyList()
      }
      val o = iconOptions(opts)
      val pm = context.packageManager
      all.filter { it.isEnabled && it.`package` != context.packageName }
        .mapNotNull { s ->
          val label = listOf(s.shortLabel, s.longLabel).firstNotNullOfOrNull { l -> l?.toString()?.trim()?.ifEmpty { null } } ?: return@mapNotNull null
          val words = label.lowercase().split(' ')
          val at = words.indices.firstOrNull { i -> words.drop(i).joinToString(" ").startsWith(said) } ?: return@mapNotNull null
          Triple(s, label, at)
        }
        .sortedWith(compareBy({ it.first.isDeclaredInManifest }, { it.third > 0 }, { it.first.rank }))
        .distinctBy { it.first.`package` to it.second }
        .take(max)
        .map { (s, label, _) ->
          val app = try { pm.getApplicationLabel(pm.getApplicationInfo(s.`package`, 0)).toString() } catch (_: Exception) { "" }
          mapOf("package" to s.`package`, "id" to s.id, "user" to Launcher.userSerial(s.userHandle), "label" to label, "app" to app, "icon" to IconCache.shortcutIcon(context, s, o))
        }
    }

    Function("launchShortcut") { pkg: String, id: String, opts: Map<String, Any?>? ->
      val la = context.getSystemService(LauncherApps::class.java)
      val (bounds, options) = transition(opts?.get("rect"))
      try {
        la.startShortcut(pkg, id, bounds, options, Launcher.userFor(opts?.get("user") as? Number))
        true
      } catch (e: Exception) {
        Log.w(TAG, "shortcut $pkg/$id failed", e)
        false
      }
    }

    /** Pins (or unpins) a shortcut so it survives app updates while it is on the home screen. */
    Function("pinShortcut") { pkg: String, id: String, pinned: Boolean, userSerial: Double? ->
      val la = context.getSystemService(LauncherApps::class.java)
      if (!la.hasShortcutHostPermission()) return@Function false
      val user = Launcher.userFor(userSerial)
      val q = LauncherApps.ShortcutQuery().setPackage(pkg).setQueryFlags(LauncherApps.ShortcutQuery.FLAG_MATCH_PINNED)
      val ids = (la.getShortcuts(q, user) ?: emptyList()).map { it.id }.toMutableSet()
      if (pinned) ids.add(id) else ids.remove(id)
      la.pinShortcuts(pkg, ids.toList(), user)
      true
    }

    Function("appInfo") { pkg: String, opts: Map<String, Any?>? ->
      val la = context.getSystemService(LauncherApps::class.java)
      val user = Launcher.userFor(opts?.get("user") as? Number)
      val activity = (opts?.get("activity") as? String) ?: la.getActivityList(pkg, user).firstOrNull()?.componentName?.className
      if (activity == null) return@Function false
      val (bounds, options) = transition(opts?.get("rect"))
      la.startAppDetailsActivity(ComponentName(pkg, activity), user, bounds, options)
      true
    }

    Function("uninstall") { pkg: String, userSerial: Double? ->
      val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$pkg")).apply {
        putExtra("android.intent.extra.USER", Launcher.userFor(userSerial))
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      true
    }

    // ---- profiles and usage --------------------------------------------
    Function("profiles") {
      val um = context.getSystemService(UserManager::class.java)
      val me = Process.myUserHandle()
      context.getSystemService(LauncherApps::class.java).profiles.map {
        mapOf("user" to Launcher.userSerial(it), "work" to (it != me), "paused" to (it != me && um.isQuietModeEnabled(it)))
      }
    }

    Function("setProfilePaused") { userSerial: Double, paused: Boolean ->
      val user = Launcher.userFor(userSerial)
      if (user == Process.myUserHandle()) return@Function false
      try {
        context.getSystemService(UserManager::class.java).requestQuietModeEnabled(paused, user)
      } catch (e: Exception) {
        Log.w(TAG, "quiet mode failed", e)
        false
      }
    }

    Function("hasUsageAccess") { hasUsageAccess() }

    Function("openUsageAccess") { open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) }

    /** Apps used in the last `days` days, most recent first: for the suggestions row. */
    AsyncFunction("recentUsage") { days: Int ->
      if (!hasUsageAccess()) return@AsyncFunction emptyList<Map<String, Any?>>()
      val usm = context.getSystemService(UsageStatsManager::class.java)
      val now = System.currentTimeMillis()
      val stats = usm.queryAndAggregateUsageStats(now - days.coerceIn(1, 30) * 86_400_000L, now)
      stats.values.filter { it.totalTimeInForeground > 0 }
        .sortedByDescending { it.lastTimeUsed }
        .take(50)
        .map { mapOf("package" to it.packageName, "lastUsed" to it.lastTimeUsed.toDouble(), "totalMs" to it.totalTimeInForeground.toDouble()) }
    }

    // ---- icon packs ----------------------------------------------------
    AsyncFunction("iconPacks") { IconPacks.list(context) }
    AsyncFunction("iconPackIcons") { pack: String -> IconPacks.icons(context, pack) }
    AsyncFunction("iconPackDrawable") { pack: String, name: String, size: Int -> IconCache.packDrawable(context, pack, name, size) }

    // ---- widgets -------------------------------------------------------
    AsyncFunction("widgetProviders") { Widgets.providers(context) }
    AsyncFunction("widgetPreview") { provider: String, userSerial: Double?, maxSize: Int ->
      Widgets.preview(context, provider, userSerial, maxSize)
    }
    AsyncFunction("addWidget") { provider: String, userSerial: Double?, promise: Promise ->
      Widgets.add(appContext.currentActivity, context, provider, userSerial, promise)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("removeWidget") { id: Int -> Widgets.remove(context, id) }.runOnQueue(Queues.MAIN)
    Function("reconfigureWidget") { id: Int -> Widgets.reconfigure(appContext.currentActivity, context, id) }
    Function("widgetInfo") { id: Int -> Widgets.info(context, id) }
    Function("widgetIds") { Widgets.allocatedIds(context) }
    Function("takeRestoredWidgetIds") { WidgetsRestoredReceiver.take(context) }
    Function("takePinRequests") { Launcher.takePins() }

    View(HatchWidgetView::class) {
      Prop("widgetId") { view: HatchWidgetView, id: Int -> view.setWidgetId(id) }
      Prop("cornerRadius") { view: HatchWidgetView, r: Float? -> view.setCornerRadius(r ?: 0f) }
    }

    // ---- notifications and media ---------------------------------------
    Function("hasNotificationAccess") { HatchNotificationListener.hasAccess(context) }
    Function("notificationCounts") { HatchNotificationListener.counts }
    Function("openNotificationAccess") {
      val me = ComponentName(context, HatchNotificationListener::class.java)
      val detail = if (Build.VERSION.SDK_INT >= 30) {
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, me.flattenToString())
      } else null
      (detail != null && open(detail)) || open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }
    /** Hatch's own App info: where "Allow restricted settings" lives on Android 13+. */
    Function("openHatchAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    }
    Function("media") { HatchNotificationListener.media }
    Function("openMedia") { HatchNotificationListener.openMedia(context) }
    Function("mediaPlayPause") { HatchNotificationListener.playPause() }

    // ---- wallpaper and colours -----------------------------------------
    Function("wallpaperColors") { Launcher.colors(context) }
    AsyncFunction("setWallpaperOffsets") { x: Float, xStep: Float ->
      val view = HomeActivity.current?.get()?.window?.decorView ?: return@AsyncFunction false
      val token = view.windowToken ?: return@AsyncFunction false
      val wm = WallpaperManager.getInstance(context)
      wm.setWallpaperOffsetSteps(xStep, 1f)
      wm.setWallpaperOffsets(token, x.coerceIn(0f, 1f), 0.5f)
      true
    }.runOnQueue(Queues.MAIN)
    // The still wallpaper for the bar's glass, or why there is none (Wallpaper.kt).
    Function("wallpaperId") { Wallpaper.id(context) }
    AsyncFunction("wallpaperPicture") { maxHeight: Int -> Wallpaper.picture(context, maxHeight) }
    Function("openWallpaperPicker") {
      open(Intent.createChooser(Intent(Intent.ACTION_SET_WALLPAPER), null))
    }

    // ---- system ---------------------------------------------------------
    Function("isDefaultHome") { isDefaultHome() }
    /**
     * The Hatch icon (MainActivity) shows the home screen itself, never a second
     * app list (owner, 2026-12-06: "why are there two?"). Opens HomeActivity and
     * closes MainActivity. HomeActivity treats it as Home pressed (first page,
     * drawer closed). False when the screen in front is not MainActivity, or was
     * started for something else (dev.hatch.OPEN/RELOAD carry an id).
     */
    AsyncFunction("showHome") {
      val act = appContext.currentActivity ?: return@AsyncFunction false
      if (act.javaClass.simpleName != "MainActivity") return@AsyncFunction false
      if (act.intent?.getStringExtra("id") != null) return@AsyncFunction false
      val home = Intent(Intent.ACTION_MAIN)
        .addCategory(Intent.CATEGORY_HOME)
        .setClassName(context, HomeActivity::class.java.name)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        act.startActivity(home)
      } catch (e: Exception) {
        Log.w(TAG, "could not show home", e)
        return@AsyncFunction false
      }
      act.finish()
      true
    }.runOnQueue(Queues.MAIN)
    Function("openHomePicker") {
      val act = appContext.currentActivity
      (context.applicationContext as? Application)?.let { HomeHost.warm(it) }
      val rm = context.getSystemService(RoleManager::class.java)
      if (act != null && rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME) && !rm.isRoleHeld(RoleManager.ROLE_HOME)) {
        try {
          act.startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_HOME), REQ_HOME_ROLE)
          return@Function true
        } catch (e: Exception) {
          Log.w(TAG, "role request failed", e)
        }
      }
      open(Intent(Settings.ACTION_HOME_SETTINGS))
    }
    Function("expandNotifications") { expandStatusBar("expandNotificationsPanel", android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS) }
    Function("expandQuickSettings") { expandStatusBar("expandSettingsPanel", android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS) }
    Function("lockScreen") { HatchAccessibilityService.lockScreen() }
    Function("hasAccessibility") { HatchAccessibilityService.isEnabled(context) }
    Function("openAccessibilitySettings") { open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
    Function("openSettings") { action: String? -> open(Intent(action ?: Settings.ACTION_SETTINGS)) }
    Function("nextAlarm") { Launcher.nextAlarm() }
    Function("battery") { Launcher.battery() }

    // ---- home instance and safe mode (SPEC 3.3) ---------------------------
    Function("homeCrashState") {
      val s = SafeState.state(context)
      mapOf("recent" to s.recentCount, "safe" to s.safe, "lastError" to s.lastError)
    }
    Function("recordHomeCrash") { error: String? ->
      val s = SafeState.recordCrash(context, error)
      mapOf("recent" to s.recentCount, "safe" to s.safe, "lastError" to s.lastError)
    }
    Function("clearHomeCrashes") { SafeState.clear(context) }
    // For the "home first full frame N ms" log line: ms since this process started.
    Function("sinceProcessStart") { android.os.SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() }
    Function("restartHome") { HomeHost.reload("restart") }
    Function("homeInstance") { if (HomeHost.current() != null) "separate" else "shared" }
    Function("setHomeInstanceSeparate") { separate: Boolean -> SafeState.setSeparateInstance(context, separate) }
    /** Reset home: the shipped default comes back from the APK; .hatch (session, chat) is kept. */
    AsyncFunction("resetHome") { resetHome() }
    // ---- the rescue (SPEC 3.3, the protected core) --------------------------
    /** Opens the rescue screen (RescueActivity), in its own task. */
    Function("openRescue") {
      try {
        context.startActivity(RescueActivity.intent(context))
        true
      } catch (e: Exception) {
        Log.w(TAG, "could not open the rescue", e)
        false
      }
    }
    Function("closeRescue") { RescueActivity.close() }
    /** True once the owner put "Hatch rescue" in Quick Settings (the tile reports it). */
    Function("rescueTileAdded") { RescueTileService.isAdded(context) }
    /**
     * Asks Android to add the rescue tile to Quick Settings (Android 13+, the
     * system's own prompt). Resolves true when it is there; false when it was
     * declined, or on older Android, where the owner adds it by editing the tiles.
     */
    AsyncFunction("addRescueTile") { promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        promise.resolve(false)
        return@AsyncFunction
      }
      val sbm = context.getSystemService(android.app.StatusBarManager::class.java)
      if (sbm == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      try {
        sbm.requestAddTileService(
          ComponentName(context, RescueTileService::class.java),
          context.getString(R.string.hatch_rescue_tile),
          android.graphics.drawable.Icon.createWithResource(context, R.drawable.hatch_rescue_tile),
          context.mainExecutor,
        ) { result ->
          promise.resolve(
            result == android.app.StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED ||
              result == android.app.StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED
          )
        }
      } catch (e: Exception) {
        Log.w(TAG, "could not ask to add the rescue tile", e)
        promise.resolve(false)
      }
    }
    /**
     * The rescue's "Reset the look" when the engine cannot be reached: theme.json
     * with no overrides (atomic). Not in the look's history; the engine's resetTheme is.
     */
    AsyncFunction("resetTheme") {
      val f = File(Environment.getExternalStorageDirectory(), "Hatch/theme.json")
      if (!f.exists()) return@AsyncFunction true
      val tmp = File(f.parentFile, ".theme.json.rescue")
      tmp.writeText("{}\n")
      if (!tmp.renameTo(f)) {
        f.writeText("{}\n")
        tmp.delete()
      }
      true
    }
    /** layout.json and other files of the home app (apps/home/<name>, no folders). Null if missing. */
    AsyncFunction("readHomeFile") { name: String ->
      val f = homeFile(name)
      if (f.isFile) f.readText() else null
    }
    AsyncFunction("writeHomeFile") { name: String, text: String ->
      val f = homeFile(name)
      f.parentFile?.mkdirs()
      val tmp = File(f.parentFile, ".$name.tmp")
      tmp.writeText(text)
      if (!tmp.renameTo(f)) {
        f.writeText(text)
        tmp.delete()
      }
      true
    }
    AsyncFunction("deleteMiniApp") { id: String ->
      requireId(id)
      if (id == "home") throw CodedException("ERR_HOME", "The home screen cannot be deleted", null)
      File(appsDir(), id).deleteRecursively()
    }
  }

  private fun requireId(id: String) {
    if (!Regex("^[a-z0-9][a-z0-9._-]{0,63}$").matches(id)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $id", null)
  }

  private fun homeFile(name: String): File {
    if (!Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$").matches(name)) throw CodedException("ERR_BAD_NAME", "Not a valid file name: $name", null)
    return File(File(appsDir(), "home"), name)
  }

  private fun appsDir() = File(Environment.getExternalStorageDirectory(), "Hatch/apps")

  private fun resetHome(): Boolean {
    val dest = File(appsDir(), "home")
    dest.mkdirs()
    dest.listFiles()?.forEach { if (it.name != ".hatch") it.deleteRecursively() }
    // The built-in app update (hatchd defaults.mjs) re-reads what is here now.
    File(dest, ".hatch/default.json").delete()
    copyAssets("apps-default/home", dest)
    SafeState.clear(context)
    return File(dest, "dist/app.js").isFile
  }

  private fun copyAssets(path: String, dest: File) {
    val am = context.assets
    val children = am.list(path) ?: emptyArray()
    if (children.isEmpty()) {
      dest.parentFile?.mkdirs()
      am.open(path).use { input -> dest.outputStream().use { input.copyTo(it) } }
      return
    }
    dest.mkdirs()
    for (c in children) copyAssets("$path/$c", File(dest, c))
  }

  private fun iconOptions(opts: Map<String, Any?>?): IconCache.Options {
    val d = context.resources.displayMetrics.density
    val sizeDp = (opts?.get("size") as? Number)?.toFloat() ?: 56f
    val themed = opts?.get("themed") as? Map<*, *>
    return IconCache.Options(
      size = (sizeDp * d).toInt().coerceIn(16, 512),
      shape = (opts?.get("shape") as? String) ?: "system",
      themedBg = (themed?.get("background") as? String)?.let(::parseColor),
      themedFg = (themed?.get("foreground") as? String)?.let(::parseColor),
      pack = opts?.get("pack") as? String,
      wrapLegacy = (opts?.get("wrapLegacy") as? Boolean) ?: true,
    )
  }

  private fun parseColor(s: String): Int? = try {
    Color.parseColor(s)
  } catch (_: Exception) {
    null
  }

  /**
   * The best open animation a third-party launcher has: scale up from the
   * icon's bounds (Quickstep's window morph needs system permissions).
   * `rect` is in dp, window coordinates (measureInWindow).
   */
  private fun transition(rect: Any?, clip: Boolean = false): Pair<Rect?, android.os.Bundle?> {
    val r = rect as? Map<*, *> ?: return Pair(null, null)
    val d = context.resources.displayMetrics.density
    val x = ((r["x"] as? Number)?.toFloat() ?: return Pair(null, null)) * d
    val y = ((r["y"] as? Number)?.toFloat() ?: 0f) * d
    val w = ((r["width"] as? Number)?.toFloat() ?: 0f) * d
    val h = ((r["height"] as? Number)?.toFloat() ?: 0f) * d
    val source: View? = HomeActivity.current?.get()?.window?.decorView ?: appContext.currentActivity?.window?.decorView
    val loc = IntArray(2)
    source?.getLocationOnScreen(loc)
    val bounds = Rect((loc[0] + x).toInt(), (loc[1] + y).toInt(), (loc[0] + x + w).toInt(), (loc[1] + y + h).toInt())
    val opts = source?.let {
      if (clip) ActivityOptions.makeClipRevealAnimation(it, x.toInt(), y.toInt(), w.toInt().coerceAtLeast(1), h.toInt().coerceAtLeast(1))
      else ActivityOptions.makeScaleUpAnimation(it, x.toInt(), y.toInt(), w.toInt().coerceAtLeast(1), h.toInt().coerceAtLeast(1))
    }
    return Pair(bounds, opts?.toBundle())
  }

  private fun open(intent: Intent): Boolean {
    val act = appContext.currentActivity
    if (act == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return try {
      (act ?: context).startActivity(intent)
      true
    } catch (e: Exception) {
      Log.w(TAG, "could not open ${intent.action}", e)
      false
    }
  }

  private fun isDefaultHome(): Boolean {
    val rm = context.getSystemService(RoleManager::class.java)
    if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME)) return rm.isRoleHeld(RoleManager.ROLE_HOME)
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    return context.packageManager.resolveActivity(home, 0)?.activityInfo?.packageName == context.packageName
  }

  private fun hasUsageAccess(): Boolean {
    val ops = context.getSystemService(AppOpsManager::class.java)
    val mode = if (Build.VERSION.SDK_INT >= 29) {
      ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    } else {
      @Suppress("DEPRECATION")
      ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }

  /**
   * Swipe down: StatusBarManager.expandNotificationsPanel by reflection
   * (hidden API, EXPAND_STATUS_BAR), falling back to the accessibility
   * service's global action when the reflection is blocked.
   */
  private fun expandStatusBar(method: String, globalAction: Int): Boolean {
    try {
      @Suppress("WrongConstant")
      val sbm = context.getSystemService("statusbar")
      if (sbm != null) {
        sbm.javaClass.getMethod(method).invoke(sbm)
        return true
      }
    } catch (e: Throwable) {
      Log.w(TAG, "$method by reflection failed", e)
    }
    return HatchAccessibilityService.perform(globalAction)
  }

  companion object {
    private const val TAG = "HatchLauncher"
    private const val APP_COPY_SPEECH = 0x4811
    private const val ACK_PREFIX = "acknowledged:"
    private val iconDispatcher = Dispatchers.IO.limitedParallelism(1)
    const val REQ_HOME_ROLE = 0x4810
  }
}
