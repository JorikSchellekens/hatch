package dev.hatch.runtime

import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Per-app log at /sdcard/Hatch/logs/<id>.log, trimmed to the last 500 lines.
 * Lines are buffered in memory and flushed at most every 250 ms per app.
 */
object AppLog {
  private const val KEEP = 500
  private val io = Executors.newSingleThreadScheduledExecutor()
  private val buffers = HashMap<String, ArrayDeque<String>>()
  private val dirty = HashSet<String>()

  fun append(id: String, line: String) {
    if (!HatchPaths.isValidId(id)) return
    io.execute {
      val buf = buffers.getOrPut(id) {
        val f = File(HatchPaths.logs, "$id.log")
        ArrayDeque(try { if (f.exists()) f.readLines().takeLast(KEEP) else emptyList() } catch (_: Exception) { emptyList() })
      }
      line.split('\n').forEach { buf.addLast(it) }
      while (buf.size > KEEP) buf.removeFirst()
      if (dirty.add(id)) io.schedule({ flush(id) }, 250, TimeUnit.MILLISECONDS)
    }
  }

  private fun flush(id: String) {
    dirty.remove(id)
    val buf = buffers[id] ?: return
    try {
      HatchPaths.logs.mkdirs()
      File(HatchPaths.logs, "$id.log").writeText(buf.joinToString("\n", postfix = "\n"))
    } catch (_: Exception) {
      // Logging must never take an app down (no storage access yet, disk full, ...).
    }
  }
}
