package dev.hatch.runtime

import android.util.Log
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * Hatch's one journal, <root>/logs/journal.jsonl (hatchd/src/journal.mjs writes the rest and
 * keeps it bounded): what the phone did without the engine, and how it ended. One small
 * append per line, so two processes never mix their lines. Never what was shared or with whom.
 */
object Journal {
  private val NOT_CODE = Regex("[^a-z]+")

  /** [outcome]: done, same, or failed with a [code] and a [reason]. */
  fun note(kind: String, app: String?, outcome: String, code: String? = null, reason: String? = null, more: Map<String, Any?> = emptyMap()) {
    try {
      val o = JSONObject().put("t", System.currentTimeMillis()).put("kind", kind).put("app", app ?: JSONObject.NULL).put("outcome", outcome)
      if (outcome == "failed") {
        o.put("code", (code ?: "").lowercase(Locale.ROOT).replace(NOT_CODE, "-").trim('-').ifEmpty { "unknown" })
        o.put("reason", (reason ?: "").trim().take(300).ifEmpty { "Hatch did not say why" })
      }
      for ((k, v) in more) o.put(k, v)
      HatchPaths.logs.mkdirs()
      File(HatchPaths.logs, "journal.jsonl").appendText(o.toString() + "\n")
    } catch (e: Exception) {
      Log.w("HatchJournal", "not written: ${e.message}")
    }
  }

  fun failed(kind: String, app: String?, e: Throwable, more: Map<String, Any?> = emptyMap()) {
    val code = (e as? GroupsEngine.GroupsException)?.code ?: e.javaClass.simpleName
    note(kind, app, "failed", code, e.message ?: e.javaClass.simpleName, more)
  }
}
