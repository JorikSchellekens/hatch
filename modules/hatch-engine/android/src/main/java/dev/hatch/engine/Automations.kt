package dev.hatch.engine

import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.service.notification.StatusBarNotification
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import dev.hatch.launcher.HatchNotificationListener
import dev.hatch.runtime.DataStore
import dev.hatch.runtime.HatchDataModule
import dev.hatch.runtime.HatchPaths
import dev.hatch.runtime.ReceivedApps
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Automations (SPEC 6.9): Tasker without a screen. hatchd owns the list
 * (files/hatch/automations.json, written by hatchd/src/automations.mjs);
 * this runs it, in Hatch's app process, with no UI.
 *
 * - Time, once and interval: ONE alarm, at the earliest next fire time of all
 *   of them. Exact when allowed (USE_EXACT_ALARM), else inexact.
 * - Charging, battery: receivers registered in this process while such an
 *   automation exists, plus a WorkManager job with the charging constraint.
 * - Wi-Fi: registerNetworkCallback with a PendingIntent (kept by Android).
 * - Notifications: HatchNotificationListener's observers.
 * - Data: DataStore's append hook, debounced.
 *
 * A fire runs in AutomationWorker (expedited WorkManager). Conditions,
 * notify, write and open are Kotlin; only `action` steps start React: the
 * shared instance runs the app's action as the headless task "HatchAutomation"
 * (app/src/runtime/automationTask.ts) and answers through
 * HatchEngine.automationResult.
 *
 * Every fire is logged to files/hatch/automation-runs.jsonl (the last 200):
 * when it was due, how late it ran, how long it took, the process CPU time it
 * used, and whether React had to start. That is the wake-up cost measurement.
 *
 * Testing (adb only, the sender needs DUMP):
 *   adb shell am broadcast -a dev.hatch.AUTOMATION_RUN --es id <id> -n dev.hatch/dev.hatch.engine.AutomationTestReceiver
 */
object Automations {
  private const val TAG = "HatchAuto"
  const val ACTION_ALARM = "dev.hatch.auto.ALARM"
  const val ACTION_CHANGED = "dev.hatch.auto.CHANGED"
  const val ACTION_BUTTON = "dev.hatch.auto.BUTTON"
  const val ACTION_WIFI = "dev.hatch.auto.WIFI"
  private const val CHANNEL = "automations"
  private const val TIME_TYPES = "time once interval"
  /** A missed time (phone off, process frozen) still runs up to this late; later ones are skipped. */
  private const val LATE_LIMIT_MS = 30 * 60 * 1000L
  private const val ACTION_WAIT_MS = 12_000L
  private const val REACT_START_MS = 30_000L

  private val main = Handler(Looper.getMainLooper())
  @Volatile private var app: Context? = null
  @Volatile private var cache: List<JSONObject> = emptyList()
  /** Runs in progress in this process: data written meanwhile starts no data automation (no loops). */
  private val running = AtomicInteger(0)
  private val results = ConcurrentHashMap<String, CompletableDeferred<String>>()
  private var powerReceiver: BroadcastReceiver? = null
  private val lastNotification = HashMap<String, String>()

  private fun dir(ctx: Context) = File(ctx.filesDir, "hatch").apply { mkdirs() }
  private fun file(ctx: Context) = File(dir(ctx), "automations.json")
  private fun stateFile(ctx: Context) = File(dir(ctx), "automations-state.json")
  private fun runsFile(ctx: Context) = File(dir(ctx), "automation-runs.jsonl")

  // ---- reading -------------------------------------------------------------

  fun load(ctx: Context): List<JSONObject> = try {
    val items = JSONObject(file(ctx).readText()).optJSONArray("items") ?: JSONArray()
    (0 until items.length()).mapNotNull { items.optJSONObject(it) }.filter { it.optString("id").isNotEmpty() }
  } catch (_: Exception) {
    emptyList()
  }

  private fun enabled(ctx: Context) = load(ctx).filter { it.optBoolean("on", true) }
  private fun typeOf(a: JSONObject) = a.optJSONObject("trigger")?.optString("type") ?: ""

