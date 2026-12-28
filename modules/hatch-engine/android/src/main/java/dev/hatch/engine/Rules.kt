package dev.hatch.engine

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.workDataOf
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import dev.hatch.launcher.NotificationLog
import dev.hatch.runtime.Foreground
import dev.hatch.runtime.Grants
import dev.hatch.runtime.GroupsEngine
import dev.hatch.runtime.HatchPaths
import dev.hatch.runtime.Instances
import dev.hatch.runtime.Journal
import dev.hatch.runtime.ReceivedApps
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

/**
 * Rules (SPEC 6.9): Tasker for every app, run by Android with no screen, in
 * Hatch's app process.
 *
 * Where rules come from (every rule belongs to an app):
 *  - code rules: each app's rules.json, checked and compiled by hatchd into
 *    files/hatch/rules/code.json (hatchd/src/rules.mjs). Read only here.
 *  - runtime rules: set by an app's code (hatch.automations.set), kept here in
 *    files/hatch/rules/runtime/<app>.json.
 * A rule's key is "<app>/<id>" (code) or "<app>/~<id>" (runtime).
 *
 * What this keeps (one writer: this process): rules/state.json (switches,
 * last runs, what the watchers saw), rules/places.json, rules/runs.jsonl.
 *
 * Watchers (RuleWatchers.kt) arm only what the enabled rules and the live
 * subscriptions need. The alarm service runs timed rules, and RuleWorker
 * (expedited WorkManager) runs other rules;
 * states, notify, write, open and the phone steps are Kotlin; only `action`
 * steps start React (the headless task "HatchAutomation").
 */
object Rules {
  internal const val TAG = "HatchRules"
  internal const val CHANNEL = "automations"
  /** Silent: it only says that something runs. */
  private const val RUNNING_CHANNEL = "automationsRunning"
  /** Time-like triggers: one alarm covers them all. */
  internal val TIMED = setOf("time", "once", "interval", "sun", "calendar")
  /** Set to a time of day: "Do Not Disturb at 22:00" must not come on at noon. Intervals and one-offs run whenever they can. */
  private val CLOCK = setOf("time", "sun", "calendar")
  /** A missed time of day (phone off) still runs up to this late. */
  private const val LATE_LIMIT_MS = 30 * 60 * 1000L
  private const val ACTION_WAIT_MS = 12_000L
  private const val REACT_START_MS = 30_000L
  /** Limits (SPEC 6.9 "Loops and limits"). */
  const val PER_RULE_HOUR = 30
  const val TOTAL_HOUR = 120
  const val MAX_DEPTH = 3
  const val DEFAULT_COOLDOWN_MIN = 1

  internal val main = Handler(Looper.getMainLooper())
  @Volatile internal var app: Context? = null
  /** The enabled rules, as last synced. */
  @Volatile internal var cache: List<JSONObject> = emptyList()
  /** Runs in progress: data written meanwhile starts no data rule (no loops). */
  internal val running = AtomicInteger(0)
  private val results = ConcurrentHashMap<String, CompletableDeferred<String>>()
  private val dueLock = Mutex()

  // ---- files -------------------------------------------------------------------

  internal fun dir(ctx: Context) = File(ctx.filesDir, "hatch/rules").apply { mkdirs() }
  private fun registryFile(ctx: Context) = File(dir(ctx), "code.json")
  private fun runtimeDir(ctx: Context) = File(dir(ctx), "runtime").apply { mkdirs() }
  private fun stateFile(ctx: Context) = File(dir(ctx), "state.json")
  internal fun placesFile(ctx: Context) = File(dir(ctx), "places.json")
  private fun runsFile(ctx: Context) = File(dir(ctx), "runs.jsonl")

  internal fun readJson(f: File): JSONObject = try {
    if (f.isFile) JSONObject(f.readText()) else JSONObject()
  } catch (_: Exception) {
    JSONObject()
  }

  internal fun writeJson(f: File, o: JSONObject) {
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(o.toString())
    if (!tmp.renameTo(f)) {
      f.delete()
      tmp.renameTo(f)
    }
  }

  @Synchronized
  internal fun state(ctx: Context): JSONObject = readJson(stateFile(ctx))

  @Synchronized
  internal fun updateState(ctx: Context, fn: (JSONObject) -> Unit) {
    val s = state(ctx)
    fn(s)
    writeJson(stateFile(ctx), s)
  }

  internal fun obj(s: JSONObject, key: String): JSONObject = s.optJSONObject(key) ?: JSONObject().also { s.put(key, it) }

  // ---- the rules ----------------------------------------------------------------

  internal fun typeOf(r: JSONObject) = r.optJSONObject("when")?.optString("type") ?: ""
  internal fun keyOf(r: JSONObject) = r.optString("key")
  internal fun appOf(r: JSONObject) = r.optString("app")

  /** Every rule on the phone, code and runtime, with key, app, source, received and caps. */
  fun all(ctx: Context): List<JSONObject> {
    val out = ArrayList<JSONObject>()
    val reg = readJson(registryFile(ctx)).optJSONArray("rules") ?: JSONArray()
    for (i in 0 until reg.length()) {
      val r = reg.optJSONObject(i) ?: continue
      if (r.optString("key").isEmpty() || !HatchPaths.isValidId(appOf(r))) continue
      // An app from someone else counts as received here, whatever hatchd wrote.
      if (ReceivedApps.isReceived(ctx, appOf(r))) r.put("received", true)
      r.put("caps", JSONArray(capsOf(r, r.optBoolean("received"))))
      out.add(r)
    }
    for (f in runtimeDir(ctx).listFiles().orEmpty()) {
      val app = f.name.removeSuffix(".json")
      if (!f.name.endsWith(".json") || !HatchPaths.isValidId(app) || !File(HatchPaths.appDir(app), "app.json").isFile) continue
      val list = readJson(f).optJSONArray("rules") ?: continue
      val received = isReceived(ctx, app)
      for (i in 0 until list.length()) {
        val r = list.optJSONObject(i) ?: continue
        val id = r.optString("id")
        if (id.isEmpty() || r.optJSONObject("when") == null) continue
        r.put("key", "$app/~$id").put("app", app).put("source", "runtime")
        if (received) r.put("received", true)
        r.put("caps", JSONArray(capsOf(r, received)))
        out.add(r)
      }
    }
    return out
  }

