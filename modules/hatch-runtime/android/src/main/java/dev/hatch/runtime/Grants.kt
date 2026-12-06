package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/**
 * The grants check (SPEC 7, 13). Every locked capability is checked here, in
 * native code, keyed by the calling React instance (Instances.idOf). JS cannot
 * pass its own instance id: modules derive it from their own ReactContext.
 *
 * - "local" instances (the shared instance, home) pass everything.
 * - Received apps are locked for the capabilities below. On first use Hatch
 *   asks: Allow once (this run of the app) / Always (saved) / No (this run).
 * - SHELL can never be granted to a received app.
 *
 * "Always" grants are saved in Hatch's private storage, which is what the check
 * reads, and mirrored to /sdcard/Hatch/apps/<id>/.hatch/grants.json (SPEC 13).
 * The mirror is never read: the app's own folder is writable by the app.
 */
object Grants {
  const val SHELL = "shell"
  const val FILES = "files" // fs outside the app's own folder
  const val BLE = "ble"
  const val NEARBY = "nearby"
  const val WIFI_DIRECT = "wifiDirect"
  const val NET = "net" // raw sockets (tcp, udp, mdns); http stays open
  const val START_INTENT = "startIntent"
  const val OPEN_APPS = "openApps" // launchApp, openApp
  const val LOCATION = "location"
  const val CAMERA = "camera"
  const val MIC = "mic"
  const val CONTACTS = "contacts"
  const val CALENDAR = "calendar"
  const val ASK = "ask" // hatch.app.ask
  const val DATA = "data" // hatch.data, the personal data store (SPEC 6.7)

  /** Locked for received apps until allowed. */
  val LOCKED = setOf(SHELL, FILES, BLE, NEARBY, WIFI_DIRECT, NET, START_INTENT, OPEN_APPS, LOCATION, CAMERA, MIC, CONTACTS, CALENDAR, ASK, DATA)
  /** Never granted to a received app. */
  val NEVER = setOf(SHELL)

  private const val TAG = "HatchGrants"
  private val main = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  /** Per-run answers: instanceId -> capability -> allowed. Cleared when the instance goes. */
  private val session = HashMap<String, HashMap<String, Boolean>>()
  /** One dialog per (instance, capability) at a time; later callers wait for it. */
  private val pending = HashMap<String, CompletableDeferred<Boolean>>()

  /**
   * True if the instance may use [capability]. Shows the first-use prompt for
   * a received app when needed and suspends until the owner answers. Unknown
   * capability names are treated as locked.
   */
  suspend fun checkGrant(instanceId: String, capability: String): Boolean {
    if (!Instances.isLocked(instanceId)) return true
    val appId = Instances.appIdOf(instanceId) ?: return false // a spare, or an instance being torn down
    if (capability in NEVER) {
      showNever(appId)
      return false
    }
    val ctx = Foreground.application ?: return false
    if (capability !in LOCKED && capability.isNotEmpty()) {
      Log.w(TAG, "unknown capability $capability: treated as locked")
    }
    if (saved(ctx, appId).optBoolean(capability, false)) return true
    synchronized(this) { session[instanceId]?.get(capability) }?.let { return it }

    val key = "$instanceId|$capability"
    val (deferred, mine) = synchronized(this) {
      val existing = pending[key]
      if (existing != null) existing to false
      else CompletableDeferred<Boolean>().also { pending[key] = it } to true
    }
    if (mine) {
      main.post { ask(ctx, instanceId, appId, capability, deferred) }
    }
    return try {
      deferred.await()
    } finally {
      synchronized(this) { if (pending[key] === deferred) pending.remove(key) }
    }
  }

  /** Callback form of [checkGrant] for code that is not in a coroutine. */
  @JvmStatic
  fun checkGrantAsync(instanceId: String, capability: String, done: (Boolean) -> Unit) {
    scope.launch { done(checkGrant(instanceId, capability)) }
  }

