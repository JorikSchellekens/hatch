package dev.hatch.launcher

import android.content.Context
import android.content.Intent
import android.os.Bundle
import java.lang.ref.WeakReference
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

/**
 * The rescue screen (SPEC 3.3, the protected core): the "HatchRescue" surface
 * (app/src/rescue/Rescue.tsx), compiled into the APK. It runs in the app's
 * shared React instance, not the home screen's, so a home that crashes in a
 * loop cannot take it down. Reached from the Quick Settings tile
 * ([RescueTileService]), the 3 s hold on the home bar, and safe mode.
 * Manifest entry: app/plugins/withHatchLauncher.js (own task, not in Recents).
 */
class RescueActivity : ReactActivity() {
  override fun getMainComponentName(): String = "HatchRescue"

  override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    // Nothing worth restoring: the screen reads its state fresh.
    super.onCreate(null)
    current = WeakReference(this)
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  companion object {
    var current: WeakReference<RescueActivity>? = null

    /** Close: the rescue's own task ends, whatever was under it shows again. */
    fun close() {
      current?.get()?.let { it.runOnUiThread { it.finishAndRemoveTask() } }
    }

    fun intent(ctx: Context): Intent =
      Intent(ctx, RescueActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
  }
}
