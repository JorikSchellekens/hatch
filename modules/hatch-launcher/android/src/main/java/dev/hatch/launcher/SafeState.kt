package dev.hatch.launcher

import android.content.Context

/**
 * Home crash bookkeeping for safe mode (SPEC 3.3): "crashes twice within 30 s"
 * switches to the fallback home. Kept in SharedPreferences so it survives a
 * process restart (One UI may kill and restart the launcher after a crash).
 */
object SafeState {
  const val WINDOW_MS = 30_000L
  const val CRASHES_FOR_SAFE = 2
  /** Native reloads after fatal errors stop once this many crashes pile up in the window. */
  const val MAX_RELOADS = 4

  private const val PREFS = "hatch_launcher"
  private const val KEY_CRASHES = "home_crashes"
  private const val KEY_LAST_ERROR = "home_last_error"
  private const val KEY_INSTANCE = "home_instance"

  data class State(val recentCount: Int, val safe: Boolean, val lastError: String?)

  private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun recent(ctx: Context, now: Long): List<Long> =
    (prefs(ctx).getString(KEY_CRASHES, "") ?: "")
      .split(',')
      .mapNotNull { it.toLongOrNull() }
      .filter { now - it <= WINDOW_MS }

  @Synchronized
  fun recordCrash(ctx: Context, error: String?): State {
    val now = System.currentTimeMillis()
    val list = recent(ctx, now) + now
    prefs(ctx).edit()
      .putString(KEY_CRASHES, list.takeLast(10).joinToString(","))
      .putString(KEY_LAST_ERROR, error?.take(2000))
      .apply()
    return State(list.size, list.size >= CRASHES_FOR_SAFE, error)
  }

  fun state(ctx: Context): State {
    val list = recent(ctx, System.currentTimeMillis())
    return State(list.size, list.size >= CRASHES_FOR_SAFE, prefs(ctx).getString(KEY_LAST_ERROR, null))
  }

  fun clear(ctx: Context) {
    prefs(ctx).edit().remove(KEY_CRASHES).remove(KEY_LAST_ERROR).apply()
  }

  /** "separate" (default, SPEC 6.4) or "shared": escape hatch if a second React instance misbehaves on a device. */
  fun separateInstance(ctx: Context): Boolean = prefs(ctx).getString(KEY_INSTANCE, "separate") != "shared"

  fun setSeparateInstance(ctx: Context, separate: Boolean) {
    prefs(ctx).edit().putString(KEY_INSTANCE, if (separate) "separate" else "shared").apply()
  }
}