  @Synchronized
  private fun state(ctx: Context): JSONObject = try {
    JSONObject(stateFile(ctx).readText())
  } catch (_: Exception) {
    JSONObject()
  }

  @Synchronized
  private fun updateState(ctx: Context, fn: (JSONObject) -> Unit) {
    val s = state(ctx)
    fn(s)
    val f = stateFile(ctx)
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(s.toString())
    if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
  }

  private fun lastRun(ctx: Context, id: String) = state(ctx).optJSONObject("last")?.optLong(id, 0L) ?: 0L
  private fun setLastRun(ctx: Context, id: String, t: Long) = updateState(ctx) { s ->
    val last = s.optJSONObject("last") ?: JSONObject().also { s.put("last", it) }
    last.put(id, t)
  }

  // ---- process start and changes ----------------------------------------------

  /** Hatch's app process started (HatchEnginePackage). Not in ":engine". */
  fun init(application: Application) {
    if (app != null) return
    app = application.applicationContext
    val ctx = application.applicationContext
    DataStore.onAppended = { c, name -> onData(c, name) }
    HatchNotificationListener.observers.add { sbn, posted -> if (posted) onNotification(ctx, sbn) }
    Thread({ sync(ctx) }, "hatch-auto-sync").start()
  }

  /** hatchd changed the list (EngineV2 read "@@hatch:automations"); from any Hatch process. */
  fun changed(ctx: Context) {
    ctx.sendBroadcast(Intent(ctx, AutomationReceiver::class.java).setAction(ACTION_CHANGED))
  }

  /** Re-arms everything from the file: the alarm, the receivers, the Wi-Fi callback. Idempotent. */
  @Synchronized
  fun sync(ctx: Context) {
    val all = enabled(ctx)
    cache = all
    armAlarm(ctx, all)
    val types = all.map { typeOf(it) }.toSet()
    main.post { watchPower(ctx, "charging" in types || "battery" in types) }
    watchWifi(ctx, "wifi" in types)
    if ("charging" in types && !isCharging(ctx)) chargingBackstop(ctx)
    Log.i(TAG, "synced ${all.size} automations: ${types.joinToString()}")
  }

  // ---- time ----------------------------------------------------------------

  private val zone: ZoneId get() = ZoneId.systemDefault()

  /** The first fire time after `after` (ms), or null. */
  fun nextFire(a: JSONObject, after: Long): Long? {
    val t = a.optJSONObject("trigger") ?: return null
    val created = a.optLong("created", 0L)
    val from = maxOf(after, created)
    return when (t.optString("type")) {
      "time" -> {
        val parts = t.optString("at").split(":")
        val time = try { LocalTime.of(parts[0].toInt(), parts[1].toInt()) } catch (_: Exception) { return null }
        val days = t.optJSONArray("days")?.let { arr -> (0 until arr.length()).map { arr.optInt(it) }.toSet() } ?: emptySet()
        val start = Instant.ofEpochMilli(from).atZone(zone).toLocalDate()
        for (i in 0..8) {
          val d = start.plusDays(i.toLong())
          if (days.isNotEmpty() && d.dayOfWeek.value !in days) continue
          val ms = d.atTime(time).atZone(zone).toInstant().toEpochMilli()
          if (ms > from) return ms
        }
        null
      }
      "once" -> {
        val ms = try { LocalDateTime.parse(t.optString("at")).atZone(zone).toInstant().toEpochMilli() } catch (_: Exception) { return null }
        if (ms > from) ms else null
      }
      "interval" -> {
        val minutes = t.optLong("minutes", 0L)
        if (minutes < 15) null else from + minutes * 60_000L
      }
      else -> null
    }
  }

