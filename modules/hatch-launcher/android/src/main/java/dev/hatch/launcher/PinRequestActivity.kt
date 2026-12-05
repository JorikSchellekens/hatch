package dev.hatch.launcher

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.pm.LauncherApps
import android.os.Bundle
import android.util.Log

/**
 * An app asked "Add to home screen?" for a shortcut or a widget
 * (ACTION_CONFIRM_PIN_SHORTCUT / ACTION_CONFIRM_PIN_APPWIDGET). The system has
 * already asked the person, so Hatch accepts at once and tells the home app
 * (`pin:request`), which places the item in layout.json.
 */
class PinRequestActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    Launcher.init(applicationContext)
    try {
      handle()
    } catch (e: Exception) {
      Log.w("HatchPin", "pin request failed", e)
    }
    finish()
  }

  private fun handle() {
    val la = getSystemService(LauncherApps::class.java)
    val req = la.getPinItemRequest(intent) ?: return
    if (!req.isValid) return
    when (req.requestType) {
      LauncherApps.PinItemRequest.REQUEST_TYPE_SHORTCUT -> {
        val s = req.shortcutInfo ?: return
        if (!req.accept()) return
        Launcher.pin(
          mapOf(
            "type" to "shortcut",
            "package" to s.`package`,
            "shortcutId" to s.id,
            "label" to (s.shortLabel?.toString() ?: s.longLabel?.toString() ?: s.`package`),
            "user" to Launcher.userSerial(s.userHandle),
          )
        )
      }
      LauncherApps.PinItemRequest.REQUEST_TYPE_APPWIDGET -> {
        val info = req.getAppWidgetProviderInfo(this) ?: return
        val id = Widgets.host(this).allocateAppWidgetId()
        // accept() with the id binds it (as Launcher3 does); no bind prompt needed.
        if (!req.accept(Bundle().apply { putInt(AppWidgetManager.EXTRA_APPWIDGET_ID, id) })) {
          Widgets.host(this).deleteAppWidgetId(id)
          return
        }
        Launcher.pin(mapOf("type" to "widget", "widgetId" to id, "info" to Widgets.providerMap(this, info)))
      }
    }
  }
}
