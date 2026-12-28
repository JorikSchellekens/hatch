package dev.hatch.engine

import dev.hatch.engine.EngineRetry.Last
import dev.hatch.engine.EngineRetry.Move
import dev.hatch.engine.EngineRetry.Now
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineRetryTest {
  @Test
  fun aPhoneThatFellBackBeforeThisReleaseTries() {
    assertEquals(Last("a", 7, 0), EngineRetry.next(null, Now("a", 7)))
  }

  @Test
  fun startingHatchAgainDoesNotTryAgain() {
    assertNull(EngineRetry.next(Last("a", 7, 0), Now("a", 7)))
  }

  @Test
  fun aPhoneWhereItNeverWorksStopsTryingUntilAnUpdate() {
    var last = EngineRetry.failed(null, Now("a", 1))
    var tries = 0
    for (boot in 2..50) EngineRetry.next(last, Now("a", boot))?.let { last = it; tries++ }
    assertEquals(EngineRetry.RESTART_TRIES, tries)
    assertEquals(Last("b", 50, 0), EngineRetry.next(last, Now("b", 50)))
  }

  @Test
  fun aSecondFailureInOneBuildDoesNotGiveTheTriesBack() {
    assertEquals(Last("a", 3, 2), EngineRetry.failed(Last("a", 3, 2), Now("a", 3)))
    assertEquals(Last("b", 3, 0), EngineRetry.failed(Last("a", 3, 2), Now("b", 3)))
  }

  @Test
  fun neverMovesDuringAChangeOrWithoutAnAnswer() {
    assertEquals(Move.WAIT, EngineRetry.move(portOpen = true, busy = true))
    assertEquals(Move.WAIT, EngineRetry.move(portOpen = true, busy = null))
    assertEquals(Move.GO, EngineRetry.move(portOpen = true, busy = false))
    assertEquals(Move.GO, EngineRetry.move(portOpen = false, busy = null))
  }

  @Test
  fun theReportSaysWhyAndWhenNext() {
    val r = EngineRetry.report("401", "samsung SM-S918B", "16", "libbun.so: exit 1", Last("a", 1, 0))
    assertTrue(r.contains("libbun.so: exit 1") && r.contains("restarts or Hatch updates"))
    assertTrue(EngineRetry.report("401", "x", "16", "", Last("a", 1, 3)).contains("no reason given. Next try after Hatch updates."))
  }
}
