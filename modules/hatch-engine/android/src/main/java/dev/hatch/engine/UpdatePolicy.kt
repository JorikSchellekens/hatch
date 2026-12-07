package dev.hatch.engine

import org.json.JSONObject

/**
 * The pure rules of Hatch's self-update (SPEC 10, SelfUpdate.kt). No Android
 * calls here. The same rules live in app/src/rescue/update.ts and are tested
 * under `bun run check` against modules/hatch-engine/selfUpdate.vectors.json:
 * change both together, and add a vector for the change.
 */
internal object UpdatePolicy {
  /** Hatch coming to the foreground checks at most this often. */
  const val FOREGROUND_EVERY_MS = 60 * 60 * 1000L

  enum class Decision { INSTALL, WAIT_BUSY, WAIT_SCREEN }

  /** One release, as CI writes it to version.json (scripts/release/version-json.mjs). */
  data class Info(
    val versionCode: Long,
    val versionName: String,
    val commit: String,
    val apk: String,
    val sha256: String,
    val size: Long,
    val builtAt: String,
  ) {
    fun toJson(): JSONObject = JSONObject()
      .put("versionCode", versionCode).put("versionName", versionName).put("commit", commit)
      .put("apk", apk).put("sha256", sha256).put("size", size).put("builtAt", builtAt)
  }

  private val APK_NAME = Regex("^[A-Za-z0-9._-]+\\.apk$")
  private val SHA256 = Regex("^[0-9a-f]{64}$")

  /** version.json, checked; null when anything is missing or malformed. */
  fun parse(text: String): Info? = try {
    val o = JSONObject(text)
    val code = o.optLong("versionCode", -1)
    val apk = o.optString("apk")
    val sha = o.optString("sha256").lowercase()
    val size = o.optLong("size", -1)
    if (code <= 0 || !APK_NAME.matches(apk) || !SHA256.matches(sha) || size <= 0) null
    else Info(code, o.optString("versionName"), o.optString("commit"), apk, sha, size, o.optString("builtAt"))
  } catch (_: Exception) {
    null
  }

  fun isNewer(available: Long?, installed: Long) = available != null && available > installed

  /**
   * Whether to install now. busy is hatchd's answer (null: hatchd did not
   * answer, which counts as busy). A change running always waits. Otherwise
   * the screen being off is enough; "Update now" (manual) does not wait for it.
   */
  fun decide(busy: Boolean?, screenOn: Boolean, manual: Boolean): Decision = when {
    busy != false -> Decision.WAIT_BUSY
    manual || !screenOn -> Decision.INSTALL
    else -> Decision.WAIT_SCREEN
  }

  /** At most once an hour; a clock that went backwards counts as due. */
  fun foregroundCheckDue(lastCheckAt: Long, now: Long) =
    lastCheckAt <= 0 || now < lastCheckAt || now - lastCheckAt >= FOREGROUND_EVERY_MS

  /** The APK is large: automatic downloads wait for an unmetered network; Update now does not. */
  fun mayDownload(metered: Boolean, manual: Boolean) = !metered || manual
}
