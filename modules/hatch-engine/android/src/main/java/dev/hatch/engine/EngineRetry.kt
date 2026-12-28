package dev.hatch.engine

/**
 * When a phone that fell back to the Termux engine tries the built-in one again
 * (pure, see EngineRetryTest; EngineV2 does the work).
 *
 * - After an update of Hatch: once.
 * - After a restart of the phone: at most [RESTART_TRIES] times per Hatch build.
 *
 * A try is written down before it starts, so one that ends the process counts
 * too, and a phone where it never works is left alone until the next update.
 */
object EngineRetry {
  const val RESTART_TRIES = 3

  /** The Hatch build (install time) and the phone's boot count now. */
  data class Now(val stamp: String, val boot: Int)

  /** The last try: in which build and boot, and how many restarts of this build were used. */
  data class Last(val stamp: String, val boot: Int, val restarts: Int)

  /** The try to make now, as it is written down first; null when there is none to make. */
  fun next(last: Last?, now: Now): Last? = when {
    last == null || last.stamp != now.stamp -> Last(now.stamp, now.boot, 0)
    last.boot != now.boot && last.restarts < RESTART_TRIES -> Last(now.stamp, now.boot, last.restarts + 1)
    else -> null
  }

  /** The built-in engine failed here for the first time: that was this build's try. */
  fun failed(last: Last?, now: Now): Last = if (last != null && last.stamp == now.stamp) last else Last(now.stamp, now.boot, 0)

  enum class Move { GO, WAIT }

  /**
   * May Hatch change engines now? `busy` is the Termux hatchd's own answer (a change running or
   * waiting, a sign-in, the overnight run). With nothing on the port no change can run. No answer
   * from one that is there counts as busy.
   */
  fun move(portOpen: Boolean, busy: Boolean?): Move = if (!portOpen || busy == false) Move.GO else Move.WAIT

  /** What Settings shows and the person can send: the phone, the build and the failure. Nothing about the person. */
  fun report(hatch: String, phone: String, android: String, why: String, last: Last?): String {
    val next = if (last == null || last.restarts < RESTART_TRIES) "after the phone restarts or Hatch updates" else "after Hatch updates"
    return "Hatch $hatch, $phone, Android $android. The built-in engine did not start: ${why.trim().ifEmpty { "no reason given" }}. Next try $next."
  }
}
