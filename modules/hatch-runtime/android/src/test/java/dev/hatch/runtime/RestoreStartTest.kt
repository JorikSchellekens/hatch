package dev.hatch.runtime

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Whether Hatch opens on a restore, whatever stopped it (RestoreStart.kt). */
class RestoreStartTest {
  /**
   * A phone whose restore is [moves] renames, each in or not. Like restore.js: prove first, then
   * on, and when that fails back; [fails] says which move cannot be done now, or a code before any.
   */
  private class Phone(var step: String?, val moves: Int = 4) {
    var moving = false
    var at = 0
    var access = true
    var room = true
    /** The process ends after this many renames; -1 never. */
    var dies = -1
    var left = 0
    var goes = 0
    var hangs = false

    fun plan(): JSONObject? = step?.let { JSONObject().put("step", it).put("moving", moving) }

    fun finish(): String? {
      goes++
      if (hangs) return RestoreStart.STUCK.also { left = 1 }
      if (!moving) {
        if (!access) return RestoreStart.NO_ACCESS
        if (!room) return RestoreStart.NO_ROOM
        moving = true
      }
      while (at < moves) {
        if (dies == 0) return RestoreStart.STUCK
        if (!access) return RestoreStart.NO_ACCESS
        dies--
        at++
      }
      if (!room) return RestoreStart.NO_ROOM
      step = if (step == "in") "done" else "undone"
      moving = false
      return null
    }

    fun start() = RestoreStart(::plan, { left == 0 }, ::finish).run()
    /** What must hold whenever Hatch opens. */
    fun whole() = !moving && (at == 0 || at == moves)
  }

  @Test fun nothingToDoOpens() {
    for (step in listOf(null, "done", "undone", "failed", "over")) {
      val p = Phone(step)
      assertTrue(p.start().open)
      assertEquals(0, p.goes)
    }
  }

  @Test fun stoppedAnywhereTheNextGoFinishesAndNeverOpensInBetween() {
    for (step in listOf("in", "out")) for (stop in 0..4) {
      val p = Phone(step)
      p.dies = stop
      val now = p.start()
      if (now.open) assertTrue("$step $stop", p.whole())
      else assertEquals(RestoreStart.STUCK, now.needs)
      p.dies = -1
      val next = p.start()
      assertTrue(next.open && p.whole())
      assertEquals(null, next.needs)
    }
  }

  @Test fun withoutAccessOrRoomNothingMovesAndItOpensAsItWas() {
    for (step in listOf("in", "out")) for ((code, take) in listOf<Pair<String, Phone.() -> Unit>>(RestoreStart.NO_ACCESS to { access = false }, RestoreStart.NO_ROOM to { room = false })) {
      val p = Phone(step).apply(take)
      repeat(3) {
        val now = p.start()
        assertTrue(now.open && p.at == 0)
        assertEquals(code, now.needs)
      }
      p.access = true
      p.room = true
      assertTrue(p.start().open && p.at == 4)
    }
  }

  @Test fun accessOrRoomLostHalfwayWaitsUntilItIsBack() {
    for (stop in 0..4) for (code in listOf(RestoreStart.NO_ACCESS, RestoreStart.NO_ROOM)) {
      val p = Phone("out")
      p.moving = true
      p.at = stop
      if (code == RestoreStart.NO_ACCESS) p.access = false else p.room = false
      if (code == RestoreStart.NO_ACCESS && stop == 4) continue // everything had moved
      repeat(3) {
        val now = p.start()
        assertFalse(now.open)
        assertEquals(code, now.needs)
      }
      p.access = true
      p.room = true
      assertTrue(p.start().open && p.whole())
    }
  }

  @Test fun nothingOpensAndNothingStartsWhileAnotherMayStillMoveThings() {
    val p = Phone("in")
    p.left = 1
    val now = p.start()
    assertFalse(now.open)
    assertEquals(RestoreStart.BUSY, now.needs)
    assertEquals(0, p.goes)
    // Given up on because it took long, and it does not end: also when nothing seems to have moved yet.
    val q = Phone("in").apply { hangs = true }
    assertFalse(q.start().open)
    assertFalse(q.start().open)
    assertEquals(1, q.goes)
    q.hangs = false
    q.left = 0
    assertTrue(q.start().open && q.whole())
  }

  @Test fun aFinishThatThrowsIsNotTheEnd() {
    val halfway = JSONObject().put("step", "in").put("moving", true)
    val now = RestoreStart({ halfway }, { true }) { throw IllegalStateException("no process") }.run()
    assertFalse(now.open)
    assertEquals(RestoreStart.STUCK, now.needs)
    val untouched = JSONObject().put("step", "in")
    assertTrue(RestoreStart({ untouched }, { true }) { throw IllegalStateException("no process") }.run().open)
  }

  @Test fun triesAgainOnlyWhenItCanHelp() {
    assertFalse(RestoreStart.again(RestoreStart.STUCK, false, 1L shl 30))
    assertFalse(RestoreStart.again(RestoreStart.NO_ROOM, true, 1000))
    assertTrue(RestoreStart.again(RestoreStart.NO_ROOM, true, 1L shl 30))
    assertTrue(RestoreStart.again(RestoreStart.NO_ACCESS, true, 0))
  }

  @Test fun hatchsOwnStartOnlyLooksAndOneThatWaitsForThePersonDoesNotCloseItAgain() {
    val plan = { step: String, moving: Boolean -> JSONObject().put("step", step).put("moving", moving) }
    assertTrue(RestoreStart.opens(null, false))
    assertTrue(RestoreStart.opens(null, true))
    for (step in listOf("in", "out")) {
      assertFalse(RestoreStart.opens(plan(step, false), true))
      // No access or no room, and nothing has moved: Home settings says so.
      assertTrue(RestoreStart.opens(plan(step, false), false))
      for (go in listOf(true, false)) assertFalse(RestoreStart.opens(plan(step, true), go))
    }
    // Ended after the last rename and before the rest was done.
    assertFalse(RestoreStart.opens(plan("done", false), true))
    for (step in listOf("done", "undone", "failed", "kept", "over")) assertTrue(RestoreStart.opens(plan(step, false), false))
  }

  @Test fun saysWhatOneThatHasNotBegunWaitsFor() {
    assertEquals(RestoreStart.NO_ACCESS, RestoreStart.needs(false, 0))
    assertEquals(RestoreStart.NO_ROOM, RestoreStart.needs(true, 1000))
    assertEquals(RestoreStart.STUCK, RestoreStart.needs(true, 1L shl 30))
  }
}