  fun find(ctx: Context, key: String): JSONObject? = all(ctx).firstOrNull { keyOf(it) == key }

  /** On: the newest of the rule's own on/onAt (rules.json, the bar) and the switch (Automations). */
  fun isOn(r: JSONObject, overrides: JSONObject): Boolean {
    val o = overrides.optJSONObject(keyOf(r))
    if (o != null && o.has("on") && o.optLong("t") > r.optLong("onAt", 0L)) return o.optBoolean("on")
    return r.optBoolean("on", true)
  }

  internal fun enabled(ctx: Context): List<JSONObject> {
    val overrides = state(ctx).optJSONObject("overrides") ?: JSONObject()
    return all(ctx).filter { isOn(it, overrides) }
  }

  /** The switch, from the Automations app or "Stop this" on a notification. */
  @Synchronized
  fun setOn(ctx: Context, key: String, on: Boolean) {
    val rule = find(ctx, key)
    if (rule != null && isOn(rule, state(ctx).optJSONObject("overrides") ?: JSONObject()) == on) return
    updateState(ctx) { s -> obj(s, "overrides").put(key, JSONObject().put("on", on).put("t", System.currentTimeMillis())) }
    sync(ctx)
  }

  /** An app's own rules from its code (hatch.automations.set): replaces them all. Validated by the host (core.mjs). */
  @Synchronized
  fun setRuntime(ctx: Context, app: String, rules: JSONArray) {
    val f = File(runtimeDir(ctx), "$app.json")
    if (rules.length() == 0) f.delete() else writeJson(f, JSONObject().put("rules", rules).put("t", System.currentTimeMillis()))
    sync(ctx)
  }

  internal fun isReceived(ctx: Context, app: String): Boolean = ReceivedApps.isReceived(ctx, app)

  internal fun isLocalApp(ctx: Context, app: String): Boolean =
    HatchPaths.isValidId(app) && File(HatchPaths.appDir(app), "app.json").isFile && !isReceived(ctx, app)

  /**
   * Mirror of core.mjs capsOf: Hatch's own grants a rule needs. The Android
   * settings it needs (notification access, usage access for appOpened from
   * anywhere, location...) are RuleAccess.of; both show in list() and on Done.
   */
  fun capsOf(r: JSONObject, received: Boolean): List<String> {
    val caps = sortedSetOf<String>()
    if (received) caps.add(Grants.AUTO)
    val t = r.optJSONObject("when") ?: JSONObject()
    when (t.optString("type")) {
      "place" -> caps.add(if (t.optString("kind").isNotEmpty()) Grants.AUTO_NEARBY else Grants.AUTO_PLACE)
      "appOpened", "appClosed" -> caps.add(Grants.AUTO_APPS)
      "notification" -> caps.add(Grants.NOTIFICATIONS_PREFIX + t.optString("package"))
      "calendar" -> caps.add(Grants.CALENDAR)
      "media" -> caps.add(Grants.AUTO_MEDIA)
    }
    val ifs = r.optJSONArray("if") ?: JSONArray()
    for (i in 0 until ifs.length()) if (ifs.optJSONObject(i)?.optString("type") == "place") caps.add(Grants.AUTO_PLACE)
    val steps = r.optJSONArray("do") ?: JSONArray()
    for (i in 0 until steps.length()) {
      val s = steps.optJSONObject(i) ?: continue
      val type = s.optString("type")
      if (type == "claude") caps.add(Grants.AUTO_CLAUDE)
      if (type == "claude" && readsLog(s)) caps.add(Grants.NOTIFICATION_LOG)
      if (received && (type in setOf("dnd", "ringer", "volume", "torch", "play") || (type == "speak" && s.has("volume")))) caps.add(Grants.AUTO_PHONE)
      if (received && (type == "timer" || type == "alarm" || (type == "open" && s.has("package")))) caps.add(Grants.OPEN_APPS)
    }
    return caps.toList()
  }

  /** A claude step with "with": ["notifications"]: Claude gets the last day's notifications (NotificationLog). */
  internal fun readsLog(s: JSONObject): Boolean {
    val w = s.optJSONArray("with") ?: return false
    return (0 until w.length()).any { w.optString(it) == "notifications" }
  }

  private fun usesLog(r: JSONObject): Boolean {
    val steps = r.optJSONArray("do") ?: return false
    return (0 until steps.length()).any { i -> steps.optJSONObject(i)?.let { it.optString("type") == "claude" && readsLog(it) } == true }
  }

  private fun instanceFor(ctx: Context, app: String) = if (isReceived(ctx, app)) Instances.RECEIVED_PREFIX + app else Instances.LOCAL

  /** The capabilities of a rule that are not allowed yet (no prompt; askPending asks). */
  fun missing(ctx: Context, r: JSONObject): List<String> {
    val app = appOf(r)
    val inst = instanceFor(ctx, app)
    val caps = r.optJSONArray("caps") ?: JSONArray(capsOf(r, isReceived(ctx, app)))
    return (0 until caps.length()).map { caps.optString(it) }.filter { it.isNotEmpty() && !Grants.isGrantedFor(inst, app, it) }
  }

