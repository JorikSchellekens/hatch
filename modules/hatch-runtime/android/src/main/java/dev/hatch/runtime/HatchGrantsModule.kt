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
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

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

    /**
     * Personal data (health, calendar, contacts, photos, notifications:<pkg>),
     * asked once per app. `appId` is the calling app; a received app's own id
     * is used whatever it passes.
     */
    AsyncFunction("checkFor") Coroutine { appId: String, capability: String -> Grants.checkFor(instanceId, appId, capability) }

    Function("isGrantedFor") { appId: String, capability: String -> Grants.isGrantedFor(instanceId, appId, capability) }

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

    /** Permissions in an app's menu. Resolves after the sheet and any requested prompts close. */
    AsyncFunction("manage") Coroutine { appId: String ->
      requireLocal()
      if (!HatchPaths.isValidId(appId)) return@Coroutine false
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine false
      val closed = CompletableDeferred<Unit>()
      activity.runOnUiThread { Grants.manage(activity, appId) { closed.complete(Unit) } }
      closed.await()
      true
    }

    /** What the app may use, and what it was refused while it runs. */
    Function("uses") { appId: String ->
      requireLocal()
      if (HatchPaths.isValidId(appId)) Grants.uses(context, appId) else emptyList()
    }

    /** Asks for one of them again, now. True when it may. */
    AsyncFunction("askAgain") Coroutine { appId: String, capability: String ->
      requireLocal()
      if (HatchPaths.isValidId(appId)) Grants.askAgain(context, appId, capability) else false
    }

    /** "Change it" on an app from someone else: asks, and makes it the person's own on yes (Unlock). True when it is their own. */
    AsyncFunction("unlock") Coroutine { appId: String ->
      requireLocal()
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine false
      val yes = Unlock.ask(activity, appId)
      // A window it still has from before is in the wrong instance.
      if (yes) MiniAppActivity.running[appId]?.get()?.takeIf { it.receivedId != null }?.finishAndRemoveTask()
      yes
    }
  }

  private fun requireLocal() {
    if (Instances.isLocked(instanceId)) throw CodedException("ERR_HATCH_NOT_ALLOWED", "Only Hatch can do that", null)
  }
}
