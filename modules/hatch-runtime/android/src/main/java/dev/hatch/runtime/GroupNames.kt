package dev.hatch.runtime

import android.content.Context
import android.provider.Settings

/** The name friends see in groups and on links. Asked before the first join (Invites.kt). */
object GroupNames {
  private fun prefs(c: Context) = c.getSharedPreferences("hatch-groups", Context.MODE_PRIVATE)

  fun saved(c: Context): String? = prefs(c).getString("name", null)?.takeIf { it.isNotBlank() }

  fun save(c: Context, name: String) {
    val n = name.trim().take(40)
    if (n.isNotEmpty()) prefs(c).edit().putString("name", n).apply()
  }

  /** "Jorik's S22 Ultra" -> "Jorik"; otherwise empty, so the person types it. */
  fun guess(c: Context): String {
    val device = Settings.Global.getString(c.contentResolver, Settings.Global.DEVICE_NAME) ?: return ""
    val m = Regex("^(.+?)['’]s ").find(device) ?: return ""
    return m.groupValues[1].trim().take(40)
  }
}
