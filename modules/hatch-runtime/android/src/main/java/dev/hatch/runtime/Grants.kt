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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/**
 * The grants check (SPEC 7, 13). Every locked capability is checked here, in
 * native code, keyed by the calling React instance (Instances.idOf). JS cannot
 * pass its own instance id: modules derive it from their own ReactContext.
 *
 * - "local" instances (the shared instance, home) pass everything, except
 *   personal data (PERSONAL: health, calendar, contacts, photos, notifications
 *   from another app), which the owner allows per app, for their own apps too.
 * - Received apps are locked for the capabilities below. On first use Hatch
 *   asks: Allow once (this run of the app) / Always (saved) / No (this run).
 * - SHELL can never be granted to a received app.
 *
 * Which app is asking: for a received app, always the app its instance belongs
 * to (native, unfakeable). Local apps share one instance, so for personal data
 * the app id comes from the app's own `hatch` facade; the owner's own apps are
 * trusted (SPEC 1), so this is consent per app, not a sandbox between them.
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
  /**
   * Old all-in-one Health Connect grant (builds up to 89). Still honoured: an
   * app saved with it may read every kind. New asks are per kind, below.
   */
  const val HEALTH = "health"
  /** "health:<kind>": one kind of Health Connect record, read only. */
  const val HEALTH_PREFIX = "health:"
  /** The kinds hatch.health reads, in the order the ask names them. */
  val HEALTH_KINDS = listOf("steps", "sleep", "heartRate", "exercise")
  const val CALENDAR_WRITE = "calendarWrite" // add events, change the ones the app added
  const val PHOTOS = "photos" // the system photo picker
  /** "notifications:<package>": notifications posted by one other app. */
  const val NOTIFICATIONS_PREFIX = "notifications:"
  /** Rules whose Claude step reads the last day's notifications from every app (NotificationLog). Personal. */
  const val NOTIFICATION_LOG = "notificationLog"
  /** Rules (SPEC 6.9): an app from someone else runs things in the background. */
  const val AUTO = "auto"
  /** Rules that change the phone (Do Not Disturb, ringer, volume, torch, music). Received apps only. */
  const val AUTO_PHONE = "auto:phone"
  /** Rules on arriving at or leaving a saved place. Personal: asked per app. */
  const val AUTO_PLACE = "auto:place"
  /** Rules on being near a kind of place (a pharmacy), looked up on OpenStreetMap. Personal: asked per app. */
  const val AUTO_NEARBY = "auto:nearby"
  /** Rules on opening another app. Personal: asked per app. */
  const val AUTO_APPS = "auto:apps"
  /** Rules on a new screenshot or camera photo (the picture is passed on). Personal: asked per app. */
  const val AUTO_MEDIA = "auto:media"
  /** Rules that start Claude in the background (at most 3 a day). Personal; never for received apps. */
  const val AUTO_CLAUDE = "auto:claude"
  /** Seeing and switching every app's rules (the Automations app). Personal; never for received apps. */
  const val AUTO_MANAGE = "auto:manage"
  /** hatch.share.link: publishes one of the owner's apps and hands the app its link. Personal; never for received apps. */
  const val SHARE_LINKS = "shareLinks"
  /** Reading what was copied (expo-clipboard's get* calls). Personal: asked per app, for the owner's own apps too. */
  const val CLIPBOARD = "clipboard"

  /** Locked for received apps until allowed. */
  val LOCKED = setOf(SHELL, FILES, BLE, NEARBY, WIFI_DIRECT, NET, START_INTENT, OPEN_APPS, LOCATION, CAMERA, MIC, CONTACTS, CALENDAR, ASK, DATA, HEALTH, CALENDAR_WRITE, PHOTOS, AUTO, AUTO_PHONE)
  /** Never granted to a received app. */
  val NEVER = setOf(SHELL, AUTO_CLAUDE, AUTO_MANAGE, SHARE_LINKS)
  /** Personal data: asked per app, for the owner's own apps too. */
  val PERSONAL = setOf(HEALTH, CALENDAR, CALENDAR_WRITE, CONTACTS, PHOTOS, AUTO_PLACE, AUTO_NEARBY, AUTO_APPS, AUTO_MEDIA, AUTO_CLAUDE, AUTO_MANAGE, NOTIFICATION_LOG, SHARE_LINKS, CLIPBOARD)

  fun isPersonal(capability: String): Boolean =
    capability in PERSONAL ||
      (capability.startsWith(NOTIFICATIONS_PREFIX) && capability.length > NOTIFICATIONS_PREFIX.length) ||
      isHealthKind(capability)

  fun health(kind: String) = HEALTH_PREFIX + kind
  fun isHealthKind(capability: String) = capability.startsWith(HEALTH_PREFIX) && capability.removePrefix(HEALTH_PREFIX) in HEALTH_KINDS

  /** Saved "Always" for [capability]; the old "health" grant covers every health kind. */
  private fun savedHas(json: JSONObject, capability: String): Boolean =
    json.optBoolean(capability, false) || (isHealthKind(capability) && json.optBoolean(HEALTH, false))

  /**
   * What the ask shows for several capabilities at once: health kinds become
   * one "health:steps,sleep" (Copy names them together). Anything else is
   * asked on its own, so only [capabilities].first() is shown.
   */
  fun askLabel(capabilities: List<String>): String =
    if (capabilities.size > 1 && capabilities.all { isHealthKind(it) }) {
      HEALTH_PREFIX + HEALTH_KINDS.filter { health(it) in capabilities }.joinToString(",")
    } else capabilities.first()

  private const val LOCAL_SESSION = "local:"
  /** A call that asked keeps waiting this long while its app starts again. A bound, not a measured time. */
  private const val RESTART_WAIT_MS = 5_000L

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
  suspend fun checkGrant(instanceId: String, capability: String): Boolean = checkFor(instanceId, null, capability)

  /**
   * The app a call is made for: the received app the instance belongs to, or,
   * in a local instance, the app id its facade claims. Null if there is none
   * (a spare instance, a bad id, or a local call that names no app).
   */
  fun appIdFor(instanceId: String, claimedAppId: String?): String? {
    val id = if (Instances.isLocked(instanceId)) Instances.appIdOf(instanceId) else claimedAppId
    return id?.takeIf { HatchPaths.isValidId(it) }
  }

  /**
   * [checkGrant] that also covers personal data for local apps: pass the
   * calling app's id ([claimedAppId], ignored for received apps). Personal
   * capabilities are asked for once per app, local or received.
   *
   * [alsoAsk]: more capabilities of the same kind the app is known to use
   * (the health kinds its code reads). If [capability] needs asking, the one
   * ask names those not decided yet too, and the answer covers all of them.
   */
  suspend fun checkFor(instanceId: String, claimedAppId: String?, capability: String, alsoAsk: Collection<String> = emptyList()): Boolean {
    val locked = Instances.isLocked(instanceId)
    if (!locked && (claimedAppId == null || !isPersonal(capability))) return true
    val appId = appIdFor(instanceId, claimedAppId) ?: return false // a spare, or an instance being torn down
    if (locked && capability in NEVER) {
      showNever(appId)
      return false
    }
    val ctx = Foreground.application ?: return false
    if (capability !in LOCKED && !isPersonal(capability) && capability.isNotEmpty()) {
      Log.w(TAG, "unknown capability $capability: treated as locked")
    }
    val json = saved(ctx, appId)
    if (savedHas(json, capability)) return true
    val sessionKey = if (locked) instanceId else LOCAL_SESSION + appId
    synchronized(this) { session[sessionKey]?.get(capability) }?.let { return it }

    // Same-kind extras not decided yet (no Always, no answer this run) join the ask.
    val asked = (listOf(capability) + alsoAsk.filter { it != capability && isHealthKind(it) && isHealthKind(capability) })
      .distinct()
      .filter { it == capability || (!savedHas(json, it) && synchronized(this) { session[sessionKey]?.get(it) } == null) }
    val key = "$sessionKey|${asked.sorted().joinToString("+")}"
    val (deferred, mine) = synchronized(this) {
      val existing = pending[key]
      if (existing != null) existing to false
      else CompletableDeferred<Boolean>().also { pending[key] = it } to true
    }
    if (mine) {
      main.post { ask(ctx, sessionKey, appId, asked, deferred) }
    }
    val yes = try {
      deferred.await()
    } finally {
      synchronized(this) { if (pending[key] === deferred) pending.remove(key) }
    }
    // The library behind it comes with a new instance: this one is about to go, so its call waits for that.
    if (yes && locked && Instances.allowChanged(appId, capability, true)) delay(RESTART_WAIT_MS)
    return yes
  }

  /** Callback form of [checkGrant] for code that is not in a coroutine. */
  @JvmStatic
  fun checkGrantAsync(instanceId: String, capability: String, done: (Boolean) -> Unit) {
    scope.launch { done(checkGrant(instanceId, capability)) }
  }

  /** No prompt: true only if already allowed (local, Always, or Allow once this run). */
  fun isGranted(instanceId: String, capability: String): Boolean = isGrantedFor(instanceId, null, capability)

  /** [isGranted] for personal data too (see [checkFor]). */
  fun isGrantedFor(instanceId: String, claimedAppId: String?, capability: String): Boolean {
    val locked = Instances.isLocked(instanceId)
    if (!locked && (claimedAppId == null || !isPersonal(capability))) return true
    val appId = appIdFor(instanceId, claimedAppId) ?: return false
    if (locked && capability in NEVER) return false
    val ctx = Foreground.application ?: return false
    if (savedHas(saved(ctx, appId), capability)) return true
    val sessionKey = if (locked) instanceId else LOCAL_SESSION + appId
    return synchronized(this) { session[sessionKey]?.get(capability) == true }
  }

  /** Forget per-run answers (Allow once / No) when an app's instance ends. */
  @Synchronized
  fun endSession(instanceId: String) {
    session.remove(instanceId)
  }

  /** Forget per-run answers of one app (its screen closed), local or received. */
  @Synchronized
  fun endAppSession(appId: String) {
    session.remove(LOCAL_SESSION + appId)
    session.remove(Instances.RECEIVED_PREFIX + appId)
  }

  /** Saved grants of an app, as {capability: true}. */
  fun saved(context: Context, appId: String): JSONObject = try {
    val f = file(context, appId)
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    JSONObject()
  }

  fun revoke(context: Context, appId: String, capability: String?) {
    forget(context, appId, capability)
    // An app from someone else that is open loses the library too, not only the answer.
    for (c in if (capability == null) GatedModules.CAPABILITIES else setOf(capability)) if (Instances.allowChanged(appId, c, false)) break
  }

  @Synchronized
  private fun forget(context: Context, appId: String, capability: String?) {
    val json = saved(context, appId)
    if (capability == null) json.keys().asSequence().toList().forEach { json.remove(it) } else json.remove(capability)
    write(context, appId, json)
    // An "Allow once" still running ends too: the next use asks again.
    for (key in listOf(LOCAL_SESSION + appId, Instances.RECEIVED_PREFIX + appId)) {
      if (capability == null) session.remove(key) else session[key]?.remove(capability)
    }
  }

  /**
   * "Permissions" in the app's menu: what this app was allowed ("Always"),
   * ticked, and what it was refused in this run, not ticked. Untick to take back
   * (the next use asks again); tick a refused one to be asked now.
   */
  fun manage(activity: Activity, appId: String, done: () -> Unit = {}) {
    val ctx = activity.applicationContext
    val json = saved(ctx, appId)
    val caps = json.keys().asSequence().filter { json.optBoolean(it, false) }.sorted().toList()
    val sessionKey = if (ReceivedApps.isReceived(ctx, appId)) Instances.RECEIVED_PREFIX + appId else LOCAL_SESSION + appId
    val denied = synchronized(this) {
      session[sessionKey].orEmpty().filter { (cap, allowed) -> !allowed && !savedHas(json, cap) }.keys.sorted()
    }
    val name = appName(ctx, appId)
    val b = Dialogs.builder(activity).setTitle(Copy.grantsTitle(name))
    if (caps.isEmpty() && denied.isEmpty()) {
      b.setMessage(Copy.grantsEmpty(name)).setPositiveButton(Copy.GRANTS_DONE) { _, _ -> }
      b.setOnDismissListener { done() }
      b.show()
      return
    }
    val checked = BooleanArray(caps.size + denied.size) { it < caps.size }
    val labels = caps.map { Copy.grantLabel(ctx, it) } + denied.map { Copy.grantsRetry(ctx, it) }
    var retry = emptyList<String>()
    b.setMultiChoiceItems(labels.toTypedArray<CharSequence>(), checked) { _, i, on -> checked[i] = on }
      .setPositiveButton(Copy.GRANTS_DONE) { _, _ ->
        caps.forEachIndexed { i, cap -> if (!checked[i]) revoke(ctx, appId, cap) }
        retry = denied.filterIndexed { i, _ -> checked[caps.size + i] }
      }
      .setOnDismissListener {
        if (retry.isEmpty()) done()
        else scope.launch {
          // One ask for the health kinds, as on first use; the others one by one.
          val (health, other) = retry.partition { isHealthKind(it) }
          val allowed = ArrayList<String>()
          for (caps in listOf(health).filter { it.isNotEmpty() } + other.map { listOf(it) }) {
            // The "No" stays until the owner answers, so the app's own calls meanwhile are refused, not asked.
            // It is gone when the app closed: the next use asks by itself.
            if (synchronized(this@Grants) { caps.any { session[sessionKey]?.get(it) != false } }) continue
            val answer = CompletableDeferred<Boolean>()
            ask(ctx, sessionKey, appId, caps, answer)
            if (answer.await()) allowed.addAll(caps)
          }
          // An open app from someone else gets the library too (see checkFor); one new start is enough for all.
          for (c in allowed) if (Instances.allowChanged(appId, c, true)) break
          done()
        }
      }
      .show()
  }

  /**
   * What this app was allowed ("Always"), and what it was refused in this run: for "What it can use"
   * in its place. {capability, name, about, on}.
   */
  fun uses(context: Context, appId: String): List<Map<String, Any?>> {
    val json = saved(context, appId)
    val allowed = json.keys().asSequence().filter { json.optBoolean(it, false) }.sorted().toList()
    val key = sessionKey(context, appId)
    val refused = synchronized(this) {
      session[key].orEmpty().filter { (cap, yes) -> !yes && !savedHas(json, cap) }.keys.sorted()
    }
    return (allowed.map { it to true } + refused.map { it to false }).map { (cap, on) ->
      mapOf("capability" to cap, "name" to Copy.grantLabel(context, cap), "about" to Copy.row(context, cap)?.second, "on" to on)
    }
  }

  /** Asks for something it was refused, or that was taken back, now. True when it may. */
  suspend fun askAgain(context: Context, appId: String, capability: String): Boolean {
    val key = sessionKey(context, appId)
    if (capability in NEVER && key.startsWith(Instances.RECEIVED_PREFIX)) return false
    val answer = CompletableDeferred<Boolean>()
    main.post { ask(context, key, appId, listOf(capability), answer) }
    val yes = answer.await()
    // An open app from someone else gets the library too (see checkFor).
    if (yes) Instances.allowChanged(appId, capability, true)
    return yes
  }

  private fun sessionKey(context: Context, appId: String) =
    (if (ReceivedApps.isReceived(context, appId)) Instances.RECEIVED_PREFIX else LOCAL_SESSION) + appId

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
    ReceivedApps.displayName(context, appId)

  /** The received app's own screen if it is showing, else whatever Hatch screen is. */
  private fun dialogHost(appId: String): Activity? {
    val own = MiniAppActivity.running[appId]?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
    val cur = Foreground.current()
    return if (own != null && cur === own) own else cur
  }

  /**
   * [sessionKey]: where "Allow once" and "No" are kept for this run (see [checkFor]).
   * [capabilities]: asked together, one answer for all (the first is the one the call needs).
   */
  private fun ask(context: Context, sessionKey: String, appId: String, capabilities: List<String>, result: CompletableDeferred<Boolean>) {
    val activity = dialogHost(appId)
    if (activity == null) {
      // Nobody to ask (Hatch is in the background): the answer is no, and it asks again later.
      result.complete(false)
      return
    }
    fun answer(allowed: Boolean, always: Boolean) {
      synchronized(this) {
        val s = session.getOrPut(sessionKey) { HashMap() }
        capabilities.forEach { s[it] = allowed }
      }
      if (always && allowed) {
        synchronized(this) {
          val json = saved(context, appId)
          capabilities.forEach { json.put(it, true) }
          write(context, appId, json)
        }
      }
      result.complete(allowed)
    }
    try {
      val name = appName(context, appId)
      val label = askLabel(capabilities)
      val dialog = AskView.dialog(activity, appId, name, Copy.askTitleFor(activity, name, label), Copy.row(activity, label), ::answer)
      dialog.setOnCancelListener { answer(false, false) }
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
