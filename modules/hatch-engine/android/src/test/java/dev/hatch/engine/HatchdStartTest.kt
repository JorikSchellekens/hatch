package dev.hatch.engine

import dev.hatch.engine.HatchdStart.Verdict
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HatchdStartTest {
  private val t0 = 1_000_000L

  @Test
  fun aFreshStartWaits() {
    assertEquals(Verdict.WAIT, HatchdStart.verdict(t0, t0, t0))
    assertEquals(Verdict.WAIT, HatchdStart.verdict(t0 + 59_999, t0, t0 + 55_000))
  }

  @Test
  fun aSlowStartThatKeepsPrintingIsNeverGivenUpOn() {
    // Build 258: after-update work for minutes, the heartbeat every 5 s.
    var now = t0
    while (now < t0 + 10 * 60_000) {
      val v = HatchdStart.verdict(now, t0, now - 5_000)
      assertTrue("at ${now - t0} ms: $v", v != Verdict.STUCK)
      if (now - t0 >= HatchdStart.SLOW_MS) assertEquals(Verdict.SLOW, v)
      now += 1_000
    }
  }

  @Test
  fun silenceIsStuck() {
    assertEquals(Verdict.STUCK, HatchdStart.verdict(t0 + HatchdStart.SILENT_MS, t0, t0))
    assertEquals(Verdict.STUCK, HatchdStart.verdict(t0 + 5 * 60_000, t0, t0 + 5 * 60_000 - HatchdStart.SILENT_MS))
    assertEquals(Verdict.SLOW, HatchdStart.verdict(t0 + 5 * 60_000, t0, t0 + 5 * 60_000 - HatchdStart.SILENT_MS + 1))
  }

  @Test
  fun noSecondHatchdWhileOneIsAlive() {
    assertFalse(HatchdStart.mayStart(running = true))
    assertTrue(HatchdStart.mayStart(running = false))
  }
}
