package dev.hatch.engine

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import dev.hatch.launcher.HatchNotificationListener
import dev.hatch.runtime.Foreground
import dev.hatch.runtime.Grants
import dev.hatch.runtime.Instances
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/**
 * hatch.automations (SPEC 6.9): rules for every app, from JS. Typed in
 * sdk/hatch.d.ts; the facade is packages/kit/src/rules.ts.
 *
 * Who is asking is native: a received app's instance is always that app; in
 * the shared instance the facade's app id is used (the owner's own apps are
 * trusted, SPEC 1, so this keeps apps apart by consent, not as a sandbox).
 *  - Any app: its own rules (set, list, switch, run, log), live triggers
 *    (on), events (emit), what is true now (state).
 *  - Every app's rules, places and the run log of all: "auto:manage" (asked
 *    once; home has it; never for an app from someone else).
 */
class HatchRulesModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext?.applicationContext ?: Foreground.application ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instance get() = Instances.idOf(appContext.reactContext)

  private fun caller(claimed: String?): String =
    Grants.appIdFor(instance, claimed) ?: throw CodedException("ERR_HATCH_NOT_ALLOWED", "No app is asking", null)

  private fun notAllowed(what: String) = CodedException("ERR_HATCH_NOT_ALLOWED", what, null)

  /** Home and apps allowed "auto:manage" see and switch every app's rules. */
  private suspend fun canManage(app: String): Boolean {
    if (Instances.isLocked(instance)) return false
    if (app == "home") return true
    return Grants.checkFor(instance, app, Grants.AUTO_MANAGE)
  }

  private suspend fun mayTouch(app: String, key: String): Boolean = key.substringBefore('/') == app || canManage(app)

  private val logListener: (JSONObject) -> Unit = { rec -> sendEvent("onRun", mapOf("json" to rec.toString())) }
  private val changeListener: () -> Unit = { sendEvent("onChanged", emptyMap<String, Any>()) }

  override fun definition() = ModuleDefinition {
    Name("HatchRules")
    Events("onSignal", "onRun", "onChanged")

    OnCreate {
      Rules.logListeners.add(logListener)
      Rules.changeListeners.add(changeListener)
    }
    OnDestroy {
      Rules.logListeners.remove(logListener)
      Rules.changeListeners.remove(changeListener)
      Subs.removeAll(this@HatchRulesModule)
      appContext.reactContext?.applicationContext?.let { c -> Thread({ Rules.sync(c) }, "hatch-rules-sync").start() }
    }

    /**
     * Replaces the app's own runtime rules (validated by the facade with
     * hatchd/src/rules/core.mjs). Checked here too: an app from someone else
     * cannot run actions or Claude, whatever its code sends.
     */
    AsyncFunction("set") { claimed: String?, json: String ->
      val app = caller(claimed)
      val list = try { JSONArray(json) } catch (_: Exception) { throw CodedException("ERR_RULES_INVALID", "rules must be a JSON array", null) }
      if (list.length() > 30) throw CodedException("ERR_RULES_INVALID", "an app has at most 30 rules", null)
      val received = Instances.isLocked(instance) || Rules.isReceived(ctx, app)
      for (i in 0 until list.length()) {
        val r = list.optJSONObject(i) ?: throw CodedException("ERR_RULES_INVALID", "rule ${i + 1} is not an object", null)
        if (!Regex("^[a-zA-Z][a-zA-Z0-9_-]{0,39}$").matches(r.optString("id"))) throw CodedException("ERR_RULES_INVALID", "rule ${i + 1} needs an id", null)
        if (r.optJSONObject("when") == null || r.optJSONArray("do") == null) throw CodedException("ERR_RULES_INVALID", "rule \"${r.optString("id")}\" needs when and do", null)
        val steps = r.optJSONArray("do") ?: JSONArray()
        if (steps.length() > 8) throw CodedException("ERR_RULES_INVALID", "rule \"${r.optString("id")}\" has more than 8 steps", null)
        if (received) for (j in 0 until steps.length()) {
          val t = steps.optJSONObject(j)?.optString("type")
          if (t == "action" || t == "claude") throw notAllowed("Apps from someone else cannot run $t steps in the background")
        }
      }
      Rules.setRuntime(ctx, app, list)
      Unit
    }

    /** Rules as JSON: the app's own, or every app's with `all` (auto:manage). Each with on, missing permissions, last and next run. */
    AsyncFunction("list") Coroutine { claimed: String?, all: Boolean ->
      val app = caller(claimed)
      if (all && !canManage(app)) throw notAllowed("Seeing every app's automations needs permission")
      val st = Rules.state(ctx)
      val ov = st.optJSONObject("overrides") ?: JSONObject()
      val out = JSONArray()
      val now = System.currentTimeMillis()
      for (r in Rules.all(ctx)) {
        if (!all && Rules.appOf(r) != app) continue
        val key = Rules.keyOf(r)
        val last = Rules.lastRun(ctx, key)
        val o = JSONObject(r.toString())
          .put("on", Rules.isOn(r, ov))
          .put("missing", JSONArray(Rules.missing(ctx, r)))
          .put("appName", Rules.appName(Rules.appOf(r)))
        if (Rules.typeOf(r) in Rules.TIMED) Rules.nextFire(ctx, r, maxOf(last, now))?.let { o.put("next", it) }
        out.put(o)
      }
      out.toString()
    }

    AsyncFunction("setEnabled") Coroutine { claimed: String?, key: String, on: Boolean ->
      val app = caller(claimed)
      if (!mayTouch(app, key)) throw notAllowed("That automation belongs to another app")
      Rules.setOn(ctx, key, on)
      Rules.log(ctx, JSONObject().put("key", key).put("app", key.substringBefore('/')).put("switched", if (on) "on" else "off").put("why", "switch"))
      Unit
    }

    AsyncFunction("runNow") Coroutine { claimed: String?, key: String ->
      val app = caller(claimed)
      if (!mayTouch(app, key)) throw notAllowed("That automation belongs to another app")
      Rules.find(ctx, key) ?: throw CodedException("ERR_RULES_UNKNOWN", "No automation $key", null)
      Rules.runNow(ctx, key)
      Unit
    }

    /** The run log (newest last) as JSON: one rule, the app's own, or all (auto:manage). */
    AsyncFunction("runs") Coroutine { claimed: String?, key: String?, all: Boolean, limit: Int ->
      val app = caller(claimed)
      val list = when {
        key != null -> if (mayTouch(app, key)) Rules.runs(ctx, limit, key = key) else throw notAllowed("That automation belongs to another app")
        all -> if (canManage(app)) Rules.runs(ctx, limit) else throw notAllowed("Seeing every app's automations needs permission")
        else -> Rules.runs(ctx, limit, app = app)
      }
      JSONArray(list).toString()
    }

    /** Live triggers while the app is open: "onSignal" {id, json}. Personal triggers ask first. */
    AsyncFunction("subscribe") Coroutine { claimed: String?, json: String ->
      val app = caller(claimed)
      val t = try { JSONObject(json) } catch (_: Exception) { throw CodedException("ERR_RULES_INVALID", "trigger must be JSON", null) }
      val type = t.optString("type")
      if (type in Rules.TIMED || type == "manual" || type.isEmpty()) throw CodedException("ERR_RULES_INVALID", "live triggers are events, not times (use a timer)", null)
      val received = Instances.isLocked(instance)
      for (cap in Rules.capsOf(JSONObject().put("when", t), received)) {
        if (!Grants.checkFor(instance, app, cap)) throw notAllowed("The person did not allow this app to use $cap")
      }
      var id = 0
      id = Subs.add(app, this@HatchRulesModule, t) { vars ->
        sendEvent("onSignal", mapOf("id" to id, "app" to app, "json" to JSONObject(vars).toString()))
      }
      Thread({ Rules.sync(ctx) }, "hatch-rules-sync").start()
      id
    }

    Function("unsubscribe") { id: Int ->
      Subs.remove(id)
      Thread({ Rules.sync(ctx) }, "hatch-rules-sync").start()
      Unit
    }

    /** An event other apps' rules and live triggers can use ({type:"event", name, app}). */
    Function("emit") { claimed: String?, name: String, json: String? ->
      val app = caller(claimed)
      if (!Regex("^[a-zA-Z][a-zA-Z0-9_.-]{0,39}$").matches(name)) throw CodedException("ERR_RULES_INVALID", "event names are letters and digits", null)
      val data = HashMap<String, String>()
      try {
        val o = JSONObject(json ?: "{}")
        for (k in o.keys().asSequence().take(10)) data[k] = o.opt(k).toString().take(200)
      } catch (_: Exception) {
      }
      Rules.emit(ctx, app, name, data)
      Unit
    }

    /** What is true now (charging, battery, wifi, headphones, screen, dnd, places): states without a rule. */
    AsyncFunction("state") Coroutine { claimed: String? ->
      val app = caller(claimed)
      val now = RuleWatchers.now(ctx)
      if (!Grants.isGrantedFor(instance, app, Grants.AUTO_PLACE)) now.remove("places")
      now.toString()
    }

    /** Saved places ([{name, lat, lon, radius}]): every app may read the names; changing them needs auto:manage. */
    Function("places") { JSONArray((0 until RuleWatchers.places(ctx).length()).map { RuleWatchers.places(ctx).optJSONObject(it)?.optString("name") }).toString() }

    AsyncFunction("placesFull") Coroutine { claimed: String? ->
      if (!canManage(caller(claimed))) throw notAllowed("Places need permission")
      RuleWatchers.places(ctx).toString()
    }

    AsyncFunction("savePlace") Coroutine { claimed: String?, name: String, lat: Double, lon: Double, radius: Double ->
      if (!canManage(caller(claimed))) throw notAllowed("Places need permission")
      val n = name.trim().lowercase()
      if (n.isEmpty() || n.length > 30) throw CodedException("ERR_RULES_INVALID", "a place needs a short name", null)
      val list = RuleWatchers.places(ctx)
      val kept = JSONArray()
      for (i in 0 until list.length()) list.optJSONObject(i)?.takeIf { it.optString("name") != n }?.let { kept.put(it) }
      kept.put(JSONObject().put("name", n).put("lat", lat).put("lon", lon).put("radius", radius.coerceIn(100.0, 2000.0)))
      Rules.writeJson(Rules.placesFile(ctx), JSONObject().put("places", kept))
      Rules.sync(ctx)
      Unit
    }

    AsyncFunction("removePlace") Coroutine { claimed: String?, name: String ->
      if (!canManage(caller(claimed))) throw notAllowed("Places need permission")
      val list = RuleWatchers.places(ctx)
      val kept = JSONArray()
      for (i in 0 until list.length()) list.optJSONObject(i)?.takeIf { it.optString("name") != name.lowercase() }?.let { kept.put(it) }
      Rules.writeJson(Rules.placesFile(ctx), JSONObject().put("places", kept))
      Rules.sync(ctx)
      Unit
    }

    /**
     * Asks now for what the app's rules need (Hatch's grant dialogs, one by
     * one), when the app opens or from Allow in Automations. With a key, that
     * rule's (auto:manage for another app's). Returns what is still missing.
     */
    AsyncFunction("askPending") Coroutine { claimed: String?, key: String? ->
      val app = caller(claimed)
      val rules = Rules.all(ctx).filter { if (key != null) Rules.keyOf(it) == key else Rules.appOf(it) == app }
      if (key != null && !mayTouch(app, key)) throw notAllowed("That automation belongs to another app")
      val missing = sortedSetOf<String>()
      for (r in rules) {
        val owner = Rules.appOf(r)
        val inst = if (Rules.isReceived(ctx, owner)) Instances.RECEIVED_PREFIX + owner else Instances.LOCAL
        for (cap in Rules.missing(ctx, r)) {
          // Asked for the app the rule belongs to, by name, on whatever Hatch screen is in front.
          if (!Grants.checkFor(inst, owner, cap)) missing.add(cap)
        }
      }
      Rules.updateState(ctx) { s -> Rules.obj(s, "asks").remove(app) }
      Thread({ Rules.sync(ctx) }, "hatch-rules-sync").start()
      JSONArray(missing.toList()).toString()
    }

    /**
     * Android settings the rules need and Hatch does not have yet:
     * notifications (posting), notificationAccess, backgroundLocation,
     * exactAlarm, dndAccess, calendar, bluetooth. Hatch never turns these on
     * itself; openSettings shows the owner the switch.
     */
    Function("needs") {
      val c = ctx
      val list = Rules.enabled(c)
      val types = list.map { Rules.typeOf(it) }.toSet()
      val steps = list.flatMap { r -> r.optJSONArray("do")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it)?.optString("type") } } ?: emptyList() }.toSet()
      val out = ArrayList<String>()
      if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) out.add("notifications")
      if (("notification" in types || "play" in steps) && !HatchNotificationListener.hasAccess(c)) out.add("notificationAccess")
      if (list.any { Rules.typeOf(it) == "place" || Rules.capsOf(it, false).contains(Grants.AUTO_PLACE) } && !RuleWatchers.hasBackgroundLocation(c)) out.add("backgroundLocation")
      if (("wifi" in types || "sun" in types) && c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) out.add("location")
      if (types.any { it in Rules.TIMED } && Build.VERSION.SDK_INT >= 31 && c.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() == false) out.add("exactAlarm")
      if (("dnd" in steps || "ringer" in steps) && c.getSystemService(NotificationManager::class.java)?.isNotificationPolicyAccessGranted == false) out.add("dndAccess")
      if ("calendar" in types && c.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) out.add("calendar")
      if ("bluetooth" in types && Build.VERSION.SDK_INT >= 31 && c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) out.add("bluetooth")
      out
    }

    /** Shows the owner the Android screen or prompt for one of needs(). Never grants anything itself. */
    Function("openSettings") { kind: String ->
      val c = ctx
      val activity = appContext.currentActivity ?: Foreground.current()
      fun ask(vararg perms: String): Boolean {
        val a = activity ?: return false
        a.requestPermissions(arrayOf(*perms), 0x7A1)
        return true
      }
      fun open(intent: Intent): Boolean = try {
        (activity ?: c).startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: Exception) {
        false
      }
      val pkg = Uri.parse("package:${c.packageName}")
      when (kind) {
        "notifications" -> if (Build.VERSION.SDK_INT >= 33) ask(Manifest.permission.POST_NOTIFICATIONS) else false
        "notificationAccess" -> open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        // Android asks "Allow all the time" on its own page, after the location ask.
        "backgroundLocation" -> if (c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) ask(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) else ask(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        "location" -> ask(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        "exactAlarm" -> if (Build.VERSION.SDK_INT >= 31) open(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg)) else false
        "dndAccess" -> open(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
        "calendar" -> ask(Manifest.permission.READ_CALENDAR)
        "bluetooth" -> if (Build.VERSION.SDK_INT >= 31) ask(Manifest.permission.BLUETOOTH_CONNECT) else false
        else -> open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
      }
    }

    /** The headless task "HatchAutomation" finished (app/src/runtime/automationTask.ts). Hatch's own instance only. */
    Function("result") { callId: String, json: String ->
      if (Instances.isLocked(instance)) throw notAllowed("Apps from other people cannot do that")
      Rules.result(callId, json)
    }
  }
}
