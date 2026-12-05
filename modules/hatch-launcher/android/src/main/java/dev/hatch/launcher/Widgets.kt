package dev.hatch.launcher

import android.app.Activity
import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import android.view.ViewGroup
import expo.modules.kotlin.Promise

/**
 * Widget hosting (SPEC 3.1, LAUNCHER_FEATURES 4).
 *
 * One AppWidgetHost for the process. Host views are created once per widget
 * id and kept here, not in React: when JS reloads (a self-edit, safe mode, a
 * crash), the new <HatchWidget id> takes the same AppWidgetHostView, so
 * widgets keep their state and never flash. Ids are freed only by remove().
 *
 * Adding a widget: allocate an id, bind it (asking the user the first time
 * with ACTION_APPWIDGET_BIND), then run the widget's configure screen if it
 * has one. The result comes back through the module's OnActivityResult.
 */
object Widgets {
  private const val TAG = "HatchWidgets"
  const val HOST_ID = 0x48A7
  const val REQ_BIND = 0x4801
  const val REQ_CONFIGURE = 0x4802
  const val REQ_RECONFIGURE = 0x4803

  private var host: AppWidgetHost? = null
  private val views = HashMap<Int, AppWidgetHostView>()
  private var listening = false

  private class Pending(val id: Int, val promise: Promise, val configureAfterBind: Boolean)
  private var pending: Pending? = null

  fun host(ctx: Context): AppWidgetHost =
    host ?: AppWidgetHost(ctx.applicationContext, HOST_ID).also { host = it }

  fun manager(ctx: Context): AppWidgetManager = AppWidgetManager.getInstance(ctx.applicationContext)

  fun startListening(ctx: Context) {
    if (listening) return
    try {
      host(ctx).startListening()
      listening = true
    } catch (e: Exception) {
      Log.w(TAG, "startListening failed", e)
    }
  }

  fun stopListening() {
    if (!listening) return
    try {
      host?.stopListening()
    } catch (e: Exception) {
      Log.w(TAG, "stopListening failed", e)
    }
    listening = false
  }

  /**
   * Light/dark and palette changes. The host views get the new configuration
   * from the view tree; poking the options makes providers send fresh
   * RemoteViews that resolve the new colours (Android 12+ dynamic colours).
   */
  fun onConfigurationChanged() {
    for (id in views.keys.toList()) {
      try {
        val m = manager(views[id]!!.context)
        m.updateAppWidgetOptions(id, m.getAppWidgetOptions(id))
      } catch (_: Exception) {
      }
    }
  }

  fun providerMap(ctx: Context, info: AppWidgetProviderInfo): Map<String, Any?> {
    val pm = ctx.packageManager
    val d = ctx.resources.displayMetrics.density
    val pkg = info.provider.packageName
    val appLabel = try {
      pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
      pkg
    }
    fun dp(px: Int) = (px / d).toInt()
    val s = Build.VERSION.SDK_INT >= 31
    return mapOf(
      "provider" to info.provider.flattenToString(),
      "package" to pkg,
      "label" to info.loadLabel(pm),
      "appLabel" to appLabel,
      "user" to Launcher.userSerial(info.profile),
      "minWidth" to dp(info.minWidth),
      "minHeight" to dp(info.minHeight),
      "minResizeWidth" to dp(info.minResizeWidth),
      "minResizeHeight" to dp(info.minResizeHeight),
      "maxResizeWidth" to (if (s) dp(info.maxResizeWidth) else 0),
      "maxResizeHeight" to (if (s) dp(info.maxResizeHeight) else 0),
      "targetCellWidth" to (if (s) info.targetCellWidth else 0),
      "targetCellHeight" to (if (s) info.targetCellHeight else 0),
      "resizeHorizontal" to ((info.resizeMode and AppWidgetProviderInfo.RESIZE_HORIZONTAL) != 0),
      "resizeVertical" to ((info.resizeMode and AppWidgetProviderInfo.RESIZE_VERTICAL) != 0),
      "configurable" to (info.configure != null),
      "reconfigurable" to (s && (info.widgetFeatures and AppWidgetProviderInfo.WIDGET_FEATURE_RECONFIGURABLE) != 0),
      "hasPreviewLayout" to (s && info.previewLayout != 0),
      "description" to (if (s) info.loadDescription(ctx)?.toString() else null),
    )
  }

  fun providers(ctx: Context): List<Map<String, Any?>> {
    val la = ctx.getSystemService(android.content.pm.LauncherApps::class.java)
    val out = ArrayList<Map<String, Any?>>()
    for (user in la.profiles) {
      for (info in manager(ctx).getInstalledProvidersForProfile(user)) {
        try {
          out.add(providerMap(ctx, info))
        } catch (e: Exception) {
          Log.w(TAG, "skipping provider ${info.provider}", e)
        }
      }
    }
    return out
  }

  fun providerInfo(ctx: Context, provider: String, userSerial: Number?): AppWidgetProviderInfo? {
    val cn = ComponentName.unflattenFromString(provider) ?: return null
    val user = Launcher.userFor(userSerial)
    return manager(ctx).getInstalledProvidersForProfile(user).firstOrNull { it.provider == cn }
  }

