package dev.hatch.runtime

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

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

  @Test
  fun theSyncPathNeverWaitsBehindAWorkerRender() {
    // The icon worker is drawing one of Espresso's icons; the JS thread's
    // synchronous appIcon for Espresso gets null at once instead of waiting.
    val drawing = CountDownLatch(1)
    val release = CountDownLatch(1)
    val worker = thread {
      IconFiles.get(root, "espresso", "s1", 147, false) { drawing.countDown(); release.await(); it.write(byteArrayOf(1)) }
    }
    assertTrue(drawing.await(5, TimeUnit.SECONDS))
    assertNull(IconFiles.getNow(root, "espresso", "s1", 120, false) { it.write(byteArrayOf(1)) })
    // A file made before is still handed out while the worker draws.
    val other = png("notes", "s1", 147)
    assertEquals(other, IconFiles.getNow(root, "notes", "s1", 147, false) { renders++; it.write(byteArrayOf(1)) })
    release.countDown()
    worker.join()
    val made = IconFiles.getNow(root, "espresso", "s1", 147, false) { renders++; it.write(byteArrayOf(1)) }
    assertTrue(made!!.isFile)
    assertEquals(1, renders)
  }

  @Test
  fun foldersOfDeletedAppsAreSwept() {
    val keep = png("budget", "s1", 147)
    val gone = png("old-app", "s1", 147)
    IconFiles.sweepGone(root) { it == "budget" }
    assertTrue(keep.isFile)
    assertFalse(gone.parentFile!!.exists())
  }
}
