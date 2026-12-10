package dev.hatch.runtime

import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap

/**
 * The generated-icon PNG cache (AppIcon.pngFile), plain java.io so it is unit
 * tested on the JVM (src/test/IconFilesTest.kt).
 *
 * Layout: `<root>/<id>/<size>-<l|d>-<stamp hash>.png`. Each app has its own
 * folder and each size and mode its own file, so a caller at one size never
 * touches the file another caller holds a URI to. A file appears only by an
 * atomic rename of a complete PNG. Only a file of the same size and mode with
 * an older stamp (the app's icon changed) is deleted.
 *
 * The bug this replaces (A2, 2026-12-05 to 2026-12-10): one flat folder, and
 * every call deleted all of the app's files with another key, other sizes
 * included. The bar's Recent list asks at 120 px, apps can ask at any size
 * (launcher.miniApps.icon), the grid and drawer at 56 dp in px. Each such call
 * deleted the file the grid and drawer still showed by URI (also saved in
 * bootCache across restarts), so their icons went blank after the next reload.
 * The prefix `<id>-` also matched other apps whose id starts with it.
 */
object IconFiles {
  private val locks = ConcurrentHashMap<String, Any>()

  fun name(stamp: String, size: Int, dark: Boolean): String =
    "$size-${if (dark) "d" else "l"}-${stamp.hashCode().toUInt().toString(16)}.png"

  /** The PNG for this app, size and mode, written by `write` when missing. */
  fun get(root: File, id: String, stamp: String, size: Int, dark: Boolean, write: (OutputStream) -> Unit): File {
    val dir = File(root, id)
    val name = name(stamp, size, dark)
    val f = File(dir, name)
    synchronized(locks.getOrPut(id) { Any() }) {
      if (f.isFile && f.length() > 0) return f
      dir.mkdirs()
      val tmp = File.createTempFile("$size-", ".tmp", dir)
      try {
        tmp.outputStream().use(write)
        if (tmp.length() == 0L) throw IOException("empty icon for $id")
        if (!tmp.renameTo(f)) throw IOException("could not move ${tmp.name} to $name")
      } finally {
        tmp.delete()
      }
      prune(dir, name, size, dark)
    }
    return f
  }

  /** Older pictures of the same size and mode, and temp files a crash left behind. */
  private fun prune(dir: File, keep: String, size: Int, dark: Boolean) {
    val prefix = "$size-${if (dark) "d" else "l"}-"
    val old = System.currentTimeMillis() - 60_000
    dir.listFiles()?.forEach { x ->
      val stale = x.name != keep && x.name.startsWith(prefix) && x.name.endsWith(".png")
      val deadTmp = x.name.endsWith(".tmp") && x.lastModified() < old
      if (stale || deadTmp) x.delete()
    }
  }

  /** Files of the old flat layout (`<id>-<key>.png` directly in root). */
  fun sweepLegacy(root: File) {
    root.listFiles()?.forEach { if (it.isFile) it.delete() }
  }
}