  private fun alarmIntent(ctx: Context) = PendingIntent.getBroadcast(
    ctx, 1, Intent(ctx, AutomationReceiver::class.java).setAction(ACTION_ALARM),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  /** One alarm for the earliest due time; none when nothing is time-based. */
  private fun armAlarm(ctx: Context, all: List<JSONObject>) {
    val am = ctx.getSystemService(AlarmManager::class.java) ?: return
    val pi = alarmIntent(ctx)
    val now = System.currentTimeMillis()
    val next = all.filter { typeOf(it) in TIME_TYPES.split(" ") }
      .mapNotNull { a -> nextFire(a, lastRun(ctx, a.optString("id"))) }
      .minOrNull()
    if (next == null) {
      am.cancel(pi)
      updateState(ctx) { it.remove("alarm") }
      return
    }
    val at = maxOf(next, now + 1000)
    val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    try {
      if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
      else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    } catch (e: SecurityException) {
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }
    updateState(ctx) { it.put("alarm", JSONObject().put("at", at).put("exact", exact)) }
    Log.i(TAG, "alarm at ${Instant.ofEpochMilli(at)} (exact=$exact)")
  }

  /** The alarm rang (or the process came back): run what is due, then re-arm. */
  suspend fun runDue(ctx: Context, woke: Long) {
    val now = System.currentTimeMillis()
    for (a in enabled(ctx).filter { typeOf(it) in TIME_TYPES.split(" ") }) {
      val id = a.optString("id")
      val last = lastRun(ctx, id)
      val slot = nextFire(a, last) ?: continue
      if (slot > now + 5_000) continue
      if (typeOf(a) == "interval" && now - slot > LATE_LIMIT_MS) {
        setLastRun(ctx, id, now)
        continue
      }
      setLastRun(ctx, id, slot)
      if (now - slot > LATE_LIMIT_MS) {
        log(ctx, JSONObject().put("id", id).put("skipped", "missed").put("due", slot))
        continue
      }
      fire(ctx, a, HashMap(), JSONObject().put("due", slot).put("woke", woke))
    }
    sync(ctx)
  }

  // ---- running -------------------------------------------------------------------

  /** Runs one automation: condition, then its steps. `info` goes into the run log. */
  suspend fun fire(ctx: Context, a: JSONObject, vars: MutableMap<String, String>, info: JSONObject = JSONObject()) {
    val t0 = SystemClock.elapsedRealtime()
    val cpu0 = Process.getElapsedCpuTime()
    val id = a.optString("id")
    running.incrementAndGet()
    val rec = info.put("id", id).put("name", a.optString("name")).put("trigger", typeOf(a)).put("t", System.currentTimeMillis())
    if (info.has("due")) rec.put("lateMs", System.currentTimeMillis() - info.optLong("due"))
    try {
      val cond = a.optJSONObject("condition")
      if (cond != null) {
        val v = measure(ctx, cond)
        val holds = compare(v, cond.optString("op"), cond.optDouble("value"))
        rec.put("measure", v).put("condition", holds)
        if (!holds) return
      }
      val steps = a.optJSONArray("steps") ?: JSONArray()
      val done = JSONArray()
      for (i in 0 until steps.length()) {
        val s = steps.optJSONObject(i) ?: continue
        when (s.optString("type")) {
          "action" -> {
            val r = runAction(ctx, s.optString("appId"), s.optString("action"), s.optJSONObject("params") ?: JSONObject(), rec)
            vars["result"] = r.optString("text", "")
            done.put(JSONObject().put("action", s.optString("action")).put("ok", r.optBoolean("ok")).put("error", r.opt("error")))
          }
          "notify" -> { postNotify(ctx, a, i, s, vars); done.put("notify") }
          "write" -> { write(ctx, s, vars); done.put("write") }
          "open" -> { postOpen(ctx, a, s.optString("appId")); done.put("open") }
        }
      }
      rec.put("steps", done)
    } catch (e: Exception) {
      Log.w(TAG, "automation $id failed", e)
      rec.put("error", e.toString().take(200))
    } finally {
      running.decrementAndGet()
      rec.put("ms", SystemClock.elapsedRealtime() - t0).put("cpuMs", Process.getElapsedCpuTime() - cpu0)
      log(ctx, rec)
    }
  }

  private fun fill(text: String, vars: Map<String, String>) =
    Regex("\\{(result|title|text|level|ssid)\\}").replace(text) { vars[it.groupValues[1]] ?: "" }.trim()

  // ---- conditions ------------------------------------------------------------------

  /** The number a condition compares: count or sum of a collection's records since a point in time. */
  fun measure(ctx: Context, c: JSONObject, now: Long = System.currentTimeMillis()): Double {
    val name = c.optString("collection")
    if (!DataStore.isValidName(name)) return 0.0
    val latest = LinkedHashMap<String, JSONObject?>()
    for (l in DataStore.load(ctx, name)) {
      try {
        val o = JSONObject(l)
        if (o.has("meta")) continue
        val rid = o.optString("id")
        if (rid.isEmpty()) continue
        latest[rid] = if (o.optInt("del", 0) == 1) null else o
      } catch (_: Exception) {
      }
    }
    val since = sinceMs(c.optString("since", "today"), now)
    val where = c.optJSONObject("where")
    val m = c.optString("measure", "count")
    val sumField = if (m.startsWith("sum:")) m.removePrefix("sum:") else null
    var count = 0
    var sum = 0.0
    for (o in latest.values) {
      if (o == null) continue
      val at = o.optLong("at", 0L)
      if (at < since || at > now + 60_000L) continue
      val v = o.optJSONObject("v") ?: JSONObject()
      if (where != null && where.keys().asSequence().any { k -> !same(v.opt(k), where.opt(k)) }) continue
      count++
      if (sumField != null) sum += v.optDouble(sumField, 0.0).let { if (it.isNaN()) 0.0 else it }
    }
    return if (sumField != null) sum else count.toDouble()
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

  // ---- steps -------------------------------------------------------------------------

  private fun isLocalApp(ctx: Context, appId: String): Boolean {
    if (!HatchPaths.isValidId(appId) || appId == "home") return false
    if (ReceivedApps.isReceived(ctx, appId)) return false
    return try {
      JSONObject(File(HatchPaths.appDir(appId), "app.json").readText()).optString("origin") != "received"
    } catch (_: Exception) {
      false
    }
  }

  /**
   * Runs an app's action with no screen: the shared React instance (started
   * if needed) runs the headless task "HatchAutomation". {ok, text?, error?}.
   */
  suspend fun runAction(ctx: Context, appId: String, action: String, params: JSONObject, rec: JSONObject? = null): JSONObject {
    // Checked here too, not only in hatchd: a received app's code never runs in the shared instance.
    if (!isLocalApp(ctx, appId)) return JSONObject().put("ok", false).put("error", "received")
    val host = (ctx.applicationContext as? ReactApplication)?.reactHost ?: return JSONObject().put("ok", false).put("error", "no React host")
    val t0 = SystemClock.elapsedRealtime()
    var rc: ReactContext? = withContext(Dispatchers.Main) { host.currentReactContext?.takeIf { it.hasActiveReactInstance() } }
    if (rc == null) {
      withContext(Dispatchers.Main) { host.start() }
      rc = withTimeoutOrNull(REACT_START_MS) {
        var c: ReactContext? = null
        // The context appears before its JS instance is ready; a headless task started
        // then fails with "CatalystInstance not available" (seen on the emulator).
        while (c == null) {
          delay(50)
          c = withContext(Dispatchers.Main) { host.currentReactContext?.takeIf { it.hasActiveReactInstance() } }
        }
        c
      }
      rec?.put("react", "cold")?.put("reactStartMs", SystemClock.elapsedRealtime() - t0)
    } else rec?.put("react", "warm")
    val context = rc ?: return JSONObject().put("ok", false).put("error", "React did not start")
    // A cold host may answer before index.ts has registered the task: one more try.
    for (attempt in 0..1) {
      val callId = UUID.randomUUID().toString()
      val wait = CompletableDeferred<String>()
      results[callId] = wait
      withContext(Dispatchers.Main) {
        val data = Arguments.createMap().apply {
          putString("callId", callId)
          putString("appId", appId)
          putString("action", action)
          putString("params", params.toString())
        }
        HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("HatchAutomation", data, ACTION_WAIT_MS, true))
      }
      val json = withTimeoutOrNull(if (attempt == 0) 8_000L else ACTION_WAIT_MS) { wait.await() }
      results.remove(callId)
      if (json != null) {
        rec?.put("actionMs", SystemClock.elapsedRealtime() - t0)
        return try { JSONObject(json) } catch (_: Exception) { JSONObject().put("ok", false).put("error", "bad answer") }
      }
    }
    return JSONObject().put("ok", false).put("error", "timeout")
  }

  /** From JS (HatchEngine.automationResult): the headless task finished. */
  fun result(callId: String, json: String) {
    results[callId]?.complete(json)
  }

  private fun notifyId(id: String) = 0x7A00_0000 or (id.hashCode() and 0x00FF_FFFF)

  private fun channel(nm: NotificationManager) {
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Automations", NotificationManager.IMPORTANCE_DEFAULT)) // notify.auto.channel
    }
  }

