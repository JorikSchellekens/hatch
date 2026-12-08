package dev.hatch.runtime

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Share (a link) and Share as file (SPEC 6.5). Local instances only. */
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

    /** Serves the app on its link and opens the share sheet with the text. Resolves "shared" or "failed". */
    AsyncFunction("shareLink") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine "failed"
      withContext(Dispatchers.Main) { SharedApps.shareLink(activity, appId) }
    }

    /** This app's active direct link: [{at}] or [] (read without the engine). */
    Function("links") { appId: String ->
      requireLocal(appId)
      SharedApps.directLink(context, appId)?.let { listOf(mapOf("at" to it.optLong("at"))) } ?: emptyList()
    }

    /** Shared links: when, and Stop sharing. Resolves "stopped", "kept" or "none". */
    AsyncFunction("manageLinks") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine "none"
      SharedApps.manageLinks(activity, appId)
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
