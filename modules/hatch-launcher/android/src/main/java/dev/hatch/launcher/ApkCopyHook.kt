package dev.hatch.launcher

import java.io.File
import org.w3c.dom.Element

/**
 * "Ask Hatch" inside every copy (owner requirement). Each build puts back:
 * - the prebuilt hook (modules/hatch-launcher/copyhook, shipped as smali in
 *   assets/copyhook) in its own smali/classesN folder, so it gets its own dex;
 * - its provider, dev.hatch.copyhook.AskHatchProvider, in the main process, not
 *   exported, no permissions. It adds the draggable "Ask Hatch" tab to each
 *   screen; a tap starts dev.hatch.action.EDIT_COPY with the copy's package;
 * - <queries><package android:name="dev.hatch"/></queries> so the copy can see Hatch.
 * Claude's tools refuse writes under dev/hatch/copyhook (hatchd apkCopyTools.mjs),
 * and anything Claude changes here is replaced at the next build. Pure JVM code:
 * unit tested in ApkCopyHookTest.
 */
internal object ApkCopyHook {
  const val PROVIDER = "dev.hatch.copyhook.AskHatchProvider"
  const val HATCH = "dev.hatch"
  const val ACTION = "dev.hatch.action.EDIT_COPY"
  const val EXTRA_PACKAGE = "dev.hatch.extra.PACKAGE"
  private const val ANDROID = ManifestDiff.ANDROID
  private val HOOK_DIR = listOf("dev", "hatch", "copyhook")
  private val CLASSES = Regex("classes([0-9]*)")

  /** Removes the hook's provider and its <queries> entry (both added by [inject]). */
  fun strip(manifest: Element) {
    for (app in ManifestDiff.children(manifest, "application")) {
      for (p in ManifestDiff.children(app, "provider")) {
        if (p.getAttributeNS(ANDROID, "name") == PROVIDER) app.removeChild(p)
      }
    }
    for (q in ManifestDiff.children(manifest, "queries")) {
      for (p in ManifestDiff.children(q, "package")) {
        if (p.getAttributeNS(ANDROID, "name") == HATCH) q.removeChild(p)
      }
      if (ManifestDiff.children(q, "package").isEmpty() && ManifestDiff.children(q, "intent").isEmpty() &&
        ManifestDiff.children(q, "provider").isEmpty()) manifest.removeChild(q)
    }
  }

  /** The manifest with exactly one copy of the hook. */
  fun inject(manifestXml: String, copyId: String): String {
    val doc = ManifestDiff.parse(manifestXml)
    val manifest = doc.documentElement
    strip(manifest)
    val app = ManifestDiff.children(manifest, "application").firstOrNull()
      ?: doc.createElement("application").also { manifest.appendChild(it) }
    app.appendChild(doc.createElement("provider").apply {
      setAttributeNS(ANDROID, "android:name", PROVIDER)
      setAttributeNS(ANDROID, "android:authorities", "$copyId.askhatch")
      setAttributeNS(ANDROID, "android:exported", "false")
    })
    // <queries> must come before <application> for older parsers; Android accepts any order.
    val queries = doc.createElement("queries")
    queries.appendChild(doc.createElement("package").apply { setAttributeNS(ANDROID, "android:name", HATCH) })
    manifest.insertBefore(queries, app)
    return ApkCopyProject.write(doc)
  }

  /**
   * Puts the hook's smali files (name to bytes) into a new smali/classesN after
   * removing any earlier copy of the hook, wherever it was.
   */
  fun installSmali(tree: File, files: Map<String, ByteArray>) {
    val smali = File(tree, "smali")
    val dirs = smali.listFiles()?.filter { it.isDirectory && CLASSES.matches(it.name) }.orEmpty()
    for (dir in dirs) {
      val hook = HOOK_DIR.fold(dir) { f, part -> File(f, part) }
      if (!hook.exists()) continue
      hook.deleteRecursively()
      // Drop the folders the hook made, and its classesN when nothing else is in it.
      var parent = hook.parentFile
      while (parent != null && parent != smali && (parent.list()?.isEmpty() == true)) {
        parent.delete()
        parent = parent.parentFile
      }
    }
    val used = smali.listFiles()?.filter { it.isDirectory && CLASSES.matches(it.name) }
      ?.map { CLASSES.matchEntire(it.name)!!.groupValues[1].ifEmpty { "1" }.toInt() }.orEmpty()
    // Android loads classes.dex, classes2.dex, ... and stops at the first gap.
    val next = if (used.isEmpty()) 1 else (1..used.size + 1).first { it !in used }
    check(next == used.size + 1) { "This app's code is split in a way Hatch can't add to." }
    val target = HOOK_DIR.fold(File(smali, if (next == 1) "classes" else "classes$next")) { f, part -> File(f, part) }
    target.mkdirs()
    for ((name, bytes) in files) {
      require(name.endsWith(".smali") && !name.contains('/')) { "Bad hook file $name" }
      File(target, name).writeBytes(bytes)
    }
  }
}