  private fun openIntent(ctx: Context, appId: String?, code: Int): PendingIntent? {
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (appId != null && isLocalApp(ctx, appId)) intent.setAction("dev.hatch.OPEN").putExtra("id", appId)
    return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** A notification always titled with the automation's name, so the owner knows where it came from. */
  private fun postNotify(ctx: Context, a: JSONObject, stepIndex: Int, s: JSONObject, vars: Map<String, String>) {
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    channel(nm)
    val id = notifyId(a.optString("id"))
    val body = fill(s.optString("body"), vars).ifEmpty { "Done" } // bar.done
    val b = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(a.optString("name"))
      .setContentText(body)
      .setStyle(Notification.BigTextStyle().bigText(body))
      .setAutoCancel(true)
      .setContentIntent(openIntent(ctx, s.optString("open").ifEmpty { null }, id))
    val buttons = s.optJSONArray("buttons") ?: JSONArray()
    for (i in 0 until minOf(2, buttons.length())) {
      val btn = buttons.optJSONObject(i) ?: continue
      val pi = PendingIntent.getBroadcast(
        ctx, id + 1 + i,
        Intent(ctx, AutomationReceiver::class.java).setAction(ACTION_BUTTON)
          .putExtra("id", a.optString("id")).putExtra("step", stepIndex).putExtra("button", i),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      b.addAction(Notification.Action.Builder(null, btn.optString("label"), pi).build())
    }
    try {
      nm.notify(id, b.build())
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  /** Android does not let a background app open a screen: a notification that opens the app. */
  private fun postOpen(ctx: Context, a: JSONObject, appId: String) {
    val name = try { JSONObject(File(HatchPaths.appDir(appId), "app.json").readText()).optString("name", appId) } catch (_: Exception) { appId }
    postNotify(ctx, a, -1, JSONObject().put("body", "Tap to open $name").put("open", appId), emptyMap()) // notify.auto.open
  }

  /** A notification button ran: its action, then the notification shows the answer instead of buttons. */
  suspend fun button(ctx: Context, id: String, stepIndex: Int, index: Int) {
    val a = load(ctx).firstOrNull { it.optString("id") == id } ?: return
    val btn = a.optJSONArray("steps")?.optJSONObject(stepIndex)?.optJSONArray("buttons")?.optJSONObject(index) ?: return
    val rec = JSONObject().put("id", id).put("name", a.optString("name")).put("trigger", "button").put("t", System.currentTimeMillis())
    val t0 = SystemClock.elapsedRealtime()
    val r = runAction(ctx, btn.optString("appId"), btn.optString("action"), btn.optJSONObject("params") ?: JSONObject(), rec)
    val line = if (r.optBoolean("ok")) r.optString("text").ifEmpty { "Done" } else "That didn’t work." // bar.done, bar.error.short
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    channel(nm)
    val n = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(a.optString("name"))
      .setContentText(line)
      .setOnlyAlertOnce(true)
      .setAutoCancel(true)
      .setTimeoutAfter(10_000)
      .build()
    try { nm.notify(notifyId(id), n) } catch (_: SecurityException) {}
    log(ctx, rec.put("ok", r.optBoolean("ok")).put("ms", SystemClock.elapsedRealtime() - t0))
  }

  private fun newRecordId() = java.lang.Long.toString(System.currentTimeMillis(), 36) + UUID.randomUUID().toString().replace("-", "").take(6)

  /** One record, appended as the step's app, and sent to the open React instances. */
  private fun write(ctx: Context, s: JSONObject, vars: Map<String, String>) {
    val name = s.optString("collection")
    val appId = s.optString("app")
    if (!DataStore.isValidName(name) || !isLocalApp(ctx, appId)) return
    val fields = s.optJSONObject("fields") ?: JSONObject()
    val v = JSONObject()
    for (k in fields.keys()) {
      val x = fields.opt(k)
      v.put(k, if (x is String) fill(x, vars) else x)
    }
    val line = JSONObject().put("id", newRecordId()).put("at", System.currentTimeMillis()).put("app", appId).put("v", v).toString()
    val owner = DataStore.append(ctx, name, line, appId)
    HatchDataModule.appendedOutside(name, line, owner)
  }

  // ---- other triggers ---------------------------------------------------------------

  private fun fireLater(ctx: Context, a: JSONObject, vars: Map<String, String>, why: String) {
    val data = workDataOf("mode" to "fire", "id" to a.optString("id"), "vars" to JSONObject(vars).toString(), "why" to why)
    enqueue(ctx, data, "hatch-auto-${a.optString("id")}")
  }

  private fun isCharging(ctx: Context): Boolean {
    val i = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
    return i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
  }

  /** Main thread. Charging and battery changes reach only running apps (Android 8+). */
  private fun watchPower(ctx: Context, need: Boolean) {
    if (need && powerReceiver == null) {
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) = onPower(c, intent)
      }
      powerReceiver = r
      val f = IntentFilter().apply {
        addAction(Intent.ACTION_BATTERY_CHANGED)
        addAction(Intent.ACTION_POWER_CONNECTED)
        addAction(Intent.ACTION_POWER_DISCONNECTED)
      }
      val sticky = if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else ctx.registerReceiver(r, f)
      sticky?.let { onPower(ctx, it) }
    } else if (!need && powerReceiver != null) {
      try { ctx.unregisterReceiver(powerReceiver) } catch (_: Exception) {}
      powerReceiver = null
    }
  }

  /** Fires on the change only: charging starts or stops, the level falls below a line. */
  fun onPower(ctx: Context, intent: Intent) {
    val st = state(ctx).optJSONObject("power") ?: JSONObject()
    val charging = when (intent.action) {
      Intent.ACTION_POWER_CONNECTED -> true
      Intent.ACTION_POWER_DISCONNECTED -> false
      else -> intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    }
    val level = if (intent.action == Intent.ACTION_BATTERY_CHANGED) {
      val l = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
      val s = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
      if (l >= 0 && s > 0) l * 100 / s else null
    } else null
    val wasCharging = if (st.has("charging")) st.optBoolean("charging") else null
    val wasLevel = if (st.has("level")) st.optInt("level") else null
    if (wasCharging == charging && (level == null || level == wasLevel)) return
    val vars = HashMap<String, String>()
    (level ?: wasLevel)?.let { vars["level"] = it.toString() }
    val all = enabled(ctx)
    for (a in all) {
      val t = a.optJSONObject("trigger") ?: continue
      when (t.optString("type")) {
        "charging" -> if (wasCharging != null && wasCharging != charging && t.optBoolean("on", true) == charging) fireLater(ctx, a, vars, "charging")
        "battery" -> {
          val below = t.optInt("below", 0)
          if (!charging && level != null && wasLevel != null && wasLevel >= below && level < below) fireLater(ctx, a, vars, "battery")
        }
      }
    }
    updateState(ctx) { s -> s.put("power", JSONObject().put("charging", charging).put("level", level ?: wasLevel ?: JSONObject.NULL)) }
    if (wasCharging == true && !charging && all.any { typeOf(it) == "charging" }) chargingBackstop(ctx)
  }

  /** Brings the process back when charging starts, even after Android stopped it. */
  private fun chargingBackstop(ctx: Context) {
    val req = OneTimeWorkRequestBuilder<AutomationWorker>()
      .setConstraints(Constraints.Builder().setRequiresCharging(true).build())
      .setInputData(workDataOf("mode" to "charging"))
      .build()
    WorkManager.getInstance(ctx).enqueueUniqueWork("hatch-auto-charging", ExistingWorkPolicy.KEEP, req)
  }

  private fun wifiIntent(ctx: Context) = PendingIntent.getBroadcast(
    ctx, 2, Intent(ctx, AutomationReceiver::class.java).setAction(ACTION_WIFI),
    // Mutable: Android fills in the network.
    PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  private fun watchWifi(ctx: Context, need: Boolean) {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
    val pi = wifiIntent(ctx)
    try { cm.unregisterNetworkCallback(pi) } catch (_: Exception) {}
    if (!need) return
    try {
      cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), pi)
    } catch (e: Exception) {
      Log.w(TAG, "wifi callback refused", e)
    }
  }

  /** A Wi-Fi network came up: fire the automations for its name, once per connection. */
  @Suppress("DEPRECATION")
  fun onWifi(ctx: Context, intent: Intent) {
    val network: Network? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(ConnectivityManager.EXTRA_NETWORK, Network::class.java) else intent.getParcelableExtra(ConnectivityManager.EXTRA_NETWORK)
    val key = network?.toString() ?: return
    if (state(ctx).optString("wifiNet") == key) return
    // Needs location permission (and location on); "<unknown ssid>" otherwise.
    val ssid = ctx.applicationContext.getSystemService(WifiManager::class.java)?.connectionInfo?.ssid?.trim('"') ?: return
    if (ssid.isEmpty() || ssid == "<unknown ssid>") return
    updateState(ctx) { it.put("wifiNet", key) }
    for (a in enabled(ctx)) {
      val t = a.optJSONObject("trigger") ?: continue
      if (t.optString("type") == "wifi" && t.optString("ssid").equals(ssid, ignoreCase = true)) fireLater(ctx, a, mapOf("ssid" to ssid), "wifi")
    }
  }

  private fun onNotification(ctx: Context, sbn: StatusBarNotification) {
    if (sbn.packageName == ctx.packageName) return
    val list = cache.filter { typeOf(it) == "notification" && it.optJSONObject("trigger")?.optString("package") == sbn.packageName }
    if (list.isEmpty()) return
    val n = sbn.notification ?: return
    if (n.flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_GROUP_SUMMARY) != 0) return
    val title = n.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = n.extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
    // An update of the same notification with the same words is not a new one.
    synchronized(lastNotification) {
      if (lastNotification[sbn.key] == title + "\n" + text) return
      lastNotification[sbn.key] = title + "\n" + text
      if (lastNotification.size > 100) lastNotification.clear()
    }
    for (a in list) {
      val contains = a.optJSONObject("trigger")?.optString("contains").orEmpty()
      if (contains.isNotEmpty() && !"$title $text".contains(contains, ignoreCase = true)) continue
      fireLater(ctx, a, mapOf("title" to title, "text" to text), "notification")
    }
  }