  // ---- process start and changes ------------------------------------------------

  /** Hatch's app process started (HatchEnginePackage). Not in ":engine". */
  fun init(application: Application) {
    if (app != null) return
    val ctx = application.applicationContext
    app = ctx
    RuleWatchers.install(ctx)
    Thread({ sync(ctx) }, "hatch-rules-sync").start()
  }

  /** hatchd changed the registry (EngineV2 read "@@hatch:automations"); from any Hatch process. */
  fun changed(ctx: Context) {
    ctx.sendBroadcast(Intent(ctx, RuleReceiver::class.java).setAction(RuleWatchers.ACTION_CHANGED))
  }

  /** Re-arms everything: the alarm and every watcher the enabled rules and live subscriptions need. Idempotent. */
  @Synchronized
  fun sync(ctx: Context) {
    val list = scheduledRules(ctx)
    cache = list
    // The notification log runs only while a rule reads it, or an app reads some app's history.
    NotificationLog.all = list.any { usesLog(it) }
    if (!NotificationLog.all && NotificationLog.sources(ctx).isEmpty()) NotificationLog.clear(ctx)
    val types = (list.map { typeOf(it) } + Subs.types()).toSet()
    try {
      RuleWatchers.arm(ctx, list, types)
    } catch (e: Exception) {
      Log.w(TAG, "arming failed", e)
    }
    RuleAccess.write(ctx)
    Log.i(TAG, "synced ${list.size} rules, ${Subs.count()} live: ${types.joinToString()}")
    changeListeners.forEach { runCatching { it() } }
  }

  // ---- time ----------------------------------------------------------------------

  internal val zone: ZoneId get() = ZoneId.systemDefault()

  private fun daysOf(t: JSONObject): Set<Int> = t.optJSONArray("days")?.let { a -> (0 until a.length()).map { a.optInt(it) }.toSet() } ?: emptySet()

  /** The first fire time of a time-like trigger after [after] (ms), or null. */
  fun nextFire(ctx: Context, r: JSONObject, after: Long): Long? {
    val t = r.optJSONObject("when") ?: return null
    return when (t.optString("type")) {
      "time" -> {
        val parts = t.optString("at").split(":")
        val time = try { LocalTime.of(parts[0].toInt(), parts[1].toInt()) } catch (_: Exception) { return null }
        val days = daysOf(t)
        val start = Instant.ofEpochMilli(after).atZone(zone).toLocalDate()
        for (i in 0..8) {
          val d = start.plusDays(i.toLong())
          if (days.isNotEmpty() && d.dayOfWeek.value !in days) continue
          val ms = d.atTime(time).atZone(zone).toInstant().toEpochMilli()
          if (ms > after) return ms
        }
        null
      }
      "once" -> {
        val ms = try { LocalDateTime.parse(t.optString("at")).atZone(zone).toInstant().toEpochMilli() } catch (_: Exception) { return null }
        if (ms > after) ms else null
      }
      "interval" -> {
        val minutes = t.optLong("minutes", 0L)
        if (minutes !in 15L..10_080L) null else after + minutes * 60_000L
      }
      "sun" -> {
        val where = RuleWatchers.where(ctx) ?: return null
        Sun.next(t.optString("event"), t.optInt("offset", 0), daysOf(t), after, where.first, where.second, zone)
      }
      "calendar" -> RuleWatchers.nextCalendar(ctx, t, after)?.first
      else -> null
    }
  }

  /**
   * The rules that are on, each timed one with its cursor saved ("schedules": it counts from `after`), before
   * its first run too. An app that sets the same rule on every open moves nothing; a new or changed trigger
   * counts from now, so a one-off already in the past stays quiet.
   */
  @Synchronized
  private fun scheduledRules(ctx: Context): List<JSONObject> {
    val rules = all(ctx)
    val state = state(ctx)
    val overrides = obj(state, "overrides")
    val schedules = obj(state, "schedules")
    val before = schedules.toString()
    val now = System.currentTimeMillis()
    val timed = rules.filter { typeOf(it) in TIMED }.associateBy(::keyOf)
    // Right after a boot the apps' folder may not be there yet: their rules are not gone.
    if (HatchPaths.apps.isDirectory) for (key in schedules.keys().asSequence().toList()) {
      if (key !in timed) schedules.remove(key)
    }
    for ((key, rule) in timed) {
      val trigger = rule.getJSONObject("when").toString()
      val saved = schedules.optJSONObject(key)
      if (saved?.optString("trigger") == trigger) continue
      // "last": from before cursors were kept.
      val after = state.optJSONObject("last")?.optLong(key)?.takeIf { it > 0 } ?: now
      schedules.put(key, JSONObject().put("trigger", trigger).put("after", after))
      state.optJSONObject("last")?.remove(key)
    }
    if (schedules.toString() != before) writeJson(stateFile(ctx), state)
    return rules.filter { isOn(it, overrides) }
  }

  private fun scheduleAfter(r: JSONObject, st: JSONObject): Long? {
    val key = keyOf(r)
    val saved = st.optJSONObject("schedules")?.optJSONObject(key) ?: return null
    if (saved.optString("trigger") != r.optJSONObject("when")?.toString()) return null
    if (saved.optBoolean("done")) return null
    val switched = st.optJSONObject("overrides")?.optJSONObject(key)?.optLong("t") ?: 0L
    return maxOf(saved.optLong("after"), r.optLong("onAt"), switched)
  }

