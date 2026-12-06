package dev.hatch.personal

import dev.hatch.runtime.Grants
import dev.hatch.runtime.HatchPaths
import org.json.JSONObject
import java.io.File

/**
 * Which kinds of health data an app reads (steps, sleep, heartRate, exercise),
 * so Hatch asks only for those, once (owner, 2026-12-06: "Up Next" read only
 * steps but was asked for all four).
 *
 * 1. Declared: `"health": ["steps"]` in app.json wins when present.
 * 2. Otherwise read from the app's code: calls like `hatch.health.stepsToday()`.
 *    Source files first; an app that arrived with only its bundle (received)
 *    is read from dist/app.js.
 *
 * This only decides what one ask covers. A kind the scan missed (say the code
 * builds the call name at run time) is still asked for on its first use.
 */
object HealthKinds {
  private val CALL = Regex("""\bhealth\s*\??\.\s*(stepsToday|steps|hasStepData|sleep|heartRate|exercise)\b""")
  private val SOURCE_EXT = setOf("ts", "tsx", "js", "jsx", "mjs")
  private const val MAX_FILES = 300
  private const val MAX_BYTES = 2L * 1024 * 1024

  fun of(appId: String): Set<String> = try {
    val dir = HatchPaths.appDir(appId)
    declared(dir) ?: scan(dir)
  } catch (_: Exception) {
    emptySet()
  }

  /** The kinds in app.json "health", or null if it does not say. */
  fun declared(dir: File): Set<String>? {
    val f = File(dir, "app.json")
    if (!f.isFile) return null
    val arr = JSONObject(f.readText()).optJSONArray("health") ?: return null
    return (0 until arr.length()).map { arr.optString(it) }.filter { it in Grants.HEALTH_KINDS }.toSet()
  }

  fun scan(dir: File): Set<String> {
    val files = dir.walkTopDown()
      .onEnter { it == dir || !(it.name.startsWith(".") || it.name == "node_modules" || it.name == "dist") }
      .filter { it.isFile && it.extension in SOURCE_EXT && it.length() <= MAX_BYTES }
      .take(MAX_FILES)
      .toList()
      .ifEmpty { listOf(File(dir, "dist/app.js")).filter { it.isFile } }
    val out = HashSet<String>()
    for (f in files) {
      for (m in CALL.findAll(f.readText())) out.add(kindOf(m.groupValues[1]))
      if (out.size == Grants.HEALTH_KINDS.size) break
    }
    return out
  }

  fun kindOf(call: String): String = when (call) {
    "stepsToday", "steps", "hasStepData" -> "steps"
    else -> call
  }
}
