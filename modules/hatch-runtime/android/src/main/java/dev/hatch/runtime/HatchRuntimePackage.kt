package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

/**
 * Handles the scripting intents from SPEC section 9:
 *   am start -n dev.hatch/.MainActivity -a dev.hatch.OPEN   --es id <id>
 *   am start -n dev.hatch/.MainActivity -a dev.hatch.RELOAD --es id <id>
 */
class HatchRuntimePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(IntentListener())

  private class IntentListener : ReactActivityLifecycleListener {
    private var activity: WeakReference<Activity>? = null

    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
      this.activity = WeakReference(activity)
      if (savedInstanceState == null) handle(activity.intent)
    }

    override fun onNewIntent(intent: Intent): Boolean = handle(intent)

    private fun handle(intent: Intent?): Boolean {
      val id = intent?.getStringExtra("id") ?: return false
      if (!HatchPaths.isValidId(id)) return false
      when (intent.action) {
        ACTION_OPEN -> {
          val ctx = activity?.get() ?: return false
          HatchRuntimeModule.openMiniApp(ctx, id, null, null)
          return true
        }
        ACTION_RELOAD -> {
          HatchRuntimeModule.instance?.get()?.emitReload(id)
          return true
        }
      }
      return false
    }
  }

  companion object {
    const val ACTION_OPEN = "dev.hatch.OPEN"
    const val ACTION_RELOAD = "dev.hatch.RELOAD"
  }
}