  private data class Slot(val at: Long, val title: String? = null)

  private fun nextSlot(ctx: Context, r: JSONObject, st: JSONObject, now: Long): Slot? {
    val after = scheduleAfter(r, st) ?: return null
    if (typeOf(r) == "calendar") {
      val trigger = r.getJSONObject("when")
      val event = RuleWatchers.nextCalendar(ctx, trigger, after)
        // An old cursor with no matching event in its query window must not strand the schedule.
        ?: RuleWatchers.nextCalendar(ctx, trigger, maxOf(after, now - 86_400_000L))
        ?: return null
      return Slot(event.first, event.second)
    }
    return nextFire(ctx, r, after)?.let { Slot(it) }
  }

  internal fun nextScheduled(ctx: Context, r: JSONObject, st: JSONObject, now: Long): Long? =
    nextSlot(ctx, r, st, now)?.at

  /** Advance before dispatch to avoid repeating an action's side effects after a restart. */
  @Synchronized
  private fun claimDue(ctx: Context, key: String, now: Long): Pair<JSONObject, Slot>? {
    val rule = find(ctx, key) ?: return null
    val state = state(ctx)
    if (!isOn(rule, obj(state, "overrides"))) return null
    val slot = nextSlot(ctx, rule, state, now)?.takeIf { it.at <= now } ?: return null
    val schedule = state.getJSONObject("schedules").getJSONObject(key)
    if (typeOf(rule) == "once") schedule.put("done", true) // for good: in another time zone the same hour comes again
    // After days off, a time that has just passed is still found behind the ones long missed.
    else schedule.put("after", if (missed(rule, slot, now)) now - LATE_LIMIT_MS else System.currentTimeMillis())
    writeJson(stateFile(ctx), state)
    return rule to slot
  }

  private fun missed(r: JSONObject, slot: Slot, now: Long) = typeOf(r) in CLOCK && now - slot.at > LATE_LIMIT_MS

  /**
   * The alarm rang: runs what is due, in the order it was due (Do Not Disturb on, then off), each rule
   * once however often it was missed, and arms the next alarm. A rule that asks Claude can take an hour,
   * so it runs beside the others: they and the next alarm do not wait for it. Returns when all are done.
   */
  suspend fun runDue(ctx: Context, woke: Long) = coroutineScope {
    dueLock.withLock {
      try {
        val now = System.currentTimeMillis()
        val rules = scheduledRules(ctx)
        val st = state(ctx)
        val due = rules.mapNotNull { r -> nextScheduled(ctx, r, st, now)?.takeIf { it <= now }?.let { it to keyOf(r) } }.sortedBy { it.first }
        for ((_, key) in due) {
          val (rule, slot) = claimDue(ctx, key, now) ?: continue
          if (missed(rule, slot, now)) {
            log(ctx, JSONObject().put("key", key).put("app", appOf(rule)).put("name", rule.optString("name")).put("skipped", "missed").put("due", slot.at))
            continue
          }
          val vars = HashMap<String, String>()
          slot.title?.let { vars["title"] = it; vars["event"] = it }
          val info = JSONObject().put("why", typeOf(rule)).put("due", slot.at).put("woke", woke)
          if (asksClaude(rule)) launch { fire(ctx, rule, vars, info) } else fire(ctx, rule, vars, info)
        }
      } finally {
        sync(ctx)
      }
    }
  }

  private fun asksClaude(r: JSONObject): Boolean {
    val steps = r.optJSONArray("do") ?: return false
    return (0 until steps.length()).any { steps.optJSONObject(it)?.optString("type") == "claude" }
  }

  // ---- events: rules and live subscriptions ------------------------------------------

  /**
   * Something happened (a watcher saw it). [test] says whether a trigger of
   * [type] matches, and with which values. Matching rules are queued; live
   * subscriptions of open apps are told now.
   */
  fun signal(ctx: Context, type: String, vars: Map<String, String>, depth: Int = 0, test: (JSONObject) -> Map<String, String>?) {
    for (r in cache) {
      if (typeOf(r) != type) continue
      val t = r.optJSONObject("when") ?: continue
      val got = try { test(t) } catch (_: Exception) { null } ?: continue
      fireLater(ctx, r, vars + got, type, depth)
    }
    Subs.signal(type, vars, test)
  }

  fun fireLater(ctx: Context, r: JSONObject, vars: Map<String, String>, why: String, depth: Int = 0) {
    val data = workDataOf("mode" to "fire", "key" to keyOf(r), "vars" to JSONObject(vars).toString(), "why" to why, "depth" to depth)
    enqueue(ctx, data, "hatch-rule-${keyOf(r)}")
  }

  /** "Run now" from Automations or the app itself: no trigger, states still checked. */
  fun runNow(ctx: Context, key: String) =
    enqueue(ctx, workDataOf("mode" to "fire", "key" to key, "vars" to "{}", "why" to "manual", "manual" to true), "hatch-rule-$key")

  // ---- limits --------------------------------------------------------------------