  fun preview(ctx: Context, provider: String, userSerial: Number?, maxSize: Int): String? {
    val info = providerInfo(ctx, provider, userSerial) ?: return null
    val d = info.loadPreviewImage(ctx, ctx.resources.displayMetrics.densityDpi)
      ?: info.loadIcon(ctx, ctx.resources.displayMetrics.densityDpi)
      ?: return null
    val key = "${provider}|$maxSize|${info.previewImage}".hashCode().toUInt().toString(16)
    return IconCache.plain(ctx, "${info.provider.packageName}__wp_$key", d, maxSize)
  }

  /** Step 1 of adding: allocate and bind; asks the user the first time. */
  fun add(activity: Activity?, ctx: Context, provider: String, userSerial: Number?, promise: Promise) {
    val info = providerInfo(ctx, provider, userSerial)
    if (info == null) {
      promise.resolve(null)
      return
    }
    val id = host(ctx).allocateAppWidgetId()
    val bound = try {
      manager(ctx).bindAppWidgetIdIfAllowed(id, info.profile, info.provider, null)
    } catch (e: Exception) {
      Log.w(TAG, "bind failed", e)
      false
    }
    if (bound) {
      configureOrFinish(activity, ctx, id, promise)
      return
    }
    if (activity == null) {
      host(ctx).deleteAppWidgetId(id)
      promise.resolve(null)
      return
    }
    pending?.promise?.resolve(null)
    pending = Pending(id, promise, true)
    val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_BIND).apply {
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_PROVIDER, info.provider)
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_PROVIDER_PROFILE, info.profile)
    }
    activity.startActivityForResult(intent, REQ_BIND)
  }

  private fun configureOrFinish(activity: Activity?, ctx: Context, id: Int, promise: Promise) {
    val info = manager(ctx).getAppWidgetInfo(id)
    if (info?.configure != null && activity != null) {
      pending?.promise?.resolve(null)
      pending = Pending(id, promise, false)
      try {
        host(ctx).startAppWidgetConfigureActivityForResult(activity, id, 0, REQ_CONFIGURE, null)
        return
      } catch (e: Exception) {
        // Some configure activities are not exported; the widget still works with its defaults.
        Log.w(TAG, "configure failed for $id", e)
        pending = null
      }
    }
    promise.resolve(mapOf("widgetId" to id, "info" to info?.let { providerMap(ctx, it) }))
  }

  /** Long-press, "Widget settings" (WIDGET_FEATURE_RECONFIGURABLE). */
  fun reconfigure(activity: Activity?, ctx: Context, id: Int): Boolean {
    if (activity == null) return false
    return try {
      host(ctx).startAppWidgetConfigureActivityForResult(activity, id, 0, REQ_RECONFIGURE, null)
      true
    } catch (e: Exception) {
      Log.w(TAG, "reconfigure failed for $id", e)
      false
    }
  }

  fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int) {
    val p = pending ?: return
    val ctx = activity.applicationContext
    when (requestCode) {
      REQ_BIND -> {
        pending = null
        if (resultCode == Activity.RESULT_OK) configureOrFinish(activity, ctx, p.id, p.promise)
        else {
          host(ctx).deleteAppWidgetId(p.id)
          p.promise.resolve(null)
        }
      }
      REQ_CONFIGURE -> {
        pending = null
        if (resultCode == Activity.RESULT_OK) {
          p.promise.resolve(mapOf("widgetId" to p.id, "info" to manager(ctx).getAppWidgetInfo(p.id)?.let { providerMap(ctx, it) }))
        } else {
          host(ctx).deleteAppWidgetId(p.id)
          p.promise.resolve(null)
        }
      }
    }
  }

  fun remove(ctx: Context, id: Int) {
    views.remove(id)?.let { v -> (v.parent as? ViewGroup)?.removeView(v) }
    try {
      host(ctx).deleteAppWidgetId(id)
    } catch (e: Exception) {
      Log.w(TAG, "delete $id failed", e)
    }
  }

  fun allocatedIds(ctx: Context): List<Int> = if (Build.VERSION.SDK_INT >= 26) host(ctx).appWidgetIds.toList() else views.keys.toList()

  fun info(ctx: Context, id: Int): Map<String, Any?>? = manager(ctx).getAppWidgetInfo(id)?.let { providerMap(ctx, it) }

  /** The one host view for this id, created on first use and reused across JS reloads. */
  fun viewFor(ctx: Context, id: Int): AppWidgetHostView? {
    views[id]?.let { return it }
    val info = manager(ctx).getAppWidgetInfo(id) ?: return null
    return try {
      host(ctx).createView(ctx, id, info).also { views[id] = it }
    } catch (e: Exception) {
      Log.w(TAG, "createView failed for $id", e)
      null
    }
  }

  /** Tells the widget its real size in dp so it can pick a layout (Android 12+ uses the size list). */
  fun resize(id: Int, widthDp: Float, heightDp: Float) {
    val v = views[id] ?: return
    try {
      if (Build.VERSION.SDK_INT >= 31) {
        v.updateAppWidgetSize(Bundle(), listOf(SizeF(widthDp, heightDp)))
      } else {
        @Suppress("DEPRECATION")
        v.updateAppWidgetSize(null, widthDp.toInt(), heightDp.toInt(), widthDp.toInt(), heightDp.toInt())
      }
    } catch (e: Exception) {
      Log.w(TAG, "resize $id failed", e)
    }
  }
}