  /** No prompt: true only if already allowed (local, Always, or Allow once this run). */
  fun isGranted(instanceId: String, capability: String): Boolean {
    if (!Instances.isLocked(instanceId)) return true
    val appId = Instances.appIdOf(instanceId) ?: return false
    if (capability in NEVER) return false
    val ctx = Foreground.application ?: return false
    if (saved(ctx, appId).optBoolean(capability, false)) return true
    return synchronized(this) { session[instanceId]?.get(capability) == true }
  }

  /** Forget per-run answers (Allow once / No) when an app's instance ends. */
  @Synchronized
  fun endSession(instanceId: String) {
    session.remove(instanceId)
  }

  /** Saved grants of an app, as {capability: true}. */
  fun saved(context: Context, appId: String): JSONObject = try {
    val f = file(context, appId)
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    JSONObject()
  }

  @Synchronized
  fun revoke(context: Context, appId: String, capability: String?) {
    val json = saved(context, appId)
    if (capability == null) json.keys().asSequence().toList().forEach { json.remove(it) } else json.remove(capability)
    write(context, appId, json)
  }

  private fun file(context: Context, appId: String) =
    File(context.filesDir, "hatch/grants/$appId.json").apply { parentFile?.mkdirs() }

  @Synchronized
  private fun write(context: Context, appId: String, json: JSONObject) {
    file(context, appId).writeText(json.toString())
    // Mirror for backup and for people reading the folder (SPEC 13). Never read back.
    try {
      val mirror = File(HatchPaths.appDir(appId), ".hatch/grants.json")
      mirror.parentFile?.mkdirs()
      mirror.writeText(json.toString(2))
    } catch (e: Exception) {
      Log.w(TAG, "could not mirror grants for $appId", e)
    }
  }

  private fun appName(context: Context, appId: String): String =
    ReceivedApps.info(context, appId)?.name ?: ReceivedApps.nameOf(HatchPaths.appDir(appId), appId)

  /** The received app's own screen if it is showing, else whatever Hatch screen is. */
  private fun dialogHost(appId: String): Activity? {
    val own = MiniAppActivity.running[appId]?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
    val cur = Foreground.current()
    return if (own != null && cur === own) own else cur
  }

  private fun ask(context: Context, instanceId: String, appId: String, capability: String, result: CompletableDeferred<Boolean>) {
    val activity = dialogHost(appId)
    if (activity == null) {
      // Nobody to ask (Hatch is in the background): the answer is no, and it asks again later.
      result.complete(false)
      return
    }
    fun answer(allowed: Boolean, always: Boolean) {
      synchronized(this) { session.getOrPut(instanceId) { HashMap() }[capability] = allowed }
      if (always && allowed) {
        synchronized(this) {
          val json = saved(context, appId)
          json.put(capability, true)
          write(context, appId, json)
        }
      }
      result.complete(allowed)
    }
    try {
      val dialog = Dialogs.builder(activity)
        .setTitle(Copy.askTitle(appName(context, appId), Copy.thing(capability)))
        .setPositiveButton(Copy.ASK_ALWAYS) { _, _ -> answer(true, true) }
        .setNeutralButton(Copy.ASK_ONCE) { _, _ -> answer(true, false) }
        .setNegativeButton(Copy.ASK_NO) { _, _ -> answer(false, false) }
        .setOnCancelListener { answer(false, false) }
        .create()
      dialog.setOnDismissListener { if (!result.isCompleted) answer(false, false) }
      dialog.show()
    } catch (e: Exception) {
      Log.w(TAG, "could not show the ask dialog", e)
      result.complete(false)
    }
  }

  private fun showNever(appId: String) {
    main.post {
      val activity = dialogHost(appId) ?: return@post
      val ctx = Foreground.application ?: return@post
      try {
        Dialogs.builder(activity)
          .setMessage(Copy.askNever(appName(ctx, appId)))
          .setPositiveButton(Copy.CLOSE, null)
          .show()
      } catch (_: Exception) {
      }
    }
  }
}
