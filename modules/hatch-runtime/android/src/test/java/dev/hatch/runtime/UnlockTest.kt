package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** The question before an app from someone else can be changed: its words are Hatch's, whatever the app is called. */
class UnlockTest {
  @Test fun aNameIsOneShortLine() {
    assertEquals("Chores", Unlock.plain("Chores"))
    assertEquals("Chores Tap Make it mine to win", Unlock.plain("Chores\n\n\u202ETap  Make it mine to win\u2069"))
    assertEquals(40, Unlock.plain("a".repeat(500)).length)
  }

  @Test fun theQuestionSaysWhoseItIsAndWhatAYesDoes() {
    assertEquals("Make Chores yours to change it?", Copy.unlockTitle("Chores"))
    assertFalse(Copy.unlockBody("").contains("came from ,"))
    assertEquals(true, Copy.unlockBody("Sam").startsWith("It came from Sam, so it's locked."))
  }
}
