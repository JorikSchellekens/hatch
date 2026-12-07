package dev.hatch.engine

import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Live subscriptions (SPEC 6.9): hatch.automations.on(trigger, fn) in an open
 * app. Same triggers as rules (not the time ones: an open app has timers), told
 * straight to the app's JS while it is open. Dropped when the app closes
 * (HatchRulesModule OnDestroy, and resources.ts on the JS side).
 */
object Subs {
  class Sub(val id: Int, val app: String, val owner: Any, val trigger: JSONObject, val send: (Map<String, String>) -> Unit)

  private val subs = ConcurrentHashMap<Int, Sub>()
  private val next = AtomicInteger(1)

  fun add(app: String, owner: Any, trigger: JSONObject, send: (Map<String, String>) -> Unit): Int {
    val id = next.getAndIncrement()
    subs[id] = Sub(id, app, owner, trigger, send)
    return id
  }

  fun remove(id: Int) = subs.remove(id) != null

  /** Everything a module instance subscribed (its React instance went away). */
  fun removeAll(owner: Any) {
    subs.values.filter { it.owner === owner }.forEach { subs.remove(it.id) }
  }

  fun count() = subs.size
  fun types(): Set<String> = subs.values.map { it.trigger.optString("type") }.toSet()
  fun wants(type: String) = subs.values.any { it.trigger.optString("type") == type }

  fun signal(type: String, vars: Map<String, String>, test: (JSONObject) -> Map<String, String>?) {
    for (s in subs.values) {
      if (s.trigger.optString("type") != type) continue
      val got = try { test(s.trigger) } catch (_: Exception) { null } ?: continue
      try { s.send(vars + got) } catch (_: Exception) {}
    }
  }
}
