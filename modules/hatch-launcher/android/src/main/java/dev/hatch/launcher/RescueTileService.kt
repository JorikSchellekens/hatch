package dev.hatch.launcher

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.util.Log

/**
 * "Hatch rescue" in Quick Settings (SPEC 3.3, the protected core). Tapping it
 * closes the shade and opens [RescueActivity], which reads nothing the home
 * app, ui.json or theme.json can change. It works however broken home is:
 * the shade belongs to Android, not to Hatch.
 */
class RescueTileService : TileService() {
  override fun onTileAdded() {
    super.onTileAdded()
    setAdded(this, true)
  }

  override fun onTileRemoved() {
    setAdded(this, false)
    super.onTileRemoved()
  }

  override fun onStartListening() {
    super.onStartListening()
    setAdded(this, true)
    qsTile?.let {
      it.state = Tile.STATE_INACTIVE
      it.updateTile()
    }
  }

  override fun onClick() {
    super.onClick()
    if (isLocked) unlockAndRun { open() } else open()
  }

  private fun open() {
    val intent = RescueActivity.intent(this)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        // Android 14+: only the PendingIntent form is allowed for apps targeting 34+.
        startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(intent)
      }
    } catch (e: Exception) {
      Log.w("HatchRescue", "tile could not open the rescue", e)
      try {
        startActivity(intent)
      } catch (_: Exception) {}
    }
  }

  companion object {
    private const val PREFS = "hatch_rescue"
    private const val KEY_ADDED = "tile_added"

    fun isAdded(ctx: Context): Boolean = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ADDED, false)

    private fun setAdded(ctx: Context, added: Boolean) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ADDED, added).apply()
    }
  }
}
