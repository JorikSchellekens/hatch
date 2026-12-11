package dev.hatch.launcher

import dev.hatch.launcher.BubbleRules.Input
import dev.hatch.launcher.BubbleRules.Why
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BubbleRulesTest {
  private val hatch = "dev.hatch"
  private val app = "org.example.notes"
  private val copy = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"

  /** An app Hatch may change, in front, everything allowed. */
  private fun base() = Input(
    on = true, canDraw = true, usage = true, screenOn = true, locked = false,
    front = app, hatch = hatch,
    homeApps = setOf("com.android.launcher3"),
    callApps = setOf("com.google.android.dialer"),
    changeable = true,
  )

  @Test fun showsOnAnAppHatchMayChange() {
    assertEquals(Why.SHOW, BubbleRules.decide(base()))
  }

  @Test fun showsOnACopyWithoutAskingAgain() {
    assertEquals(Why.SHOW, BubbleRules.decide(base().copy(front = copy, isCopy = true, changeable = null)))
  }

  @Test fun nothingIsOnQuietly() {
    assertEquals(Why.OFF, BubbleRules.decide(base().copy(on = false)))
    assertEquals(Why.NO_OVERLAY, BubbleRules.decide(base().copy(canDraw = false)))
    assertEquals(Why.NO_USAGE, BubbleRules.decide(base().copy(usage = false)))
  }

  @Test fun neverOnHatchHomeOrAnotherHomeScreen() {
    assertEquals(Why.HATCH, BubbleRules.decide(base().copy(front = hatch)))
    assertEquals(Why.HOME, BubbleRules.decide(base().copy(front = "com.android.launcher3")))
  }

  @Test fun neverOnTheLockScreenOrWithTheScreenOff() {
    assertEquals(Why.LOCKED, BubbleRules.decide(base().copy(locked = true)))
    assertEquals(Why.SCREEN_OFF, BubbleRules.decide(base().copy(screenOn = false)))
  }

  @Test fun neverDuringACall() {
    assertEquals(Why.CALL, BubbleRules.decide(base().copy(inCall = true)))
    assertEquals(Why.CALL, BubbleRules.decide(base().copy(front = "com.google.android.dialer")))
    // A call beats every other reason to show, copies too.
    assertEquals(Why.CALL, BubbleRules.decide(base().copy(front = copy, isCopy = true, inCall = true)))
  }

  @Test fun refusedAppsAndAppsStillBeingCheckedHide() {
    assertEquals(Why.REFUSED, BubbleRules.decide(base().copy(changeable = false)))
    assertEquals(Why.CHECKING, BubbleRules.decide(base().copy(changeable = null)))
  }

  @Test fun hiddenForThisAppWins() {
    assertEquals(Why.HIDDEN_HERE, BubbleRules.decide(base().copy(hiddenHere = true)))
    assertEquals(Why.HIDDEN_HERE, BubbleRules.decide(base().copy(front = copy, isCopy = true, hiddenHere = true)))
  }

  @Test fun fullScreenAndTheKeyboardHideButKeepTheWindow() {
    val immersive = BubbleRules.decide(base().copy(immersive = true))
    val keyboard = BubbleRules.decide(base().copy(keyboard = true))
    assertEquals(Why.IMMERSIVE, immersive)
    assertEquals(Why.KEYBOARD, keyboard)
    assertTrue(BubbleRules.keepsWindow(immersive))
    assertTrue(BubbleRules.keepsWindow(keyboard))
    assertTrue(BubbleRules.keepsWindow(Why.SHOW))
    for (w in Why.values().filter { it != Why.SHOW && it != Why.IMMERSIVE && it != Why.KEYBOARD }) assertFalse(w.name, BubbleRules.keepsWindow(w))
  }

  @Test fun nothingInFrontYet() {
    assertEquals(Why.NO_APP, BubbleRules.decide(base().copy(front = null)))
    assertEquals(Why.NO_APP, BubbleRules.decide(base().copy(front = "")))
  }

  @Test fun spotsRoundTripAndBadOnesAreIgnored() {
    val s = BubbleRules.Spot(right = false, y = 0.4f)
    assertEquals(s, BubbleRules.parseSpot(s.encode()))
    assertNull(BubbleRules.parseSpot(null))
    assertNull(BubbleRules.parseSpot("X:0.4"))
    assertNull(BubbleRules.parseSpot("L:abc"))
    assertNull(BubbleRules.parseSpot("L:NaN"))
    assertEquals(1f, BubbleRules.parseSpot("R:7")!!.y)
  }

  @Test fun aDragSnapsToTheNearerEdgeInsideTheLimits() {
    val left = BubbleRules.snap(centerX = 100f, top = 500f, screenW = 1080, screenH = 2400, minTop = 120, maxTop = 2200)
    assertFalse(left.right)
    assertEquals(500f / 2400, left.y)
    val right = BubbleRules.snap(centerX = 900f, top = 2390f, screenW = 1080, screenH = 2400, minTop = 120, maxTop = 2200)
    assertTrue(right.right)
    assertEquals(2200f / 2400, right.y)
    val top = BubbleRules.snap(centerX = 540f, top = 0f, screenW = 1080, screenH = 2400, minTop = 120, maxTop = 2200)
    assertTrue("the middle goes right", top.right)
    assertEquals(120, BubbleRules.topPx(top, 2400, 120, 2200))
  }

  @Test fun aSpotFromAnotherScreenSizeStaysInside() {
    assertEquals(2000, BubbleRules.topPx(BubbleRules.Spot(true, 0.99f), 2400, 120, 2000))
    assertEquals(120, BubbleRules.topPx(BubbleRules.Spot(true, 0f), 2400, 120, 2000))
  }
}