  private val pendingData = HashSet<String>()

  /** DataStore appended a line (any React instance, this process). Debounced 2 s per collection. */
  private fun onData(ctx: Context, name: String) {
    if (running.get() > 0) return
    if (cache.none { typeOf(it) == "data" && it.optJSONObject("trigger")?.optString("collection") == name }) return
    synchronized(pendingData) { if (!pendingData.add(name)) return }
    main.postDelayed({
      synchronized(pendingData) { pendingData.remove(name) }
      for (a in cache) {
        if (typeOf(a) == "data" && a.optJSONObject("trigger")?.optString("collection") == name) fireLater(ctx, a, emptyMap(), "data")
      }
    }, 2_000)
  }

  // ---- plumbing -------------------------------------------------------------------

  fun enqueue(ctx: Context, data: Data, unique: String) {
    val req = OneTimeWorkRequestBuilder<AutomationWorker>()
      .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      .setInputData(data)
      .build()
    WorkManager.getInstance(ctx).enqueueUniqueWork(unique, ExistingWorkPolicy.APPEND_OR_REPLACE, req)
  }

  fun enqueueDue(ctx: Context) = enqueue(ctx, workDataOf("mode" to "due", "woke" to System.currentTimeMillis()), "hatch-auto-due")

  @Synchronized
  private fun log(ctx: Context, rec: JSONObject) {
    Log.i(TAG, "run $rec")
    try {
      val f = runsFile(ctx)
      val lines = if (f.isFile) f.readLines().takeLast(199) else emptyList()
      f.writeText((lines + rec.toString()).joinToString("\n", postfix = "\n"))
    } catch (_: Exception) {
    }
  }

