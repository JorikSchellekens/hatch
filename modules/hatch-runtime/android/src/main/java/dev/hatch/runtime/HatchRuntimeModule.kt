package dev.hatch.runtime

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

class HatchRuntimeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val watchers = HashMap<String, BundleWatcher>()
  private var themeWatcher: android.os.FileObserver? = null

  override fun definition() = ModuleDefinition {
    Name("HatchRuntime")

    Events("onBundleChanged", "onReloadRequest", "onThemeChanged")

    OnCreate { instance = WeakReference(this@HatchRuntimeModule) }

    OnDestroy {
      watchers.values.forEach { it.stop() }
      watchers.clear()
      themeWatcher?.stopWatching()
      themeWatcher = null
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

    Function("requestAllFilesAccess") {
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
    }

    /** Copies shipped mini-apps from APK assets into /sdcard/Hatch/apps, skipping ids that already exist. */
    AsyncFunction("installDefaults") {
      DefaultApps.install(context)
    }

    AsyncFunction("listApps") {
      val dirs = HatchPaths.apps.listFiles()?.filter { it.isDirectory && HatchPaths.isValidId(it.name) } ?: emptyList()
      dirs.sortedBy { it.name }.map { dir ->
        val manifest = File(dir, "app.json")
        mapOf(
          "id" to dir.name,
          "manifest" to (if (manifest.isFile) manifest.readText() else null),
          "hasBundle" to File(dir, "dist/app.js").isFile
        )
      }
    }

    AsyncFunction("readBundle") { id: String ->
      requireId(id)
      val f = HatchPaths.bundle(id)
      if (!f.isFile) throw CodedException("ERR_NO_BUNDLE", "No bundle at ${f.absolutePath}", null)
      f.readText()
    }

    Function("openApp") { id: String, name: String?, color: String? ->
      requireId(id)
      openMiniApp(appContext.currentActivity ?: context, id, name, color)
    }

    Function("closeApp") { id: String ->
      MiniAppActivity.running[id]?.get()?.finishAndRemoveTask()
      Unit
    }

    Function("watchBundle") { id: String ->
      requireId(id)
      watchers.remove(id)?.stop()
      watchers[id] = BundleWatcher(id) { changed ->
        sendEvent("onBundleChanged", mapOf("appId" to changed))
      }.also { it.start() }
    }

    Function("unwatchBundle") { id: String ->
      watchers.remove(id)?.stop()
    }

    Function("appendLog") { id: String, line: String ->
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

    // ---- per-app state in private storage (SPEC 6.6) ----
    Function("sharedLoad") { id: String -> requireId(id); LocalState.sharedLoad(context, id) }
    Function("sharedAppend") { id: String, update: String -> requireId(id); LocalState.sharedAppend(context, id, update) }
    Function("sharedCompact") { id: String, state: String -> requireId(id); LocalState.sharedCompact(context, id, state) }
    Function("storeRead") { id: String -> requireId(id); LocalState.storeRead(context, id) }
    Function("storeWrite") { id: String, json: String -> requireId(id); LocalState.storeWrite(context, id, json) }

    // ---- the engine (Termux + hatchd) ----
    Function("engineToken") { Engine.token(context) }
    // Generated app icon as a cached PNG file URI (the same icon Recents shows; for the grid).
    Function("appIcon") { id: String, size: Int ->
      if (!HatchPaths.isValidId(id)) null else "file://" + AppIcon.pngFile(context, id, size).absolutePath
    }
    Function("termuxStatus") { Engine.termuxStatus(context) }
    AsyncFunction("installEngineFiles") { Engine.installFiles(context) }
    AsyncFunction("requestRunCommandPermission") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Engine.RUN_COMMAND_PERMISSION)
    }
    Function("startHatchd") { restart: Boolean -> Engine.startHatchd(context, restart) }
    Function("openTermux") { Engine.openTermux(appContext.currentActivity ?: context) }

    Function("launchApp") { pkg: String ->
      val intent = context.packageManager.getLaunchIntentForPackage(pkg) ?: return@Function false
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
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
      ctx.startActivity(intent)
    }
  }

  private fun requireId(id: String) {
    if (!HatchPaths.isValidId(id)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $id", null)
  }

  fun emitReload(id: String) = sendEvent("onReloadRequest", mapOf("appId" to id))

  companion object {
    var instance: WeakReference<HatchRuntimeModule>? = null

    fun openMiniApp(ctx: Context, id: String, name: String?, color: String?) {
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
      val intent = MiniAppActivity.intentFor(ctx, id, n, c)
      if (ctx !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
    }
  }
}
