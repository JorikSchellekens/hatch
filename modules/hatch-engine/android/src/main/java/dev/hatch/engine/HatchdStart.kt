package dev.hatch.engine

/**
 * How EngineV2 waits for a hatchd it started (pure, see HatchdStartTest).
 *
 * hatchd prints "@@hatch:starting <version>" as its first line, "@@hatch:alive"
 * every 5 s, and "@@hatch:ready" once its socket is open. A hatchd that keeps
 * printing is starting, however long that takes: it is never given up on or
 * replaced (a second one would take the first one's port). Only one that has
 * printed nothing for [SILENT_MS] is stuck.
 *
 * Build 258 on the owner's phone: hatchd did its after-update work before it
 * opened the socket, the engine gave up after 60 s and the app's next start
 * killed it and started a second one. Ready came 2 min 20 s after the install.
 */
object HatchdStart {
  /** Not ready after this long: the status says hatchd is still starting. The wait goes on. */
  const val SLOW_MS = 60_000L
  /** No line at all for this long (the heartbeat is every 5 s): hatchd is stuck and is stopped. */
  const val SILENT_MS = 90_000L

  enum class Verdict { WAIT, SLOW, STUCK }

  /** For a hatchd that is alive and has not said ready. `lastLineAtMs` starts at `startedAtMs`. */
  fun verdict(nowMs: Long, startedAtMs: Long, lastLineAtMs: Long): Verdict = when {
    nowMs - maxOf(lastLineAtMs, startedAtMs) >= SILENT_MS -> Verdict.STUCK
    nowMs - startedAtMs >= SLOW_MS -> Verdict.SLOW
    else -> Verdict.WAIT
  }

  /** A start request while a hatchd process is alive starts nothing (EngineV2.start, startHatchd). */
  fun mayStart(running: Boolean): Boolean = !running
}
