package dev.hatch.runtime

import org.json.JSONObject

/**
 * What to do when Hatch starts and finds a restore (files/hatch/restore.json, written by
 * packages/bare/src/backup/restore.js). Only the decision: moving things is restore.js, and
 * what it takes from Android is handed in, so a test can stop it anywhere.
 *
 * - Nothing to do, or all of it done or taken back: Hatch opens.
 * - It cannot be done and nothing has moved (no access, no room): Hatch opens as it was, and
 *   [Now.needs] is told in Home settings.
 * - Some of it has moved and neither way can be finished: Hatch does not open on that and does
 *   not end either. RestoreActivity says what is needed and tries again.
 * - Another process may still be moving things: the same, until it is gone.
 */
class RestoreStart(
  /** The plan as it is on the disk now; null without one. */
  private val plan: () -> JSONObject?,
  /** Ends every process still at work on a backup or restore; true when none is left. */
  private val alone: () -> Boolean,
  /** One go at it (restore.js finish), over when it returns or throws. The code of what went wrong, or null. */
  private val finish: () -> String?,
) {
  class Now(val open: Boolean, val needs: String?, val plan: JSONObject?)

  fun run(): Now {
    val first = plan() ?: return Now(true, null, null)
    if (!waits(first)) return Now(true, null, first)
    if (!alone()) return Now(false, BUSY, first)
    val wrong = try {
      finish()
    } catch (e: Throwable) {
      STUCK
    }
    // It may have been given up on because it took long: nothing opens while it may still move something.
    if (wrong != null && !alone()) return Now(false, BUSY, first)
    val now = plan() ?: return Now(true, null, null)
    if (!waits(now)) return Now(true, null, now)
    return Now(!now.optBoolean("moving"), wrong ?: STUCK, now)
  }

  companion object {
    const val BUSY = "BUSY"
    const val STUCK = "STUCK"
    const val NO_ACCESS = "NO_ACCESS"
    const val NO_ROOM = "NO_ROOM"

    /** A restore, or taking one back, that is still to be done. */
    fun waits(plan: JSONObject?) = plan?.optString("step") in setOf("in", "out")
    /** Some of it may be in place and some not. */
    fun halfway(plan: JSONObject?) = waits(plan) && plan!!.optBoolean("moving")

    /** Whether another go can end better than the last one: no use in starting a process for it before that. */
    fun again(needs: String?, access: Boolean, free: Long) = when {
      !access -> false
      needs == NO_ROOM -> free > 2 * 1024 * 1024
      else -> true
    }
  }
}
