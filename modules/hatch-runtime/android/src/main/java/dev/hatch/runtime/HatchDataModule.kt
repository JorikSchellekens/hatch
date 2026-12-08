package dev.hatch.runtime

import android.content.Context
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred

/**
 * Data grants (SPEC 6.6): an app using another app's personal records. The
 * records live in the data engine (HatchBareModule.engineCall); this module
 * asks the owner once ("{name} wants to use your {owner} data. Allow?") and
 * keeps the answers (DataStore.kt). Local instances (the shared one and home)
 * are trusted, as everywhere in Hatch: the kit asks before it reads another
 * app's records. Received apps are checked natively (mayUse): the data
 * capability first, then the owner's answer.
 */
class HatchDataModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)
  private val locked: Boolean get() = Instances.isLocked(instanceId)

  override fun definition() = ModuleDefinition {
    Name("HatchData")

    /**
     * True if `appId` may use `owner`'s personal records, asking the owner
     * first. A received app is first asked about the data capability as a whole.
     */
    AsyncFunction("requestAccess") Coroutine { appId: String, owner: String ->
      if (!HatchPaths.isValidId(owner)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $owner", null)
      val who = if (locked) Instances.appIdOf(instanceId) ?: return@Coroutine false else appId
      if (owner == who) return@Coroutine true
      if (locked && !Grants.checkGrant(instanceId, Grants.DATA)) return@Coroutine false
      val ctx = context
      if (DataStore.isGranted(ctx, who, owner)) return@Coroutine true
      // The home screen is trusted with the owner's own apps' data (owner 2026-12-07):
      // a home button for an app shows that app's numbers without asking. Data of an
      // app from someone else still asks.
      if (!locked && who == "home" && !ReceivedApps.isReceived(ctx, owner)) return@Coroutine true
      val key = "$instanceId|$who|$owner"
      synchronized(session) { session[key] }?.let { return@Coroutine it }
      val (deferred, mine) = synchronized(session) {
        val existing = pending[key]
        if (existing != null) existing to false
        else CompletableDeferred<Boolean>().also { pending[key] = it } to true
      }
      if (mine) ask(ctx, key, who, owner, deferred)
      try {
        deferred.await()
      } finally {
        synchronized(session) { if (pending[key] === deferred) pending.remove(key) }
      }
    }

    // ---- Hatch's own screens (local instances only) ----

    /** Apps whose records an app was allowed with "Always". */
    Function("grants") { appId: String ->
      requireLocal()
      DataStore.grantsOf(context, appId)
    }

    Function("revoke") { appId: String, owner: String? ->
      requireLocal()
      DataStore.revoke(context, appId, owner)
      synchronized(session) { session.keys.removeAll { it.contains("|$appId|") && (owner == null || it.endsWith("|$owner")) } }
    }
  }

  private fun ask(ctx: Context, key: String, who: String, owner: String, result: CompletableDeferred<Boolean>) {
    val activity = appContext.currentActivity ?: Foreground.current()
    if (activity == null) {
      result.complete(false)
      return
    }
    fun answer(allowed: Boolean, always: Boolean) {
      if (result.isCompleted) return
      synchronized(session) { session[key] = allowed }
      if (allowed && always) DataStore.grant(ctx, who, owner)
      result.complete(allowed)
    }
    val appName = ReceivedApps.nameOf(HatchPaths.appDir(who), who)
    val ownerName = ReceivedApps.nameOf(HatchPaths.appDir(owner), owner)
    activity.runOnUiThread {
      try {
        val dialog = Dialogs.builder(activity)
          .setTitle(Copy.askTitle(appName, Copy.collectionThing(ownerName)))
          .setPositiveButton(Copy.ASK_ALWAYS) { _, _ -> answer(true, true) }
          .setNeutralButton(Copy.ASK_ONCE) { _, _ -> answer(true, false) }
          .setNegativeButton(Copy.ASK_NO) { _, _ -> answer(false, false) }
          .setOnCancelListener { answer(false, false) }
          .create()
        dialog.setOnDismissListener { answer(false, false) }
        dialog.show()
      } catch (e: Exception) {
        Log.w(TAG, "could not show the data ask", e)
        result.complete(false)
      }
    }
  }

  private fun requireLocal() {
    if (locked) throw notAllowed()
  }

  private fun notAllowed() = CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot use this data", null)

  companion object {
    private const val TAG = "HatchData"

    /**
     * For HatchBareModule: may this instance's app use `owner`'s records? No
     * prompt. Local instances are trusted (the kit asked); a received app needs
     * the data capability and the owner's answer.
     */
    fun mayUse(context: Context, instanceId: String, who: String, owner: String): Boolean {
      if (owner == who || !Instances.isLocked(instanceId)) return true
      if (!Grants.isGranted(instanceId, Grants.DATA)) return false
      if (DataStore.isGranted(context, who, owner)) return true
      return synchronized(session) { session["$instanceId|$who|$owner"] == true }
    }

    /** "Allow once" and "No" answers for this run of Hatch: "<instance>|<app>|<owner app>". */
    private val session = HashMap<String, Boolean>()
    private val pending = HashMap<String, CompletableDeferred<Boolean>>()
  }
}
