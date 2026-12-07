package dev.hatch.engine

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/**
 * Process start in Hatch's app process: automations (SPEC 6.9) arm their
 * alarm and receivers, so they run with no Hatch window open, and the
 * self-update (SelfUpdate.kt) starts watching. Not in the
 * ":engine" process, which has no React host and must not write the data store.
 */
class HatchEnginePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        if (Application.getProcessName().endsWith(":engine")) return
        Automations.init(application)
        // Self-update (SPEC 10): note a new version, schedule the check, watch for screen off.
        SelfUpdate.init(application)
      }
    })
}
