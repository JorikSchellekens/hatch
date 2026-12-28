package dev.hatch.launcher

import org.junit.Assert.assertEquals
import org.junit.Test

class CopyCatalogTest {
  private val copy = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"

  private fun row(pkg: String, activity: String, label: String, work: Boolean = false) = mapOf(
    "key" to "$pkg/$activity#${if (work) 10 else 0}", "package" to pkg, "activity" to activity, "label" to label,
    "user" to (if (work) 10L else 0L), "work" to work,
  )

  private val original = row("de.danoeh.antennapod", "de.danoeh.antennapod.activity.Splash", "AntennaPod")
  private val copied = row(copy, "de.danoeh.antennapod.activity.Splash", "AntennaPod (edited label)")
  private val other = row("org.example.notes", "org.example.notes.Main", "Notes")
  private val workOriginal = row("de.danoeh.antennapod", "de.danoeh.antennapod.activity.Splash", "AntennaPod", work = true)

  @Test fun noCopiesLeavesTheListAlone() {
    val rows = listOf(original, other)
    assertEquals(rows, CopyCatalog.apply(rows, emptyMap(), all = false))
  }

  @Test fun anActiveCopyTakesTheOriginalsPlaceKeyAndLabel() {
    val out = CopyCatalog.apply(listOf(original, copied, other, workOriginal),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = true)), all = false)
    assertEquals(3, out.size)
    val c = out.single { it["package"] == copy }
    assertEquals(original["key"], c["key"])
    assertEquals("AntennaPod", c["label"])
    assertEquals("de.danoeh.antennapod", c["copyOf"])
    assertEquals(true, c["edited"])
    // The work profile's own AntennaPod is not replaced.
    assertEquals(workOriginal, out.single { it["work"] == true })
  }

  @Test fun settingsSeesEveryRowUnderItsOwnKey() {
    val out = CopyCatalog.apply(listOf(original, copied),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = true)), all = true)
    assertEquals(2, out.size)
    assertEquals(copy, out.single { it["package"] == "de.danoeh.antennapod" }["replacedBy"])
    assertEquals(copied["key"], out.single { it["package"] == copy }["key"])
  }

  @Test fun backToTheOriginalHidesTheCopyAndShowsTheOriginal() {
    val out = CopyCatalog.apply(listOf(original, copied),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = false)), all = false)
    assertEquals(listOf(original), out)
  }

  @Test fun anUninstalledCopyBringsTheOriginalBack() {
    val out = CopyCatalog.apply(listOf(original, other),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = true)), all = false)
    assertEquals(listOf(original, other), out)
  }

  @Test fun aCopyWhoseOriginalIsGoneKeepsItsOwnKey() {
    val out = CopyCatalog.apply(listOf(copied),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = true, originalUpdated = false)), all = false)
    assertEquals(copied["key"], out.single()["key"])
    assertEquals("de.danoeh.antennapod", out.single()["copyOf"])
  }

  @Test fun twoCopyEntriesNeverShareOneKey() {
    val second = row(copy, "de.danoeh.antennapod.activity.Other", "Other")
    val out = CopyCatalog.apply(listOf(original, copied, second),
      mapOf(copy to CopyCatalog.Copy("de.danoeh.antennapod", active = true)), all = false)
    assertEquals(2, out.map { it["key"] }.toSet().size)
  }
}
