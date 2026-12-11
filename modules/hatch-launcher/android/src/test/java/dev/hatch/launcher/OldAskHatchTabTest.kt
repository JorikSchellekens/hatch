package dev.hatch.launcher

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class OldAskHatchTabTest {
  @get:Rule val tmp = TemporaryFolder()
  private val pkg = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"

  /** A manifest as the old ApkCopyHook.inject left it. */
  private val hooked = """<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$pkg">
    <queries><package android:name="org.example.other"/></queries>
    <queries><package android:name="dev.hatch"/></queries>
    <application android:label="App"><activity android:name="org.example.Main"/>
    <provider android:name="dev.hatch.copyhook.AskHatchProvider" android:authorities="$pkg.askhatch" android:exported="false"/></application></manifest>"""

  @Test fun theManifestLosesTheTabAndKeepsEverythingElse() {
    val doc = ManifestDiff.parse(hooked)
    assertTrue(OldAskHatchTab.strip(doc.documentElement))
    val xml = ApkCopyProject.write(doc)
    assertFalse(xml.contains("copyhook"))
    assertFalse(xml.contains("android:name=\"dev.hatch\""))
    assertTrue(xml.contains("org.example.other"))
    assertTrue(xml.contains("org.example.Main"))
    assertEquals(1, doc.documentElement.getElementsByTagName("queries").length)
  }

  @Test fun aCopyWithoutTheTabIsLeftAlone() {
    val clean = hooked.replace(Regex("<provider[^>]*/>"), "")
    assertFalse(OldAskHatchTab.strip(ManifestDiff.parse(clean).documentElement))
  }

  @Test fun theTreeLosesItsSmaliAndTheEmptyClassesFolder() {
    val tree = tmp.newFolder("tree")
    File(tree, "smali/classes/org/example").mkdirs()
    File(tree, "smali/classes/org/example/Main.smali").writeText(".class x")
    File(tree, "smali/classes2/dev/hatch/copyhook").mkdirs()
    File(tree, "smali/classes2/dev/hatch/copyhook/AskHatchProvider.smali").writeText(".class y")
    File(tree, "AndroidManifest.xml").writeText(hooked)
    OldAskHatchTab.remove(tree)
    assertFalse(File(tree, "smali/classes2").exists())
    assertTrue(File(tree, "smali/classes/org/example/Main.smali").isFile)
    assertFalse(File(tree, "AndroidManifest.xml").readText().contains("copyhook"))
  }
}
