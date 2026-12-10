package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class IconFilesTest {
  private val root = Files.createTempDirectory("app-icons").toFile()
  private var renders = 0
  private fun png(id: String, stamp: String, size: Int, dark: Boolean = false) =
    IconFiles.get(root, id, stamp, size, dark) { renders++; it.write(byteArrayOf(1, 2, 3)) }

  @Test
  fun otherSizesNeverDeleteTheGridsFile() {
    // The S23 sequence: the drawer at 147 px, then an app asking every icon at
    // 96 px and the bar's Recent list at 120 px, then the drawer again.
    val grid = png("espresso", "s1", 147)
    png("espresso", "s1", 96)
    png("espresso", "s1", 120)
    png("espresso", "s1", 147, dark = true)
    assertTrue(grid.isFile)
    assertEquals(grid, png("espresso", "s1", 147))
    assertEquals(4, renders)
  }

  @Test
  fun anAppWhoseIdStartsWithAnotherIsLeftAlone() {
    val a = png("shelf", "s1", 147)
    png("shelf-2", "s1", 96)
    png("shelf-2", "s2", 96)
    assertTrue(a.isFile)
  }

  @Test
  fun aChangedIconReplacesOnlyItsOwnSize() {
    val old147 = png("budget", "s1", 147)
    val old96 = png("budget", "s1", 96)
    val new147 = png("budget", "s2", 147)
    assertFalse(old147.isFile)
    assertTrue(new147.isFile)
    assertTrue(old96.isFile)
  }

  @Test
  fun noTempFilesAreLeft() {
    png("notes", "s1", 147)
    assertTrue(root.resolve("notes").listFiles()!!.all { it.name.endsWith(".png") })
  }

  @Test
  fun theOldFlatLayoutIsSweptButFoldersStay() {
    root.resolve("espresso-1a2b.png").writeBytes(byteArrayOf(1))
    val keep = png("espresso", "s1", 147)
    IconFiles.sweepLegacy(root)
    assertFalse(root.resolve("espresso-1a2b.png").exists())
    assertTrue(keep.isFile)
  }
}