  fun foregroundInfo(ctx: Context): ForegroundInfo {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    channel(nm)
    val n = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle("Running an automation") // notify.auto.running
      .setOngoing(true)
      .build()
    return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(0x7AFF, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else ForegroundInfo(0x7AFF, n)
  }
}

class AutomationWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val ctx = applicationContext
    when (inputData.getString("mode")) {
      "due" -> Automations.runDue(ctx, inputData.getLong("woke", 0L))
      "fire" -> {
        val id = inputData.getString("id") ?: return Result.success()
        val a = Automations.load(ctx).firstOrNull { it.optString("id") == id && it.optBoolean("on", true) } ?: return Result.success()
        val vars = HashMap<String, String>()
        try {
          val j = JSONObject(inputData.getString("vars") ?: "{}")
          for (k in j.keys()) vars[k] = j.optString(k)
        } catch (_: Exception) {
        }
        Automations.fire(ctx, a, vars, JSONObject().put("why", inputData.getString("why")))
      }
      "button" -> Automations.button(ctx, inputData.getString("id") ?: "", inputData.getInt("step", 0), inputData.getInt("button", 0))
      "charging" -> Automations.onPower(ctx, Intent(Intent.ACTION_POWER_CONNECTED))
    }
    return Result.success()
  }

  override suspend fun getForegroundInfo(): ForegroundInfo = Automations.foregroundInfo(applicationContext)
}

