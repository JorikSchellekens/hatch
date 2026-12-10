package dev.hatch.launcher

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ApkCopyHookTest {
  @get:Rule val tmp = TemporaryFolder()
  private val pkg = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"
  private val manifest = """<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$pkg">
    <queries><package android:name="org.example.other"/></queries>
    <application android:label="App"><activity android:name="org.example.Main"/></application></manifest>"""

  @Test fun injectAddsOneProviderAndQueryEveryTime() {
    val once = ApkCopyHook.inject(manifest, pkg)
    val twice = ApkCopyHook.inject(once, pkg)
    for (xml in listOf(once, twice)) {
      assertEquals(1, Regex("dev\\.hatch\\.copyhook\\.AskHatchProvider").findAll(xml).count())
      assertEquals(1, Regex("android:name=\"dev\\.hatch\"").findAll(xml).count())
      assertTrue(xml.contains("$pkg.askhatch"))
      assertTrue(xml.contains("org.example.other"))
    }
    val stripped = ManifestDiff.parse(twice).documentElement.also { ApkCopyHook.strip(it) }
    assertEquals(0, stripped.getElementsByTagName("provider").length)
    assertEquals(1, stripped.getElementsByTagName("queries").length)
  }

  private fun dirs(tree: File) = File(tree, "smali").list()!!.sorted()

  @Test fun smaliGoesInTheNextClassesFolderAndMovesWithoutGaps() {
    val tree = tmp.newFolder("tree")
    File(tree, "smali/classes/org/example").mkdirs()
    File(tree, "smali/classes2/org/example").mkdirs()
    val files = mapOf("AskHatchProvider.smali" to ".class x".toByteArray())
    ApkCopyHook.installSmali(tree, files)
    assertEquals(listOf("classes", "classes2", "classes3"), dirs(tree))
    assertTrue(File(tree, "smali/classes3/dev/hatch/copyhook/AskHatchProvider.smali").isFile)
    // Again: replaced in place, not added twice.
    ApkCopyHook.installSmali(tree, files)
    assertEquals(listOf("classes", "classes2", "classes3"), dirs(tree))
    // A copy of the hook Claude put elsewhere is removed; app code next to it stays.
    File(tree, "smali/classes/dev/hatch/copyhook").mkdirs()
    File(tree, "smali/classes/dev/hatch/copyhook/Fake.smali").writeText("x")
    ApkCopyHook.installSmali(tree, files)
    assertFalse(File(tree, "smali/classes/dev").exists())
    assertTrue(File(tree, "smali/classes/org/example").isDirectory)
    assertEquals(listOf("classes", "classes2", "classes3"), dirs(tree))
  }
}
