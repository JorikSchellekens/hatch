package dev.hatch.runtime

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Send to nearby phone and Share as file (SPEC 6.5). Local instances only. */
class HatchShareModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private var unsubscribe: (() -> Unit)? = null
  private var unsubscribeHome: (() -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("HatchShare")

    Events("onAppsChanged", "onHomeShared")

    OnCreate {
      unsubscribe = Share.onAppsChanged { id -> sendEvent("onAppsChanged", mapOf("appId" to id)) }
      // The owner chose to try a home screen someone sent (SPEC 6.5): HomeHost tells hatchd.
      unsubscribeHome = Share.onHomeShared { sendEvent("onHomeShared", mapOf("appId" to "home")) }
    }
    OnDestroy {
      unsubscribe?.invoke()
      unsubscribeHome?.invoke()
    }

    /** Resolves "sent", "cancelled" or "failed". */
    AsyncFunction("sendNearby") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine "failed"
      withContext(Dispatchers.Main) {
        Share.sendNearby(activity, appId) { HatchNearbyModule.ensurePermissions(appContext.permissions, context) }
      }
    }

    AsyncFunction("shareFile") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current()
        ?: throw CodedException("ERR_NO_ACTIVITY", "Hatch is not on screen", null)
      withContext(Dispatchers.Main) { Share.shareFile(activity, appId) }
    }
  }

  private fun requireLocal(appId: String) {
    if (Instances.isLocked(Instances.idOf(appContext.reactContext))) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot share apps", null)
    }
    if (!HatchPaths.isValidId(appId)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $appId", null)
  }
}
