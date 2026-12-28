package dev.hatch.launcher

import java.io.File
import org.w3c.dom.Element

/**
 * Copies built before the Hatch bubble carry an injected "Ask Hatch" tab: a
 * provider (dev.hatch.copyhook.AskHatchProvider) and a <queries> entry for
 * Hatch in the manifest, and its smali under dev/hatch/copyhook. The bubble
 * replaced it, so the next build of such a copy takes it out (ApkCopies.build);
 * nothing is injected any more. Delete this file once the owner's copies have
 * each been changed once. Pure JVM code: unit tested in OldAskHatchTabTest.
 */
internal object OldAskHatchTab {
  private const val PROVIDER = "dev.hatch.copyhook.AskHatchProvider"
  private const val HATCH = "dev.hatch"
  private val DIR = listOf("dev", "hatch", "copyhook")
  private val CLASSES = Regex("classes([0-9]*)")

  /** Removes the tab's provider and Hatch's <queries> entry. True when there was one. */
  fun strip(manifest: Element): Boolean {
    var found = false
    for (app in ManifestDiff.children(manifest, "application")) {
      for (p in ManifestDiff.children(app, "provider")) {
        if (p.getAttributeNS(ManifestDiff.ANDROID, "name") == PROVIDER) {
          app.removeChild(p)
          found = true
        }
      }
    }
    if (!found) return false
    for (q in ManifestDiff.children(manifest, "queries")) {
      for (p in ManifestDiff.children(q, "package")) {
        if (p.getAttributeNS(ManifestDiff.ANDROID, "name") == HATCH) q.removeChild(p)
      }
      if (ManifestDiff.children(q, "package").isEmpty() && ManifestDiff.children(q, "intent").isEmpty() &&
        ManifestDiff.children(q, "provider").isEmpty()) manifest.removeChild(q)
    }
    return true
  }

  /** Takes the tab out of a decoded tree: its smali (and the classesN it alone filled) and the manifest entries. */
  fun remove(tree: File) {
    val smali = File(tree, "smali")
    for (dir in smali.listFiles()?.filter { it.isDirectory && CLASSES.matches(it.name) }.orEmpty()) {
      val hook = DIR.fold(dir) { f, part -> File(f, part) }
      if (!hook.exists()) continue
      hook.deleteRecursively()
      var parent = hook.parentFile
      while (parent != null && parent != smali && parent.list()?.isEmpty() == true) {
        parent.delete()
        parent = parent.parentFile
      }
    }
    val manifest = File(tree, "AndroidManifest.xml")
    if (!manifest.isFile) return
    val doc = ManifestDiff.parse(manifest.readText())
    if (strip(doc.documentElement)) manifest.writeText(ApkCopyProject.write(doc))
  }
}