/** Hatch's own broadcasts: the alarm, a list change, a notification button, Wi-Fi. Not exported. */
class AutomationReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Automations.ACTION_ALARM -> Automations.enqueueDue(context)
      Automations.ACTION_CHANGED -> Thread({ Automations.sync(context) }, "hatch-auto-sync").start()
      Automations.ACTION_BUTTON -> Automations.enqueue(
        context,
        workDataOf("mode" to "button", "id" to intent.getStringExtra("id"), "step" to intent.getIntExtra("step", 0), "button" to intent.getIntExtra("button", 0)),
        "hatch-auto-button",
      )
      Automations.ACTION_WIFI -> Automations.onWifi(context, intent)
    }
  }
}

/** Boot, app update, clock and time-zone changes, exact-alarm permission: re-arm, and run what was due. */
class AutomationSystemReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    Thread({
      Automations.sync(context)
      Automations.enqueueDue(context)
    }, "hatch-auto-sync").start()
  }
}

/** adb only (the sender needs android.permission.DUMP): run one automation now, or what is due. */
class AutomationTestReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      "dev.hatch.AUTOMATION_RUN" -> {
        val id = intent.getStringExtra("id") ?: return
        Automations.enqueue(context, workDataOf("mode" to "fire", "id" to id, "vars" to "{}", "why" to "adb"), "hatch-auto-$id")
      }
      "dev.hatch.AUTOMATION_DUE" -> Automations.enqueueDue(context)
    }
  }
}