  /** Null when the rule may run now, else why not. Records the run when it may. */
  @Synchronized
  private fun take(ctx: Context, r: JSONObject, manual: Boolean): String? {
    val key = keyOf(r)
    val now = System.currentTimeMillis()
    var why: String? = null
    updateState(ctx) { s ->
      val hist = obj(s, "hist")
      val mine = hist.optJSONArray(key) ?: JSONArray()
      val recent = (0 until mine.length()).map { mine.optLong(it) }.filter { now - it < 3_600_000L }
      val total = hist.keys().asSequence().sumOf { k -> hist.optJSONArray(k)?.let { a -> (0 until a.length()).count { now - a.optLong(it) < 3_600_000L } } ?: 0 }
      val cooldown = r.optInt("cooldown", if (typeOf(r) in TIMED) 0 else DEFAULT_COOLDOWN_MIN) * 60_000L
      why = when {
        !manual && cooldown > 0 && recent.isNotEmpty() && now - recent.max() < cooldown -> "cooldown"
        recent.size >= PER_RULE_HOUR -> "too often"
        total >= TOTAL_HOUR -> "too many this hour"
        else -> null
      }
      if (why == null) hist.put(key, JSONArray(recent + now))
      // Forget rules that have not run for an hour.
      for (k in hist.keys().asSequence().toList()) {
        val a = hist.optJSONArray(k) ?: continue
        if ((0 until a.length()).none { now - a.optLong(it) < 3_600_000L }) hist.remove(k)
      }
    }
    return why
  }

  // ---- running ---------------------------------------------------------------------

  /** Runs one rule: permissions, limits, states, then its steps. `info` goes into the run log. */
  suspend fun fire(ctx: Context, r: JSONObject, vars: MutableMap<String, String>, info: JSONObject = JSONObject(), depth: Int = 0, manual: Boolean = false) {
    val t0 = SystemClock.elapsedRealtime()
    val cpu0 = Process.getElapsedCpuTime()
    val key = keyOf(r)
    val app = appOf(r)
    val rec = info.put("key", key).put("app", app).put("name", r.optString("name")).put("trigger", typeOf(r)).put("t", System.currentTimeMillis())
    if (info.has("due")) rec.put("lateMs", System.currentTimeMillis() - info.optLong("due"))
    if (depth > MAX_DEPTH) {
      log(ctx, rec.put("skipped", "chain too long"))
      return
    }
    val need = missing(ctx, r)
    if (need.isNotEmpty()) {
      // Asked when the app opens next (askPending), or with Allow in Automations.
      updateState(ctx) { s -> obj(s, "asks").put(app, JSONArray(need)) }
      log(ctx, rec.put("skipped", "needs permission").put("needs", JSONArray(need)))
      return
    }
    take(ctx, r, manual)?.let {
      log(ctx, rec.put("skipped", it))
      return
    }
    running.incrementAndGet()
    try {
      val ifs = r.optJSONArray("if") ?: JSONArray()
      for (i in 0 until ifs.length()) {
        val c = ifs.optJSONObject(i) ?: continue
        if (!RuleStates.holds(ctx, c, app)) {
          rec.put("skipped", "state").put("state", RuleStates.line(c))
          return
        }
      }
      val steps = r.optJSONArray("do") ?: JSONArray()
      val done = JSONArray()
      var ok = true
      for (i in 0 until steps.length()) {
        val s = steps.optJSONObject(i) ?: continue
        val res = try {
          step(ctx, r, i, s, vars, rec, depth)
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          Log.w(TAG, "step ${s.optString("type")} of $key failed", e)
          JSONObject().put("ok", false).put("error", e.toString().take(120))
        }
        res.put("type", s.optString("type"))
        if (!res.optBoolean("ok", true)) ok = false
        done.put(res)
        // A claude answer said there is nothing for this rule (a screenshot that is not a ticket): the rest is skipped.
        if (res.optBoolean("stop")) break
      }
      rec.put("steps", done).put("ok", ok)
    } catch (e: CancellationException) {
      rec.put("ok", false).put("error", "interrupted")
      throw e
    } catch (e: Exception) {
      Log.w(TAG, "rule $key failed", e)
      rec.put("ok", false).put("error", e.toString().take(200))
    } finally {
      running.decrementAndGet()
      rec.put("ms", SystemClock.elapsedRealtime() - t0).put("cpuMs", Process.getElapsedCpuTime() - cpu0)
      log(ctx, rec)
    }
  }

  /** {result} {title} {text} {n} ...: the run's values; unknown names become empty (core.mjs fill). */
  internal fun fill(text: String, vars: Map<String, String>) =
    Regex("\\{([A-Za-z][A-Za-z0-9_]{0,30})\\}").replace(text) { vars[it.groupValues[1]] ?: "" }.replace(Regex("\\s+"), " ").trim()

