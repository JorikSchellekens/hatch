package dev.hatch.runtime

import android.content.Context
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred
import java.lang.ref.WeakReference

/**
 * JS side of the personal data store (SPEC 6.7, DataStore.kt). One module per
 * React instance. Local instances (the shared one and home) are trusted, as
 * everywhere in Hatch: the host's `hatch.data` facade asks before an app uses
 * a collection it does not own. Received apps are checked here: no data at all
 * until the owner allows the `data` capability, and only their own
 * collections, or ones the owner allowed, after that.
 *
 * Every appended line is sent to the other instances (onDataAppended), so home
 * and the shared instance see the same data at once.
 */
class HatchDataModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)
  private val locked: Boolean get() = Instances.isLocked(instanceId)

  override fun definition() = ModuleDefinition {
    Name("HatchData")

    Events("onDataAppended")

    OnCreate { synchronized(live) { live.add(WeakReference(this@HatchDataModule)) } }
    OnDestroy { synchronized(live) { live.removeAll { it.get() == null || it.get() === this@HatchDataModule } } }

    /** [{name, owner}] for every collection (empty for a received app without the data grant). */
    Function("list") {
      if (locked && !Grants.isGranted(instanceId, Grants.DATA)) emptyList() else DataStore.list(context)
    }

    Function("owner") { name: String ->
      requireName(name)
      if (locked && !Grants.isGranted(instanceId, Grants.DATA)) null else DataStore.owner(context, name)
    }

    /** Every line of a collection (meta line first). */
    Function("load") { name: String ->
      requireName(name)
      requireUse(name)
      DataStore.load(context, name)
    }

    /** Appends one line as `appId` (a received app always appends as itself). Returns the owner. */
    Function("append") { name: String, line: String, appId: String ->
      requireName(name)
      requireUse(name)
      val who = if (locked) Instances.appIdOf(instanceId) ?: throw notAllowed() else appId
      if (!HatchPaths.isValidId(who)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $who", null)
      val owner = DataStore.append(context, name, line, who)
      broadcast(name, line, owner)
      owner
    }

    /**
     * True if `appId` may use the collection, asking the owner first when it
     * belongs to another app ("{name} wants to use your {owner} data. Allow?").
     * A received app is first asked about the data capability as a whole.
     */
    AsyncFunction("requestAccess") Coroutine { appId: String, name: String ->
      requireName(name)
      val who = if (locked) Instances.appIdOf(instanceId) ?: return@Coroutine false else appId
      if (locked && !Grants.checkGrant(instanceId, Grants.DATA)) return@Coroutine false
      val ctx = context
      val owner = DataStore.owner(ctx, name)
      if (owner == null || owner == who) return@Coroutine true
      if (DataStore.isGranted(ctx, who, name)) return@Coroutine true
      // The home screen is trusted with the owner's own apps' data (owner 2026-12-07):
      // a home button for an app shows that app's numbers without asking. Data of an
      // app from someone else still asks.
      if (!locked && who == "home" && !ReceivedApps.isReceived(ctx, owner)) return@Coroutine true
      // The other way round too: a home button that logs first makes home the
      // collection's owner, and the app it was made for must not then have to ask
      // home for its own records (seen on device 2026-12-07: Wean Off and its puff button).
      if (!locked && owner == "home") return@Coroutine true
      val key = "$instanceId|$who|$name"
      synchronized(session) { session[key] }?.let { return@Coroutine it }
      val (deferred, mine) = synchronized(session) {
        val existing = pending[key]
        if (existing != null) existing to false
        else CompletableDeferred<Boolean>().also { pending[key] = it } to true
      }
      if (mine) ask(ctx, key, who, owner, name, deferred)
      try {
        deferred.await()
      } finally {
        synchronized(session) { if (pending[key] === deferred) pending.remove(key) }
      }
    }

    // ---- Hatch's own screens (local instances only) ----

    /** Collections an app was allowed with "Always". */
    Function("grants") { appId: String ->
      requireLocal()
      DataStore.grantsOf(context, appId)
    }

    Function("revoke") { appId: String, name: String? ->
      requireLocal()
      DataStore.revoke(context, appId, name)
      synchronized(session) { session.keys.removeAll { it.contains("|$appId|") && (name == null || it.endsWith("|$name")) } }
    }
  }

  private fun ask(ctx: Context, key: String, who: String, owner: String, name: String, result: CompletableDeferred<Boolean>) {
    val activity = appContext.currentActivity ?: Foreground.current()
    if (activity == null) {
      result.complete(false)
      return
    }
    fun answer(allowed: Boolean, always: Boolean) {
      if (result.isCompleted) return
      synchronized(session) { session[key] = allowed }
      if (allowed && always) DataStore.grant(ctx, who, name)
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

  /** For a received app: the data grant, and its own collection or one the owner allowed. No prompt. */
  private fun mayUse(name: String): Boolean {
    if (!locked) return true
    val id = instanceId
    if (!Grants.isGranted(id, Grants.DATA)) return false
    val own = Instances.appIdOf(id) ?: return false
    val owner = DataStore.owner(context, name)
    if (owner == null || owner == own) return true
    if (DataStore.isGranted(context, own, name)) return true
    return synchronized(session) { session["$id|$own|$name"] == true }
  }

  private fun requireUse(name: String) {
    if (!mayUse(name)) throw notAllowed()
  }

  private fun requireName(name: String) {
    if (!DataStore.isValidName(name)) throw CodedException("ERR_BAD_NAME", "Not a valid collection name: $name", null)
  }

  private fun requireLocal() {
    if (locked) throw notAllowed()
  }

  private fun notAllowed() = CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot use this data", null)

  private fun broadcast(name: String, line: String, owner: String) {
    val others = synchronized(live) { live.mapNotNull { it.get() }.filter { it !== this } }
    for (m in others) {
      try {
        if (m.mayUse(name)) m.sendEvent("onDataAppended", mapOf("name" to name, "line" to line, "owner" to owner))
      } catch (_: Exception) {
      }
    }
  }

  companion object {
    private const val TAG = "HatchData"
    private val live = ArrayList<WeakReference<HatchDataModule>>()

    /** A line Hatch itself appended (an automation's write step): every open instance sees it. */
    fun appendedOutside(name: String, line: String, owner: String) {
      val all = synchronized(live) { live.mapNotNull { it.get() } }
      for (m in all) {
        try {
          if (m.mayUse(name)) m.sendEvent("onDataAppended", mapOf("name" to name, "line" to line, "owner" to owner))
        } catch (_: Exception) {
        }
      }
    }
    /** "Allow once" and "No" answers for this run of Hatch: "<instance>|<app>|<collection>". */
    private val session = HashMap<String, Boolean>()
    private val pending = HashMap<String, CompletableDeferred<Boolean>>()
  }
}
