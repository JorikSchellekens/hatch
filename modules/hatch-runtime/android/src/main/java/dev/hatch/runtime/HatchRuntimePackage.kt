package dev.hatch.runtime

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Environment
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import expo.modules.kotlin.services.FilePermissionService
import java.lang.ref.WeakReference

/**
 * Handles the scripting intents from SPEC section 9:
 *   am start -n dev.hatch/.MainActivity -a dev.hatch.OPEN   --es id <id>
 *   am start -n dev.hatch/.MainActivity -a dev.hatch.RELOAD --es id <id>
 */
class HatchRuntimePackage : Package {
  // Process start: track the screen on top (native dialogs), start the groups
  // engine on screen when this phone shares or follows apps by link, and manage
  // the spare instance for received apps (SPEC 6.4, 6.5).
  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        // Before any JavaScript runs: Hatch's own files are nobody's (patches/expo-modules-core asks here).
        val private = PrivateFiles(application.dataDir, application.filesDir, application.cacheDir, Environment.getExternalStorageDirectory())
        FilePermissionService.guard = FilePermissionService.Guard { _, path, permission ->
          private.refuses(path, permission == FilePermissionService.Permission.WRITE)
        }
        // Only Hatch's own process has a UI. The engine (":engine") and the app copier
        // (":apkcopy") need their memory: no share seeding and no spare React instance there.
        if (Application.getProcessName() != application.packageName) return
        Backup.finishRestore(application) // before anything opens a file it moves
        Foreground.init(application)
        SharedApps.startSeeding(application)
        Instances.watchSpare(application)
        MemoryCare.watch(application)
      }
    })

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