  private suspend fun step(ctx: Context, r: JSONObject, index: Int, s: JSONObject, vars: MutableMap<String, String>, rec: JSONObject, depth: Int): JSONObject {
    val app = appOf(r)
    val received = r.optBoolean("received") || isReceived(ctx, app)
    return when (s.optString("type")) {
      "action" -> {
        if (received) return JSONObject().put("ok", false).put("error", "received")
        val target = s.optString("app").ifEmpty { app }
        val params = fillParams(s.optJSONObject("params") ?: JSONObject(), vars)
        val res = runAction(ctx, target, s.optString("action"), params, rec, JSONObject(vars.toMap()), keyOf(r))
        vars["result"] = res.optString("text", "")
        JSONObject().put("ok", res.optBoolean("ok")).put("action", s.optString("action")).put("error", res.opt("error")).put("text", res.optString("text").take(80))
      }
      "notify" -> { postNotify(ctx, r, index, s, vars); JSONObject().put("ok", true) }
      "write" -> write(ctx, app, s, vars)
      "open" -> RulePhone.open(ctx, r, s)
      "speak" -> RulePhone.speak(ctx, fill(s.optString("text"), vars), if (s.has("volume")) s.optInt("volume") else null)
      "play" -> RulePhone.play(ctx, r, s, vars)
      "dnd" -> RulePhone.dnd(ctx, s.optString("mode"))
      "ringer" -> RulePhone.ringer(ctx, s.optString("mode"))
      "volume" -> RulePhone.volume(ctx, s.optString("stream"), s.optInt("percent"))
      "torch" -> RulePhone.torch(ctx, s.optBoolean("on", true))
      "timer" -> RulePhone.timer(ctx, r, s.optInt("minutes"), s.optString("label").ifEmpty { null })
      "alarm" -> RulePhone.alarm(ctx, r, s)
      "emit" -> {
        val data = HashMap<String, String>()
        val d = s.optJSONObject("data") ?: JSONObject()
        for (k in d.keys()) data[k] = d.opt(k).let { v -> if (v is String) fill(v, vars) else v.toString() }
        emit(ctx, app, s.optString("name"), data, depth + 1)
        JSONObject().put("ok", true)
      }
      "claude" -> {
        if (received) return JSONObject().put("ok", false).put("error", "received")
        val answer = s.optJSONArray("answer")
        // "with": ["notifications"]: the last day's notifications go with the prompt (the owner allowed notificationLog).
        val notes = if (readsLog(s)) JSONArray(NotificationLog.read(ctx, System.currentTimeMillis() - NotificationLog.KEEP_MS).takeLast(500)) else null
        if (answer != null && answer.length() > 0) RulePhone.answer(ctx, r, s.optString("app").ifEmpty { app }, fill(s.optString("prompt"), vars), answer, vars, notes)
        else RulePhone.claude(ctx, r, s.optString("app").ifEmpty { app }, fill(s.optString("prompt"), vars), notes)
      }
      else -> JSONObject().put("ok", false).put("error", "unknown step")
    }
  }

  /** String params may use the run's values ({result}, {n}, ...). */
  private fun fillParams(p: JSONObject, vars: Map<String, String>): JSONObject {
    val out = JSONObject()
    for (k in p.keys()) {
      val v = p.opt(k)
      out.put(k, if (v is String) fill(v, vars) else v)
    }
    return out
  }

  /** An event from an app (hatch.automations.emit) or an emit step: rules with an "event" trigger, and live subscriptions. */
  fun emit(ctx: Context, fromApp: String, name: String, data: Map<String, String>, depth: Int = 0) {
    val vars = data + mapOf("event" to name, "app" to fromApp)
    signal(ctx, "event", vars, depth) { t ->
      val wantedApp = t.optString("app")
      if (t.optString("name") == name && (if (wantedApp.isEmpty()) true else wantedApp == fromApp)) emptyMap() else null
    }
  }

  // ---- data --------------------------------------------------------------------------

  /** A collection a rule names: `app` (the rule's own app when not given) and the collection. */
  private val COLLECTION = Regex("^[A-Za-z][A-Za-z0-9_.-]{0,47}$")

  /**
   * The number a data state compares: count or sum of a collection's records
   * since a point in time. The data engine keeps the totals (SPEC 6.6): one
   * stored total, or a walk of the time index for the window, never a scan.
   */
  suspend fun measure(ctx: Context, c: JSONObject, ruleApp: String, now: Long = System.currentTimeMillis()): Double {
    val name = c.optString("collection")
    val app = c.optString("app").ifEmpty { ruleApp }
    if (!COLLECTION.matches(name) || !HatchPaths.isValidId(app)) return 0.0
    val q = JSONObject().put("ns", app).put("c", name).put("since", sinceMs(c.optString("since", "today"), now)).put("until", now + 60_000L)
    c.optJSONObject("where")?.let { q.put("where", it) }
    val t = try {
      JSONObject(GroupsEngine.call(ctx, "totals", JSONArray().put(q), null))
    } catch (e: Exception) {
      Log.w(TAG, "data state: ${e.message}")
      return 0.0
    }
    val m = c.optString("measure", "count")
    return if (m.startsWith("sum:")) t.optJSONObject("sum")?.optDouble(m.removePrefix("sum:"), 0.0)?.takeIf { !it.isNaN() } ?: 0.0
    else t.optDouble("count", 0.0)
  }

  private fun same(a: Any?, b: Any?): Boolean = when {
    a is Number && b is Number -> a.toDouble() == b.toDouble()
    a == null || b == null -> false
    else -> a.toString() == b.toString()
  }

