package dev.hatch.runtime

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred

/**
 * JS side of the grants check. The instance id always comes from this module's
 * own React instance; JS cannot name another one.
 */
class HatchGrantsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("HatchGrants")

    OnDestroy { Grants.endSession(Instances.idOf(appContext.reactContext)) }

    /** {id, origin, appId}: origin is "local" or "received". */
    Function("instance") {
      val id = instanceId
      mapOf("id" to id, "origin" to if (Instances.isLocked(id)) "received" else "local", "appId" to Instances.appIdOf(id))
    }

    /** Checks a capability for this instance, asking the owner on first use. */
    AsyncFunction("check") Coroutine { capability: String -> Grants.checkGrant(instanceId, capability) }

    /** No prompt. */
    Function("isGranted") { capability: String -> Grants.isGranted(instanceId, capability) }

    // ---- for Hatch's own screens (local instances only) ----

    /** {from, name} if the app came from someone else, else null. */
    Function("receivedInfo") { appId: String ->
      ReceivedApps.info(context, appId)?.let { mapOf("from" to it.from, "name" to it.name) }
    }

    /** Saved ("Always") grants of a received app. */
    Function("saved") { appId: String ->
      requireLocal()
      val json = Grants.saved(context, appId)
      json.keys().asSequence().associateWith { json.optBoolean(it) }
    }

    Function("revoke") { appId: String, capability: String? ->
      requireLocal()
      Grants.revoke(context, appId, capability)
    }

    /** Asks "<App> came from <sender>, so it's locked. Unlock it?" and unlocks on yes. */
    AsyncFunction("unlock") Coroutine { appId: String ->
      requireLocal()
      val info = ReceivedApps.info(context, appId) ?: return@Coroutine true
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine false
      val answer = CompletableDeferred<Boolean>()
      activity.runOnUiThread {
        Dialogs.builder(activity)
          .setTitle(Copy.unlockTitle(info.name, info.from.ifEmpty { "someone else" }))
          .setMessage(Copy.UNLOCK_BODY)
          .setPositiveButton(Copy.UNLOCK_YES) { _, _ -> answer.complete(true) }
          .setNegativeButton(Copy.UNLOCK_NO) { _, _ -> answer.complete(false) }
          .setOnDismissListener { answer.complete(false) }
          .show()
      }
      val yes = answer.await()
      if (yes) {
        MiniAppActivity.running[appId]?.get()?.finishAndRemoveTask()
        ReceivedApps.unlock(context, appId)
        Share.emitAppsChanged(appId)
      }
      yes
    }
  }

  private fun requireLocal() {
    if (Instances.isLocked(instanceId)) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Only Hatch can do that", null)
  }
}
