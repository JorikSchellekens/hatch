package dev.hatch.runtime

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream

/**
 * Hatch's Bare processes (SPEC 6.10). Each job runs in its own process:
 * the groups engine (one, GroupsEngine) and each app's worker (Workers).
 * A crash ends only that process; the launcher and the other jobs keep going.
 *
 * The runtime is libbare.so in nativeLibraryDir with its native addons next to
 * it (lib<addon>.<version>.so, found through LD_LIBRARY_PATH), and the code is
 * assets/bare/hatch-bare.bundle, copied once per APK into code_cache.
 *
 * The wire is packages/bare/src/frames.js: JSON lines, and binary frames
 * {"bin":1,"n":N,...}\n followed by N bytes. stderr goes to the job's log.
 */
object BareHost {
  private const val TAG = "HatchBare"
  const val MAX_LINE = 1024 * 1024
  const val MAX_BIN = 16 * 1024 * 1024

  fun available(context: Context): Boolean =
    File(context.applicationInfo.nativeLibraryDir, "libbare.so").exists() && hasAsset(context)

  private fun hasAsset(context: Context) = try {
    context.assets.open("bare/hatch-bare.bundle").close()
    true
  } catch (_: Exception) {
    false
  }

  /** The bundle in code_cache, refreshed when the APK changes. */
  @Synchronized
  fun bundle(context: Context): File {
    val dir = File(context.codeCacheDir, "bare").apply { mkdirs() }
    val out = File(dir, "hatch-bare.bundle")
    val stamp = File(dir, "stamp")
    val version = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
    if (!out.exists() || !stamp.exists() || stamp.readText() != version) {
      val tmp = File(dir, "hatch-bare.bundle.tmp")
      context.assets.open("bare/hatch-bare.bundle").use { input -> tmp.outputStream().use { input.copyTo(it) } }
      tmp.renameTo(out)
      // Libraries app workers can require (assets/bare/libs, e.g. webtorrent.cjs).
      val libs = File(dir, "libs")
      libs.deleteRecursively()
      libs.mkdirs()
      for (name in context.assets.list("bare/libs") ?: emptyArray()) {
        context.assets.open("bare/libs/$name").use { input -> File(libs, name).outputStream().use { input.copyTo(it) } }
      }
      stamp.writeText(version)
    }
    return out
  }

  /** Where the worker libraries are (next to the bundle). */
  fun libsDir(context: Context): File = File(bundle(context).parentFile, "libs")

  class Proc internal constructor(
    val key: String,
    private val process: Process,
    private val stdin: OutputStream,
  ) {
    @Volatile var exited = false
      internal set

    fun sendJson(obj: JSONObject) = write((obj.toString() + "\n").toByteArray())

    fun sendBin(meta: JSONObject, bytes: ByteArray) {
      meta.put("bin", 1).put("n", bytes.size)
      val head = (meta.toString() + "\n").toByteArray()
      synchronized(stdin) {
        stdin.write(head)
        stdin.write(bytes)
        stdin.flush()
      }
    }

    private fun write(b: ByteArray) {
      synchronized(stdin) {
        stdin.write(b)
        stdin.flush()
      }
    }

    fun stop() {
      try {
        synchronized(stdin) { stdin.close() } // the process sees end of input and exits
      } catch (_: Exception) {
      }
      Thread {
        try {
          Thread.sleep(3000)
        } catch (_: InterruptedException) {
        }
        if (!exited) process.destroyForcibly()
      }.start()
    }

    fun kill() = process.destroyForcibly()
  }

  interface Listener {
    fun onJson(obj: JSONObject)
    fun onBin(meta: JSONObject, bytes: ByteArray) {}
    fun onStderr(line: String) {}
    fun onExit(code: Int)
  }

  /** Starts `bare hatch-bare.bundle <args>`. */
  fun start(context: Context, key: String, args: List<String>, listener: Listener): Proc {
    val lib = context.applicationInfo.nativeLibraryDir
    val cmd = listOf(File(lib, "libbare.so").absolutePath, bundle(context).absolutePath) + args
    val tmp = File(context.cacheDir, "bare-tmp").apply { mkdirs() }
    val pb = ProcessBuilder(cmd).directory(context.filesDir)
    pb.environment().apply {
      put("LD_LIBRARY_PATH", lib)
      put("TMPDIR", tmp.absolutePath)
      put("HOME", context.filesDir.absolutePath)
    }
    val process = pb.start()
    val proc = Proc(key, process, process.outputStream)
    Thread({ readFrames(process.inputStream, listener) }, "bare-out-$key").start()
    Thread({
      process.errorStream.bufferedReader().forEachLine { line ->
        runCatching { listener.onStderr(line) }
      }
    }, "bare-err-$key").start()
    Thread({
      val code = try {
        process.waitFor()
      } catch (_: InterruptedException) {
        -1
      }
      proc.exited = true
      Log.i(TAG, "$key exited with $code")
      runCatching { listener.onExit(code) }
    }, "bare-wait-$key").start()
    return proc
  }

  private fun readFrames(input: InputStream, listener: Listener) {
    val buf = ByteArray(64 * 1024)
    val line = ByteArrayOutputStream()
    var want: JSONObject? = null
    var bin: ByteArrayOutputStream? = null
    var need = 0
    try {
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        var i = 0
        while (i < n) {
          if (want != null) {
            val take = minOf(need, n - i)
            bin!!.write(buf, i, take)
            i += take
            need -= take
            if (need == 0) {
              val meta = want!!
              val bytes = bin!!.toByteArray()
              want = null
              runCatching { listener.onBin(meta, bytes) }
              bin = null
            }
            continue
          }
          val b = buf[i]
          i += 1
          if (b == '\n'.code.toByte()) {
            val text = line.toString(Charsets.UTF_8.name())
            line.reset()
            if (text.isBlank()) continue
            val obj = try {
              JSONObject(text)
            } catch (e: Exception) {
              Log.w(TAG, "bad frame line: ${text.take(200)}")
              continue
            }
            if (obj.optInt("bin", 0) == 1) {
              need = obj.optInt("n", -1)
              if (need < 0 || need > MAX_BIN) throw IllegalStateException("binary frame too big")
              want = obj
              bin = ByteArrayOutputStream(need)
              if (need == 0) {
                runCatching { listener.onBin(obj, ByteArray(0)) }
                want = null
                bin = null
              }
            } else {
              runCatching { listener.onJson(obj) }
            }
          } else {
            line.write(b.toInt())
            if (line.size() > MAX_LINE) throw IllegalStateException("frame line too long")
          }
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "frames stopped: ${e.message}")
    }
  }
}