  private fun sinceMs(since: String, now: Long): Long {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    return when (since) {
      "hour" -> now - 3_600_000L
      "24h" -> now - 86_400_000L
      "7d" -> now - 7 * 86_400_000L
      "week" -> today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).atStartOfDay(zone).toInstant().toEpochMilli()
      else -> today.atStartOfDay(zone).toInstant().toEpochMilli()
    }
  }

  fun compare(v: Double, op: String, value: Double) = when (op) {
    "<" -> v < value
    "<=" -> v <= value
    ">" -> v > value
    ">=" -> v >= value
    "==" -> v == value
    "!=" -> v != value
    else -> false
  }

  /** One record in the rule's app's personal records (SPEC 6.6); open screens hear it from the engine. */
  private suspend fun write(ctx: Context, app: String, s: JSONObject, vars: Map<String, String>): JSONObject {
    val name = s.optString("collection")
    if (!COLLECTION.matches(name) || !HatchPaths.isValidId(app)) return JSONObject().put("ok", false).put("error", "bad collection")
    val fields = s.optJSONObject("fields") ?: JSONObject()
    val v = JSONObject()
    for (k in fields.keys()) {
      val x = fields.opt(k)
      v.put(k, if (x is String) fill(x, vars) else x)
    }
    val id = java.lang.Long.toString(System.currentTimeMillis(), 36).padStart(9, '0') + UUID.randomUUID().toString().replace("-", "").take(7)
    return try {
      // As the app itself: the engine keeps it in the app's own records.
      GroupsEngine.call(ctx, "put", JSONArray().put(JSONObject().put("c", name).put("id", id).put("v", v).put("at", System.currentTimeMillis())), app)
      JSONObject().put("ok", true)
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "write failed")
    }
  }

  // ---- actions (React) -------------------------------------------------------------------

  /**
   * Runs an app's action with no screen: the shared React instance (started
   * if needed) runs the headless task "HatchAutomation". {ok, text?, error?}.
   * The action gets (params, {event, rule}).
   */
  suspend fun runAction(ctx: Context, appId: String, action: String, params: JSONObject, rec: JSONObject? = null, event: JSONObject = JSONObject(), rule: String = ""): JSONObject {
    // Checked here too: a received app's code never runs in the shared instance.
    if (!isLocalApp(ctx, appId) || appId == "home") return JSONObject().put("ok", false).put("error", "not one of your apps")
    val host = (ctx.applicationContext as? ReactApplication)?.reactHost ?: return JSONObject().put("ok", false).put("error", "no React host")
    val t0 = SystemClock.elapsedRealtime()
    var rc: ReactContext? = withContext(Dispatchers.Main) { host.currentReactContext?.takeIf { it.hasActiveReactInstance() } }
    if (rc == null) {
      withContext(Dispatchers.Main) { host.start() }
      rc = withTimeoutOrNull(REACT_START_MS) {
        var c: ReactContext? = null
        // The context appears before its JS instance is ready ("CatalystInstance not available").
        while (c == null) {
          delay(50)
          c = withContext(Dispatchers.Main) { host.currentReactContext?.takeIf { it.hasActiveReactInstance() } }
        }
        c
      }
      rec?.put("react", "cold")?.put("reactStartMs", SystemClock.elapsedRealtime() - t0)
    } else rec?.put("react", "warm")
    val context = rc ?: return JSONObject().put("ok", false).put("error", "React did not start")
    val callId = UUID.randomUUID().toString()
    val wait = CompletableDeferred<String>()
    results[callId] = wait
    val json = try {
      withContext(Dispatchers.Main) {
        val data = Arguments.createMap().apply {
          putString("callId", callId)
          putString("appId", appId)
          putString("action", action)
          putString("params", params.toString())
          putString("event", event.toString())
          putString("rule", rule)
        }
        HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("HatchAutomation", data, ACTION_WAIT_MS, true))
      }
      // An unanswered action may already have written data. Dispatch it only once.
      withTimeoutOrNull(ACTION_WAIT_MS) { wait.await() }
    } finally {
      results.remove(callId)
    }
    if (json == null) return JSONObject().put("ok", false).put("error", "timeout")
    rec?.put("actionMs", SystemClock.elapsedRealtime() - t0)
    return try { JSONObject(json) } catch (_: Exception) { JSONObject().put("ok", false).put("error", "bad answer") }
  }

  /** From JS (HatchRules.result / HatchEngine.automationResult): the headless task finished. */
  fun result(callId: String, json: String) {
    results[callId]?.complete(json)
  }

  // ---- notifications ------------------------------------------------------------------------

  internal fun notifyId(key: String) = 0x7A00_0000 or (key.hashCode() and 0x00FF_FFFF)

  internal fun channel(nm: NotificationManager) {
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Automations", NotificationManager.IMPORTANCE_DEFAULT)) // notify.auto.channel
    }
  }

  internal fun appName(app: String): String = try {
    JSONObject(File(HatchPaths.appDir(app), "app.json").readText()).optString("name", app)
  } catch (_: Exception) {
    app
  }

  internal fun openIntent(ctx: Context, appId: String?, code: Int): PendingIntent? {
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (appId != null && HatchPaths.isValidId(appId) && File(HatchPaths.appDir(appId), "app.json").isFile) intent.setAction("dev.hatch.OPEN").putExtra("id", appId)
    return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun stopIntent(ctx: Context, key: String, code: Int) = PendingIntent.getBroadcast(
    ctx, code,
    Intent(ctx, RuleReceiver::class.java).setAction(RuleWatchers.ACTION_STOP).putExtra("key", key),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  /**
   * A notification from a rule: titled with the rule's name (or the step's
   * title) and the app it belongs to, with the step's buttons and "Stop this",
   * so the owner always knows where it came from and can turn it off.
   */
  internal fun post(ctx: Context, r: JSONObject, body: String, title: String? = null, open: String? = null, buttons: List<Pair<String, PendingIntent>> = emptyList(), stop: Boolean = true, timeoutMs: Long = 0) {
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    channel(nm)
    val key = keyOf(r)
    val id = notifyId(key)
    val b = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title ?: r.optString("name"))
      .setSubText(appName(appOf(r)))
      .setContentText(body)
      .setStyle(Notification.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setContentIntent(openIntent(ctx, open ?: appOf(r), id))
    if (timeoutMs > 0) b.setTimeoutAfter(timeoutMs)
    for ((label, pi) in buttons.take(2)) b.addAction(Notification.Action.Builder(null, label, pi).build())
    if (stop) b.addAction(Notification.Action.Builder(null, "Stop this", stopIntent(ctx, key, id + 3)).build()) // notify.auto.stop
    try {
      nm.notify(id, b.build())
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  private fun postNotify(ctx: Context, r: JSONObject, stepIndex: Int, s: JSONObject, vars: Map<String, String>) {
    val id = notifyId(keyOf(r))
    val body = fill(s.optString("body"), vars).ifEmpty { "Done" } // bar.done
    val title = s.optString("title").takeIf { it.isNotEmpty() }?.let { fill(it, vars) }
    val btns = s.optJSONArray("buttons") ?: JSONArray()
    val buttons = (0 until minOf(2, btns.length())).mapNotNull { i ->
      val btn = btns.optJSONObject(i) ?: return@mapNotNull null
      val pi = PendingIntent.getBroadcast(
        ctx, id + 1 + i,
        Intent(ctx, RuleReceiver::class.java).setAction(RuleWatchers.ACTION_BUTTON)
          .putExtra("key", keyOf(r)).putExtra("step", stepIndex).putExtra("button", i),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      btn.optString("label") to pi
    }
    post(ctx, r, body, title, s.optString("open").ifEmpty { null }, buttons)
  }

  /** A notification button ran: its action, then the notification shows the answer instead of buttons. */
  suspend fun button(ctx: Context, key: String, stepIndex: Int, index: Int) {
    val r = find(ctx, key) ?: return
    if (r.optBoolean("received")) return
    val btn = r.optJSONArray("do")?.optJSONObject(stepIndex)?.optJSONArray("buttons")?.optJSONObject(index) ?: return
    val rec = JSONObject().put("key", key).put("app", appOf(r)).put("name", r.optString("name")).put("trigger", "button").put("why", "button").put("t", System.currentTimeMillis())
    val t0 = SystemClock.elapsedRealtime()
    val res = runAction(ctx, btn.optString("app").ifEmpty { appOf(r) }, btn.optString("action"), btn.optJSONObject("params") ?: JSONObject(), rec, JSONObject(), key)
    val line = if (res.optBoolean("ok")) res.optString("text").ifEmpty { "Done" } else "That didn't work." // bar.done, bar.error.short
    post(ctx, r, line, stop = false, timeoutMs = 10_000)
    log(ctx, rec.put("ok", res.optBoolean("ok")).put("ms", SystemClock.elapsedRealtime() - t0))
  }

  // ---- plumbing -------------------------------------------------------------------------

  fun enqueue(ctx: Context, data: Data, unique: String) {
    val req = OneTimeWorkRequestBuilder<RuleWorker>()
      .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      .setInputData(data)
      .build()
    WorkManager.getInstance(ctx).enqueueUniqueWork(unique, ExistingWorkPolicy.APPEND_OR_REPLACE, req)
  }

  fun enqueueDue(ctx: Context) = enqueue(ctx, workDataOf("mode" to "due", "woke" to System.currentTimeMillis()), "hatch-rule-due")

  /** Run log listeners (Automations, open apps): told after each line. */
  val logListeners = CopyOnWriteArrayList<(JSONObject) -> Unit>()

  /** Told after each sync: the rule list may have changed (added, removed, switched). */
  val changeListeners = CopyOnWriteArrayList<() -> Unit>()

  @Synchronized
  internal fun log(ctx: Context, rec: JSONObject) {
    if (!rec.has("t")) rec.put("t", System.currentTimeMillis())
    Log.i(TAG, "run $rec")
    try {
      val f = runsFile(ctx)
      val lines = if (f.isFile) f.readLines().takeLast(299) else emptyList()
      f.writeText((lines + rec.toString()).joinToString("\n", postfix = "\n"))
    } catch (_: Exception) {
    }
    note(rec)
    logListeners.forEach { runCatching { it(rec) } }
  }

  /** The run in Hatch's journal: done, or why not. A switch, or a condition that was not met, is no failure and no line. */
  private fun note(rec: JSONObject) {
    val rule = mapOf("rule" to rec.optString("name").ifEmpty { rec.optString("key").substringAfter('/') })
    val app = rec.optString("app").ifEmpty { null }
    val skipped = rec.optString("skipped")
    when {
      skipped == "state" || (skipped.isEmpty() && !rec.has("ok")) -> {}
      skipped.isNotEmpty() -> Journal.note("rule", app, "failed", skipped, "it did not run: $skipped", rule)
      rec.optBoolean("ok") -> Journal.note("rule", app, "done", more = rule)
      else -> Journal.note("rule", app, "failed", "step", rec.optString("error").ifEmpty { stepError(rec) }, rule)
    }
  }

  private fun stepError(rec: JSONObject): String {
    val steps = rec.optJSONArray("steps") ?: return "a step failed"
    return (0 until steps.length()).mapNotNull { steps.optJSONObject(it) }.firstOrNull { !it.optBoolean("ok", true) }?.optString("error")?.ifEmpty { null } ?: "a step failed"
  }

  fun runs(ctx: Context, limit: Int = 50, key: String? = null, app: String? = null): List<JSONObject> = try {
    runsFile(ctx).readLines().mapNotNull { try { JSONObject(it) } catch (_: Exception) { null } }
      .filter { (key == null || it.optString("key") == key) && (app == null || it.optString("app") == app) }
      .takeLast(limit)
  } catch (_: Exception) {
    emptyList()
  }

  /** The notification Android wants while a rule runs. The alarm service and WorkManager each need an id of their own. */
  fun foregroundInfo(ctx: Context, notificationId: Int = 0x7AFF): ForegroundInfo {
    ctx.getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(RUNNING_CHANNEL, "Automations running", NotificationManager.IMPORTANCE_LOW)) // notify.auto.runningChannel
    val n = Notification.Builder(ctx, RUNNING_CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle("Running an automation") // notify.auto.running
      .setOngoing(true)
      .build()
    return ForegroundInfo(notificationId, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
  }

  /** True when a Hatch screen is in front (Android lets Hatch start other screens only then). */
  internal fun inFront(): Boolean = Foreground.current() != null
}
