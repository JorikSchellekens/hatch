package dev.hatch.runtime

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Trace
import android.provider.Settings
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

class HatchRuntimeModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val watchers = HashMap<String, BundleWatcher>()
  private var themeWatcher: android.os.FileObserver? = null
  private var uiWatcher: android.os.FileObserver? = null

  private fun appIconUri(id: String, size: Int): String? =
    if (!HatchPaths.isValidId(id)) null else "file://" + AppIcon.pngFile(context, id, size).absolutePath

  /** For the synchronous appIcon (JS thread): never waits behind the icon worker, null then. */
  private fun appIconUriNow(id: String, size: Int): String? =
    if (!HatchPaths.isValidId(id)) null else AppIcon.pngFileNow(context, id, size)?.let { "file://" + it.absolutePath }

  override fun definition() = ModuleDefinition {
    Name("HatchRuntime")

    Events("onBundleChanged", "onReloadRequest", "onThemeChanged", "onUiChanged", "onBarRequest", "onSelfTest", "onAppVisible", "onOpenTarget", "onMemoryShort")

    // Only a trusted instance receives the scripting intents' reload events.
    OnCreate {
      if (!locked) {
        instance = WeakReference(this@HatchRuntimeModule)
        synchronized(trusted) { trusted.add(WeakReference(this@HatchRuntimeModule)) }
      }
      synchronized(everyone) { everyone.add(WeakReference(this@HatchRuntimeModule)) }
    }

    OnDestroy {
      synchronized(trusted) { trusted.removeAll { it.get() == null || it.get() === this@HatchRuntimeModule } }
      synchronized(everyone) { everyone.removeAll { it.get() == null || it.get() === this@HatchRuntimeModule } }
      watchers.values.forEach { it.stop() }
      watchers.clear()
      themeWatcher?.stopWatching()
      themeWatcher = null
      uiWatcher?.stopWatching()
      uiWatcher = null
    }

    /** /sdcard/Hatch/theme.json (DESIGN 10), or null when there is none. */
    Function("readTheme") {
      val f = File(HatchPaths.root, "theme.json")
      if (f.isFile) f.readText() else null
    }

    /** Watches theme.json; sends onThemeChanged (debounced) so every open app restyles. */
    Function("watchTheme") {
      if (themeWatcher == null) {
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        val fire = Runnable { sendEvent("onThemeChanged", mapOf("path" to "theme.json")) }
        HatchPaths.root.mkdirs()
        val observer = object : android.os.FileObserver(
          HatchPaths.root,
          android.os.FileObserver.CLOSE_WRITE or android.os.FileObserver.MOVED_TO or android.os.FileObserver.DELETE
        ) {
          override fun onEvent(event: Int, path: String?) {
            if (path == "theme.json") {
              handler.removeCallbacks(fire)
              handler.postDelayed(fire, 100)
            }
          }
        }
        observer.startWatching()
        themeWatcher = observer
      }
    }

    /** /sdcard/Hatch/apps/home/ui.json (SPEC 3.4: the bar and sheets look), or null. */
    Function("readUi") {
      val f = File(HatchPaths.appDir("home"), "ui.json")
      if (f.isFile) f.readText() else null
    }

    /** Watches home/ui.json; sends onUiChanged (debounced) so the bar and sheets restyle. */
    Function("watchUi") {
      if (uiWatcher == null) {
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        val fire = Runnable { sendEvent("onUiChanged", mapOf("path" to "apps/home/ui.json")) }
        val dir = HatchPaths.appDir("home")
        dir.mkdirs()
        val observer = object : android.os.FileObserver(
          dir,
          android.os.FileObserver.CLOSE_WRITE or android.os.FileObserver.MOVED_TO or android.os.FileObserver.DELETE
        ) {
          override fun onEvent(event: Int, path: String?) {
            if (path == "ui.json") {
              handler.removeCallbacks(fire)
              handler.postDelayed(fire, 100)
            }
          }
        }
        observer.startWatching()
        uiWatcher = observer
      }
    }

    Function("paths") {
      mapOf(
        "root" to HatchPaths.root.absolutePath,
        "apps" to HatchPaths.apps.absolutePath,
        "logs" to HatchPaths.logs.absolutePath
      )
    }

    Function("hasAllFilesAccess") {
      Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager()
    }

    /** The first minute stands on the phone's own wallpaper, as home does: Android draws it behind the window, nothing is read. */
    Function("showWallpaper") {
      hatchOnly()
      val act = appContext.currentActivity?.takeIf { it.javaClass.simpleName == "MainActivity" }
      act?.runOnUiThread {
        act.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER)
        act.window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT))
      }
    }

    Function("requestAllFilesAccess") {
      hatchOnly()
      val ctx = appContext.currentActivity ?: context
      val pkgUri = Uri.parse("package:" + ctx.packageName)
      val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, pkgUri)
      if (ctx !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        ctx.startActivity(intent)
      } catch (_: ActivityNotFoundException) {
        val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
        if (ctx !is android.app.Activity) fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(fallback)
      }
      if (ctx is android.app.Activity) backWhenAllowed(ctx)
    }

    /** Copies shipped mini-apps from APK assets into /sdcard/Hatch/apps, skipping ids that already exist. */
    AsyncFunction("installDefaults") {
      hatchOnly()
      DefaultApps.install(context)
    }

    AsyncFunction("listApps") {
      Trace.beginSection("Hatch/MiniAppInventory")
      try {
        // A received app sees only itself.
        val only = if (locked) (ownAppId() ?: "/") else null
        // One only being tried is not on this phone yet (design/SHARING.md), except to itself.
        val tried = if (only == null) ReceivedApps.trials(context).keys else emptySet()
        val dirs = HatchPaths.apps.listFiles()?.filter { it.isDirectory && HatchPaths.isValidId(it.name) && it.name !in tried && (only == null || it.name == only) } ?: emptyList()
        val iconStyle = AppIcon.style()
        dirs.sortedBy { it.name }.map { dir ->
          val id = dir.name
          val manifestFile = File(dir, "app.json")
          val manifest = if (manifestFile.isFile) manifestFile.readText() else null
          mapOf(
            "id" to id,
            "manifest" to manifest,
            "hasBundle" to File(dir, "dist/app.js").isFile,
            // From Hatch's own record, never app.json: the app can write that.
            "received" to ReceivedApps.isReceived(context, id),
            // The same manifest snapshot drives both the label and the icon stamp.
            "iconStamp" to AppIcon.specFromManifest(id, manifest, iconStyle).stamp.hashCode().toUInt().toString(16)
          )
        }
      } finally {
        Trace.endSection()
      }
    }

    AsyncFunction("readBundle") { id: String ->
      requireOwn(id)
      val f = HatchPaths.bundle(id)
      if (!f.isFile) throw CodedException("ERR_NO_BUNDLE", "No bundle at ${f.absolutePath}", null)
      Trace.beginSection("Hatch/ReadBundle")
      try {
        f.readText()
      } finally {
        Trace.endSection()
      }
    }

    Function("openApp") { id: String, name: String?, color: String? ->
      requireId(id)
      val ctx = appContext.currentActivity ?: context
      if (locked && id != ownAppId()) whenGranted(Grants.OPEN_APPS) { openMiniApp(ctx, id, name, color) }
      else openMiniApp(ctx, id, name, color)
    }

    /**
     * openApp with options: `bar: "typing"` opens the app's Hatch bar for
     * typing ("Change it"); `open` is an open target as JSON (a notification
     * tap: SPEC 6.6). Host only.
     */
    Function("openAppWith") { id: String, opts: Map<String, Any?>? ->
      requireId(id)
      hatchOnly()
      val ctx = appContext.currentActivity ?: context
      openMiniApp(ctx, id, opts?.get("name") as? String, opts?.get("color") as? String, opts?.get("bar") as? String, opts?.get("open") as? String)
    }

    Function("closeApp") { id: String ->
      requireOwn(id)
      MiniAppActivity.running[id]?.get()?.finishAndRemoveTask()
      Unit
    }

    // MiniAppHost's first screen is committed: the window may draw now
    // (MiniAppActivity holds its first draw so the open shows no half-built frames).
    Function("contentReady") { id: String ->
      requireOwn(id)
      android.os.Handler(android.os.Looper.getMainLooper()).post { MiniAppActivity.running[id]?.get()?.contentReady() }
      Unit
    }

    // The app's screen is gone to save memory (app/src/runtime/putAway.ts).
    Function("putAway") { id: String ->
      hatchOnly()
      android.os.Handler(android.os.Looper.getMainLooper()).post { MiniAppActivity.running[id]?.get()?.putAway() }
      Unit
    }

    // The app's window is resumed now (in front of the owner). A window started
    // behind another app (a first look opened while the owner was elsewhere) is not.
    Function("isInFront") { id: String ->
      hatchOnly()
      MiniAppActivity.inFront.contains(id)
    }

    Function("watchBundle") { id: String ->
      requireOwn(id)
      watchers.remove(id)?.stop()
      watchers[id] = BundleWatcher(id) { changed ->
        sendEvent("onBundleChanged", mapOf("appId" to changed))
      }.also { it.start() }
    }

    Function("unwatchBundle") { id: String ->
      watchers.remove(id)?.stop()
    }

    // Hatch's own files per app (<apps>/<id>/.hatch/<name>): usage.json, improve.json,
    // snaps/<commit>.jpg|.json (SPEC 4.4). Written here, not with expo-file-system's File:
    // its permission check refuses to create a new file on shared storage (it asks
    // File.canWrite(), which is false for a file that does not exist yet).
    Function("writeHatchFile") { id: String, name: String, content: String, base64: Boolean ->
      hatchOnly()
      val f = hatchFile(id, name)
      try {
        f.parentFile?.mkdirs()
        val tmp = File(f.parentFile, ".${f.name}.tmp")
        if (base64) tmp.writeBytes(android.util.Base64.decode(content, android.util.Base64.DEFAULT)) else tmp.writeText(content)
        if (!tmp.renameTo(f)) {
          f.delete()
          if (!tmp.renameTo(f)) throw java.io.IOException("could not rename into ${f.path}")
        }
        f.length()
      } catch (e: Exception) {
        android.util.Log.w("HatchFiles", "write ${f.path} failed", e)
        throw CodedException("ERR_HATCH_FILE", "Could not write ${f.path}: ${e.message}", e)
      }
    }

    Function("readHatchFile") { id: String, name: String ->
      hatchOnly()
      val f = hatchFile(id, name)
      if (f.isFile) f.readText() else null
    }

    Function("hatchFileExists") { id: String, name: String ->
      hatchOnly()
      hatchFile(id, name).isFile
    }

    Function("deleteHatchFile") { id: String, name: String ->
      hatchOnly()
      hatchFile(id, name).delete()
    }

    Function("appendLog") { id: String, line: String ->
      requireOwn(id)
      AppLog.append(id, line)
    }

    /** Android 12+ Material You palettes as hex, keyed like "accent1_600". Null below API 31. */
    Function("materialYouColors") {
      if (Build.VERSION.SDK_INT < 31) return@Function null
      val res = context.resources
      val out = HashMap<String, String>()
      for (pal in listOf("accent1", "accent2", "accent3", "neutral1", "neutral2")) {
        for (shade in listOf(0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000)) {
          val rid = res.getIdentifier("system_${pal}_$shade", "color", "android")
          if (rid != 0) out["${pal}_$shade"] = String.format("#%06X", 0xFFFFFF and context.getColor(rid))
        }
      }
      out
    }

    // ---- the engine (Termux + hatchd) ----
    // The engine can run anything (Claude with all tools): never for received apps (SPEC 13 "never the shell").
    Function("engineToken") { hatchOnly(); Engine.token(context) }
    // Generated app icon as a cached PNG file URI (the same icon Recents shows; for the grid).
    Function("appIcon") { id: String, size: Int -> appIconUriNow(id, size) }
    AsyncFunction("appIconAsync") Coroutine { id: String, size: Int ->
      withContext(iconDispatcher) {
        Trace.beginSection("Hatch/MiniAppIcon")
        try {
          appIconUri(id, size)
        } finally {
          Trace.endSection()
        }
      }
    }
    // Self-test (SPEC 4.4): off-screen run of a local app, see SelfTest.kt.
    AsyncFunction("selfTest") { appId: String, opts: Map<String, Any?>, promise: Promise ->
      hatchOnly()
      requireId(appId)
      // The test empties its folder first, so it must be inside the app's own .hatch/.
      val own = File(HatchPaths.appDir(appId), ".hatch").canonicalFile
      val asked = (opts["dir"] as? String)?.let { File(it).canonicalFile }
      val dir = if (asked != null && asked.path.startsWith(own.path + File.separator)) asked else File(own, "selftest")
      val taps = (opts["taps"] as? Number)?.toInt() ?: 6
      val timeout = (opts["timeoutMs"] as? Number)?.toLong() ?: 60_000L
      SelfTest.run(context, appId, dir, taps, timeout) { promise.resolve(it) }
    }
    Function("selfTestReady") { testId: String, json: String -> hatchOnly(); SelfTest.onReady(testId, json) }
    Function("selfTestEvent") { testId: String, json: String -> hatchOnly(); SelfTest.onEvent(testId, json) }
    Function("termuxStatus") { hatchOnly(); Engine.termuxStatus(context) }
    AsyncFunction("installEngineFiles") Coroutine { ->
      hatchOnly()
      withContext(Dispatchers.IO) { Engine.installFiles(context) }
    }
    AsyncFunction("requestRunCommandPermission") { promise: Promise ->
      hatchOnly()
      Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Engine.RUN_COMMAND_PERMISSION)
    }
    Function("startHatchd") { restart: Boolean -> hatchOnly(); Engine.startHatchd(context, restart) }
    Function("openTermux") { hatchOnly(); Engine.openTermux(appContext.currentActivity ?: context) }

    Function("launchApp") { pkg: String ->
      val intent = context.packageManager.getLaunchIntentForPackage(pkg) ?: return@Function false
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val ctx = context
      if (locked) whenGranted(Grants.OPEN_APPS) { ctx.startActivity(intent) } else ctx.startActivity(intent)
      true
    }

    Function("startIntent") { spec: Map<String, Any?> ->
      val intent = Intent()
      (spec["action"] as? String)?.let { intent.action = it }
      (spec["data"] as? String)?.let { intent.data = Uri.parse(it) }
      (spec["package"] as? String)?.let { intent.setPackage(it) }
      (spec["extras"] as? Map<*, *>)?.forEach { (k, v) ->
        val key = k as? String ?: return@forEach
        when (v) {
          is String -> intent.putExtra(key, v)
          is Boolean -> intent.putExtra(key, v)
          is Int -> intent.putExtra(key, v)
          is Double -> if (v % 1.0 == 0.0 && v <= Int.MAX_VALUE && v >= Int.MIN_VALUE) intent.putExtra(key, v.toInt()) else intent.putExtra(key, v)
          is Number -> intent.putExtra(key, v.toDouble())
        }
      }
      val ctx = appContext.currentActivity ?: context
      if (ctx !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (locked) whenGranted(Grants.START_INTENT) { ctx.startActivity(intent) } else ctx.startActivity(intent)
    }
  }

  /** Android's switch is on: Hatch comes back by itself, no Back to look for. */
  private fun backWhenAllowed(from: android.app.Activity) {
    val ops = from.getSystemService(android.app.AppOpsManager::class.java)
    val back = Intent(from, from.javaClass).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    ops.startWatchingMode("android:manage_external_storage", from.packageName, object : android.app.AppOpsManager.OnOpChangedListener {
      override fun onOpChanged(op: String?, pkg: String?) {
        if (!Environment.isExternalStorageManager()) return
        ops.stopWatchingMode(this)
        from.runOnUiThread { if (!from.isDestroyed) from.startActivity(back) }
      }
    })
  }

  // ---- grants (SPEC 13): this module is per React instance ----
  private val instanceId: String get() = Instances.idOf(appContext.reactContext)
  private val locked: Boolean get() = Instances.isLocked(instanceId)
  private fun ownAppId(): String? = Instances.appIdOf(instanceId)

  /** Engine and setup calls: never from a received app. */
  private fun hatchOnly() {
    if (locked) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot do that", null)
  }

  /** App-scoped calls: a received app may only name itself. */
  private fun requireOwn(id: String) {
    requireId(id)
    if (locked && id != ownAppId()) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people can only reach their own data", null)
  }

  /**
   * For calls that are synchronous in JS (openApp, launchApp, startIntent):
   * runs [action] now if allowed, else asks and runs it on the main thread
   * once the owner allows. A "No" drops it.
   */
  private fun whenGranted(capability: String, action: () -> Unit) {
    val id = instanceId
    if (Grants.isGranted(id, capability)) return action()
    Grants.checkGrantAsync(id, capability) { ok -> if (ok) action() }
  }

  /** <apps>/<id>/.hatch/<name>; name is one or two plain path parts (no "..", no absolute paths). */
  private fun hatchFile(id: String, name: String): File {
    requireId(id)
    if (!Regex("^[A-Za-z0-9_-][A-Za-z0-9._-]{0,80}(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,80})?$").matches(name) || name.contains("..")) {
      throw CodedException("ERR_BAD_NAME", "Not a valid Hatch file name: $name", null)
    }
    return File(File(HatchPaths.appDir(id), ".hatch"), name)
  }

  private fun requireId(id: String) {
    if (!HatchPaths.isValidId(id)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $id", null)
  }

  fun emitReload(id: String) = sendEvent("onReloadRequest", mapOf("appId" to id))

  companion object {
    // Icon batches must not hold up bundle reads or other native calls.
    private val iconDispatcher = Dispatchers.IO.limitedParallelism(1)
    var instance: WeakReference<HatchRuntimeModule>? = null
    /** Every trusted (non-received) instance: the shared one and home's. */
    private val trusted = ArrayList<WeakReference<HatchRuntimeModule>>()
    /** Every instance, received apps' too (open targets reach whichever runs the app). */
    private val everyone = ArrayList<WeakReference<HatchRuntimeModule>>()

    /** An open app was opened again for something (SPEC 6.6). JS filters by appId. */
    fun emitOpenTarget(appId: String, json: String) {
      val list = synchronized(everyone) { everyone.mapNotNull { it.get() } }
      for (m in list) {
        try {
          m.sendEvent("onOpenTarget", mapOf("appId" to appId, "json" to json))
        } catch (_: Exception) {
        }
      }
    }

    /** An open app was asked to open its Hatch bar (onNewIntent with the BAR extra). JS filters by appId. */
    fun emitBarRequest(appId: String, mode: String) {
      val list = synchronized(trusted) { trusted.mapNotNull { it.get() } }
      for (m in list) {
        try {
          m.sendEvent("onBarRequest", mapOf("appId" to appId, "mode" to mode))
        } catch (_: Exception) {
        }
      }
    }

    /** A mini-app's window came to the front or left it (usage sessions, SPEC 4.4). JS filters by appId. */
    fun emitAppVisible(appId: String, visible: Boolean) {
      val list = synchronized(trusted) { trusted.mapNotNull { it.get() } }
      for (m in list) {
        try {
          m.sendEvent("onAppVisible", mapOf("appId" to appId, "visible" to visible))
        } catch (_: Exception) {
        }
      }
    }

    /** Memory is short: the host puts away the hidden apps that can be (putAway.ts). */
    fun emitMemoryShort(all: Boolean) {
      val list = synchronized(trusted) { trusted.mapNotNull { it.get() } }
      for (m in list) runCatching { m.sendEvent("onMemoryShort", mapOf("all" to all)) }
    }

    /** Self-test: tells the test surface (JS filters by testId) to remount from fresh data. */
    fun emitSelfTest(testId: String, action: String) {
      val list = synchronized(trusted) { trusted.mapNotNull { it.get() } }
      for (m in list) {
        try {
          m.sendEvent("onSelfTest", mapOf("testId" to testId, "action" to action))
        } catch (_: Exception) {
        }
      }
    }

    fun openMiniApp(ctx: Context, id: String, name: String?, color: String?, bar: String? = null, open: String? = null) {
      var n = name
      var c = color
      if (n == null || c == null) {
        try {
          val json = JSONObject(File(HatchPaths.appDir(id), "app.json").readText())
          if (n == null) n = json.optString("name").ifEmpty { null }
          if (c == null) c = json.optString("color").ifEmpty { null }
        } catch (_: Exception) {
        }
      }
      val intent = MiniAppActivity.intentFor(ctx, id, n, c, bar)
      if (open != null) MiniAppActivity.putOpen(intent, open)
      if (ctx !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
    }
  }
}
