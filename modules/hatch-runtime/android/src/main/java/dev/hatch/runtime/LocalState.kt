package dev.hatch.runtime

import android.content.Context
import java.io.File

/**
 * Per-app state in Hatch's private storage (SPEC 6.6), never on /sdcard:
 *   files/hatch/shared/<id>.log   Yjs update log, one base64 update per line
 *   files/hatch/store/<id>.json   useStore / hatch.store key-value
 * Compaction writes the full state to a temp file and renames it over the log,
 * so a crash mid-compaction keeps the old log.
 */
object LocalState {
  private fun dir(context: Context, name: String) = File(context.filesDir, "hatch/$name").apply { mkdirs() }
  private fun log(context: Context, id: String) = File(dir(context, "shared"), "$id.log")
  private fun store(context: Context, id: String) = File(dir(context, "store"), "$id.json")

  @Synchronized
  fun sharedLoad(context: Context, id: String): List<String> {
    val f = log(context, id)
    if (!f.isFile) return emptyList()
    return f.readLines().filter { it.isNotBlank() }
  }

  @Synchronized
  fun sharedAppend(context: Context, id: String, update: String) {
    log(context, id).appendText(update.trim() + "\n")
  }

  @Synchronized
  fun sharedCompact(context: Context, id: String, state: String) {
    val f = log(context, id)
    val tmp = File(f.parentFile, "$id.log.tmp")
    tmp.writeText(state.trim() + "\n")
    if (!tmp.renameTo(f)) {
      f.delete()
      tmp.renameTo(f)
    }
  }

  @Synchronized
  fun storeRead(context: Context, id: String): String? {
    val f = store(context, id)
    return if (f.isFile) f.readText() else null
  }

  @Synchronized
  fun storeWrite(context: Context, id: String, json: String) {
    val f = store(context, id)
    val tmp = File(f.parentFile, "$id.json.tmp")
    tmp.writeText(json)
    if (!tmp.renameTo(f)) {
      f.delete()
      tmp.renameTo(f)
    }
  }
}
