package dev.hatch.launcher

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * After a backup restore, the system gives restored widgets new ids
 * (ACTION_APPWIDGET_HOST_RESTORED). The old -> new map is kept until the home
 * app applies it to layout.json (widgets.takeRestoredIds()).
 */
class WidgetsRestoredReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.getIntExtra(AppWidgetManager.EXTRA_HOST_ID, -1) != Widgets.HOST_ID) return
    val old = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_OLD_IDS) ?: return
    val new = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS) ?: return
    val prefs = context.getSharedPreferences("hatch_launcher", Context.MODE_PRIVATE)
    val existing = prefs.getString(KEY, "") ?: ""
    val add = old.indices.filter { it < new.size }.joinToString(",") { "${old[it]}:${new[it]}" }
    prefs.edit().putString(KEY, listOf(existing, add).filter { it.isNotEmpty() }.joinToString(",")).apply()
    Launcher.init(context.applicationContext)
    Launcher.emit("onWidgetsRestored", mapOf("pending" to true))
  }

  companion object {
    const val KEY = "restored_widget_ids"

    fun take(ctx: Context): Map<String, Int> {
      val prefs = ctx.getSharedPreferences("hatch_launcher", Context.MODE_PRIVATE)
      val s = prefs.getString(KEY, "") ?: ""
      prefs.edit().remove(KEY).apply()
      return s.split(',').mapNotNull {
        val p = it.split(':')
        if (p.size == 2) p[0].toIntOrNull()?.let { o -> p[1].toIntOrNull()?.let { n -> o.toString() to n } } else null
      }.toMap()
    }
  }
}
