package dev.hatch.launcher

import android.content.Context
import android.content.pm.PackageInstaller
import org.json.JSONArray
import org.json.JSONObject

/**
 * What Android answered when a changed app was installed, kept until the
 * launcher's JS takes it (takeAppCopyResults), so the change's turn ends even
 * if Hatch restarted while the installer was open. Encoding and the outcome
 * mapping are pure (CopyInstallResultsTest); storage is one SharedPreferences
 * string in the launcher process.
 */
internal object CopyInstallResults {
  private const val PREFS = "hatch_app_copies"
  private const val KEY = "install_results"
  private const val MAX = 20

  data class Result(
    val original: String,
    /** installed, waiting (Android asks the person), cancelled, failed */
    val outcome: String,
    val copy: String? = null,
    val request: String? = null,
    val commit: String? = null,
    val name: String? = null,
    val first: Boolean = false,
  )

  /** PackageInstaller status to an outcome; null for statuses that are not an answer. */
  fun outcome(status: Int): String? = when (status) {
    PackageInstaller.STATUS_SUCCESS -> "installed"
    PackageInstaller.STATUS_PENDING_USER_ACTION -> "waiting"
    PackageInstaller.STATUS_FAILURE_ABORTED -> "cancelled"
    PackageInstaller.STATUS_FAILURE, PackageInstaller.STATUS_FAILURE_BLOCKED, PackageInstaller.STATUS_FAILURE_CONFLICT,
    PackageInstaller.STATUS_FAILURE_INCOMPATIBLE, PackageInstaller.STATUS_FAILURE_INVALID, PackageInstaller.STATUS_FAILURE_STORAGE -> "failed"
    else -> "failed"
  }

  fun encode(list: List<Result>): String = JSONArray(list.takeLast(MAX).map { r ->
    JSONObject().apply {
      put("original", r.original)
      put("outcome", r.outcome)
      r.copy?.let { put("copy", it) }
      r.request?.let { put("request", it) }
      r.commit?.let { put("commit", it) }
      r.name?.let { put("name", it) }
      put("first", r.first)
    }
  }).toString()

  fun decode(text: String?): List<Result> = runCatching {
    val a = JSONArray(text ?: return emptyList())
    (0 until a.length()).mapNotNull { i ->
      val o = a.optJSONObject(i) ?: return@mapNotNull null
      val original = o.optString("original").takeIf { ApkCopies.packageName.matches(it) } ?: return@mapNotNull null
      Result(
        original = original,
        outcome = o.optString("outcome", "failed"),
        copy = o.optString("copy").takeIf { it.isNotEmpty() },
        request = o.optString("request").takeIf { it.isNotEmpty() },
        commit = o.optString("commit").takeIf { it.isNotEmpty() },
        name = o.optString("name").takeIf { it.isNotEmpty() },
        first = o.optBoolean("first", false),
      )
    }
  }.getOrDefault(emptyList())

  fun toMap(r: Result): Map<String, Any?> = mapOf(
    "original" to r.original, "outcome" to r.outcome, "copy" to r.copy, "request" to r.request,
    "commit" to r.commit, "name" to r.name, "first" to r.first,
  )

  @Synchronized
  fun add(context: Context, r: Result) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    prefs.edit().putString(KEY, encode(decode(prefs.getString(KEY, null)) + r)).commit()
  }

  /** Every answer not taken yet, oldest first; they are gone afterwards. */
  @Synchronized
  fun take(context: Context): List<Result> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val list = decode(prefs.getString(KEY, null))
    if (list.isNotEmpty()) prefs.edit().remove(KEY).commit()
    return list
  }
}
