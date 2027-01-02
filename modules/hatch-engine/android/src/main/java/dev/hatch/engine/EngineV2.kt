package dev.hatch.engine

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.provider.Settings
import android.system.Os
import android.util.Log
import dev.hatch.runtime.Engine
import dev.hatch.runtime.HatchPaths
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The v2 engine: hatchd and the official Claude Code CLI running inside Hatch,
 * with no Termux (SPEC 1 "Runtime", 11 "Then" item 6). Findings it builds on are
 * in PROGRESS.md ("v2 runtime spike").
 *
 * - Executables ship in the APK as jniLibs lib*.so (extractNativeLibs), because an
 *   app may only execute files from its nativeLibraryDir. Symlinks in app storage
 *   (engine/bin) give them their normal names; SELinux checks the target.
 * - claude is never in the APK. It is downloaded from downloads.claude.ai at the
 *   pinned version, checked against the release manifest and the pin, stored
 *   read-only, and run unmodified through libclaudeexe.so (musl's loader with a
 *   34-line patch: loads $HATCH_CLAUDE_BIN, keeps argv[0], reads $HATCH_RESOLV_CONF).
 * - hatchd runs under the bundled Bun as a child process of Hatch's engine
 *   process (":engine", EngineService), not of the app process, so closing a
 *   Hatch window in Recents does not kill it. The app reaches this object
 *   through EngineClient; everything here runs in the engine process.
 *
 * Everything runs on one worker thread; status changes go to [listeners].
 */
object EngineV2 {
  private const val TAG = "HatchEngine"

  /** Pinned Claude Code version. Hatch updates it by shipping a new pin (DISABLE_AUTOUPDATER=1). */
  const val CLAUDE_VERSION = "2.1.337"
  /** sha256 of the unpacked linux-arm64-musl binary for CLAUDE_VERSION (from its manifest.json). */
  const val CLAUDE_SHA256 = "7ba572ed08c0ff12023ac1e21a5f774b2a6b07b092594514b7e6ba03c53b017d"
  private const val RELEASES = "https://downloads.claude.ai/claude-code-releases"
  private const val PLATFORM = "linux-arm64-musl"
  private const val PORT = 7457

  /** Executables in nativeLibraryDir -> their names in engine/bin. */
  private val EXES = linkedMapOf(
    "bash" to "libtbash.so",
    "git" to "libtgit.so",
    "esbuild" to "libesbuild.so",
    "bun" to "libbun.so",
    "claude" to "libclaudeexe.so",
  )

  // ---- status ----
  @Volatile var status: Map<String, Any?> = statusMap("idle", null)
    private set
  private val listeners = mutableListOf<(Map<String, Any?>) -> Unit>()
  private var lastProgressAt = 0L

  fun addListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.add(l) }
  fun removeListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.remove(l) }

  private var engineKind = "v2"
  private var fellBack = false
  /** Checking the built-in engine while Termux serves (tryAgain): failures land in [quietFailure], the status stays Termux's. */
  private var quiet = false
  private var quietFailure: String? = null
  /** Moving from Termux to the built-in engine: until it is ready once, any failure goes back to Termux. */
  @Volatile private var trial = false

  private fun statusMap(phase: String, reason: String?, detail: String? = null, progress: Map<String, Any?>? = null) = mapOf(
    "phase" to phase,
    "engine" to engineKind,
    "fellBack" to fellBack,
    "progress" to progress,
    "reason" to reason,
    "detail" to detail,
    "claudeVersion" to CLAUDE_VERSION,
    "fallback" to if (fellBack) report() else null,
    "at" to System.currentTimeMillis().toDouble(),
  )

  private fun emit(phase: String, reason: String? = null, detail: String? = null, progress: Map<String, Any?>? = null) {
    if (quiet) {
      if (phase == "failed") quietFailure = listOfNotNull(reason, detail).joinToString(": ")
      return
    }
    status = statusMap(phase, reason, detail, progress)
    if (phase != "downloading") Log.i(TAG, "status $phase ${reason ?: ""} ${detail ?: ""} (engine $engineKind)")
    val copy = synchronized(listeners) { listeners.toList() }
    for (l in copy) try { l(status) } catch (e: Exception) { Log.w(TAG, "listener", e) }
  }

  // ---- state on disk ----
  private lateinit var app: Context
  private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "hatch-engine").apply { isDaemon = true } }
  private val files get() = app.filesDir
  private val engineDir get() = File(files, "engine")
  private val binDir get() = File(engineDir, "bin")
  private val libDir get() = File(engineDir, "lib")
  private val hatchdDir get() = File(engineDir, "hatchd")
  private val claudeDir get() = File(engineDir, "claude")
  private val claudeBin get() = File(File(claudeDir, CLAUDE_VERSION), "claude")
  private val resolvConf get() = File(engineDir, "resolv.conf")
  private val stateFile get() = File(engineDir, "state.json")
  private val home get() = File(files, "home")
  private val tmp get() = File(app.cacheDir, "engine-tmp")
  private val nld get() = app.applicationInfo.nativeLibraryDir

  private fun readState(): JSONObject = try {
    JSONObject(stateFile.readText())
  } catch (_: Exception) {
    JSONObject()
  }

  private fun writeState(update: (JSONObject) -> Unit) {
    val s = readState()
    update(s)
    engineDir.mkdirs()
    val t = File(engineDir, "state.json.tmp")
    t.writeText(s.toString(2))
    t.renameTo(stateFile)
  }

  private fun timing(key: String, ms: Long) {
    Log.i(TAG, "timing $key ${ms} ms")
    writeState { s -> s.put("timings", (s.optJSONObject("timings") ?: JSONObject()).put(key, ms)) }
  }

  fun mode(): String = readState().optString("mode", "auto").ifEmpty { "auto" }

  fun setMode(context: Context, m: String) {
    init(context)
    require(m == "auto" || m == "v2" || m == "termux") { "mode must be auto, v2 or termux" }
    writeState { it.put("mode", m) }
  }

  @Synchronized
  fun init(context: Context) {
    if (::app.isInitialized) return
    app = context.applicationContext
    val s = readState()
    fellBack = s.optBoolean("fellBack", false)
    engineKind = chooseKind(s)
    status = statusMap("idle", null)
  }

  private fun chooseKind(s: JSONObject): String = when (s.optString("mode", "auto")) {
    "termux" -> "termux"
    "v2" -> "v2"
    else -> if (s.optBoolean("fellBack", false)) "termux" else "v2"
  }

  // ---- public entry points (any thread) ----
  @Volatile private var running = false

  /**
   * hatchd has exactly one owner: the ":engine" process. Two processes each
   * starting it kill each other's hatchd over port 7457 (seen with the overnight
   * worker, which runs in the app process). Anything outside ":engine" goes
   * through EngineClient.
   */
  private fun ownsHatchd(what: String): Boolean {
    val name = try { android.app.Application.getProcessName() } catch (_: Exception) { "" }
    if (name.endsWith(":engine")) return true
    Log.e(TAG, "EngineV2.$what refused in process \"$name\": only the :engine process runs hatchd; use EngineClient", Throwable("caller"))
    return false
  }

  /** Sets up (if needed) and starts the engine. Idempotent. Engine process only. */
  fun start(context: Context) {
    if (!ownsHatchd("start")) return
    init(context)
    // Started, the engine process outlives "remove task" (see EngineService).
    EngineService.keep(app)
    synchronized(this) {
      if (running) return
      running = true
    }
    worker.execute {
      try {
        // A hatchd that is alive is starting or serving: never a second one
        // (HatchdStart). On the worker, so restart's stop runs first.
        if (!HatchdStart.mayStart(running = hatchd?.isAlive == true)) {
          Log.i(TAG, "start: hatchd is already running (${status["phase"]})")
          return@execute
        }
        // Between two tries of a move: startHatchd is already on its way.
        if (trial) return@execute
        run()
      } catch (e: Throwable) {
        Log.e(TAG, "engine start failed", e)
        emit("failed", "unknown", e.toString())
      } finally {
        running = false
      }
    }
  }

  /** Stops hatchd and starts again (bar "restart the engine", or after an update). */
  fun restart(context: Context) {
    if (!ownsHatchd("restart")) return
    init(context)
    worker.execute { stopHatchd(); trial = false }
    restarts.clear()
    start(context)
  }

  // ---- the setup ----
  private fun run() {
    val s = readState()
    engineKind = chooseKind(s)
    fellBack = s.optBoolean("fellBack", false) && engineKind == "termux"
    writeState { it.put("engine", engineKind) }
    if (engineKind == "termux") {
      termuxStatus()
      return tryAgain()
    }
    if (!prepare(s)) return
    // First run: the download went ahead while the person was still reading. hatchd lives in
    // Hatch's folder, so it waits for that; Hatch calls start() again once it is allowed.
    if (!Environment.isExternalStorageManager()) return emit("failed", "folder")
    startHatchd()
  }

  /** Everything before hatchd starts. False when it failed (already reported). */
  private fun prepare(s: JSONObject): Boolean {
    emit("preparing")
    val t0 = System.currentTimeMillis()
    val missing = EXES.values.filter { !File(nld, it).isFile }
    if (missing.isNotEmpty()) return no("not in this build: ${missing.joinToString()}")
    links()
    writeResolvConf()
    watchNetwork()
    val apkStamp = app.packageManager.getPackageInfo(app.packageName, 0).lastUpdateTime.toString()
    if (s.optString("toolsChecked") != apkStamp) {
      val err = selfTestTools()
      if (err != null) return no(err)
      writeState { it.put("toolsChecked", apkStamp) }
    }
    timing("prepareTools", System.currentTimeMillis() - t0)

    if (!claudeBin.isFile || s.optString("claudeChecked") != "$CLAUDE_VERSION:$CLAUDE_SHA256") {
      if (!claudeBin.isFile && !download()) return false
      emit("preparing")
      val t1 = System.currentTimeMillis()
      val v = runTool(listOf(File(binDir, "claude").path, "--version"), 60)
      timing("claudeFirstRun", System.currentTimeMillis() - t1)
      if (v == null || !v.second.contains(CLAUDE_VERSION)) {
        return no("claude --version: ${v?.first} ${v?.second?.take(300)}")
      }
      writeState { it.put("claudeChecked", "$CLAUDE_VERSION:$CLAUDE_SHA256").put("claudeVersion", CLAUDE_VERSION) }
      removeOldClaudes()
    }
    return true
  }

  private fun no(detail: String): Boolean {
    unsupported(detail)
    return false
  }

  private fun unsupported(detail: String) {
    Log.e(TAG, "v2 engine unsupported here: $detail")
    if (quiet) {
      quietFailure = detail
      return
    }
    trial = false
    writeState { it.put("v2Error", detail) }
    if (mode() == "auto") {
      putRetry(EngineRetry.failed(lastRetry(), retryNow()))
      fellBack = true
      engineKind = "termux"
      writeState { it.put("fellBack", true).put("engine", "termux") }
      emit("failed", "unsupported", detail)
      termuxStatus()
    } else {
      emit("failed", "unsupported", detail)
    }
  }

  /** The Termux engine is driven by the JS client (v1 code). Here: is its hatchd answering? */
  private fun termuxStatus() {
    if (portOpen()) emit("ready") else emit("failed", "needsTermux")
  }

  // ---- back to the built-in engine (EngineRetry has the rules) ----
  private fun retryNow() = EngineRetry.Now(
    app.packageManager.getPackageInfo(app.packageName, 0).lastUpdateTime.toString(),
    Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, 0),
  )

  private fun lastRetry(): EngineRetry.Last? =
    readState().optJSONObject("retry")?.let { EngineRetry.Last(it.optString("stamp"), it.optInt("boot"), it.optInt("restarts")) }

  private fun putRetry(r: EngineRetry.Last) =
    writeState { it.put("retry", JSONObject().put("stamp", r.stamp).put("boot", r.boot).put("restarts", r.restarts)) }

  private fun report(): String = EngineRetry.report(
    hatch = try { app.packageManager.getPackageInfo(app.packageName, 0).let { "${it.versionName} (${it.longVersionCode})" } } catch (_: Exception) { "?" },
    phone = "${Build.MANUFACTURER} ${Build.MODEL}",
    android = Build.VERSION.RELEASE,
    why = readState().optString("v2Error"),
    last = lastRetry(),
  )

  /**
   * Termux serves. After an update or a restart of the phone, check the built-in engine beside
   * it. When it works, change over as soon as no change is running. Worker thread.
   */
  private fun tryAgain() {
    if (!fellBack || mode() != "auto") return
    val now = retryNow()
    if (readState().optString("retryPassed") == now.stamp) return moveWhenFree()
    val next = EngineRetry.next(lastRetry(), now) ?: return
    putRetry(next)
    Log.i(TAG, "trying the built-in engine again (restart ${next.restarts} of ${EngineRetry.RESTART_TRIES} in this build)")
    quietFailure = null
    quiet = true
    val ok = try {
      prepare(readState())
    } catch (e: Exception) {
      quietFailure = e.toString()
      false
    } finally {
      quiet = false
    }
    if (!ok) {
      writeState { it.put("v2Error", quietFailure ?: "unknown") }
      Log.w(TAG, "the built-in engine still does not work here: $quietFailure")
      return termuxStatus()
    }
    writeState { it.put("retryPassed", now.stamp) }
    moveWhenFree()
  }

  private var moveWaiting = false

  /** Worker thread. Looks again every minute while the Termux engine is busy or does not answer. */
  private fun moveWhenFree() {
    if (engineKind != "termux" || mode() != "auto" || moveWaiting) return
    val open = portOpen()
    if (EngineRetry.move(open, if (open) SelfUpdate.engineBusy(app) else null) == EngineRetry.Move.GO) return move()
    moveWaiting = true
    Thread({
      try { Thread.sleep(60_000) } catch (_: InterruptedException) {}
      worker.execute { moveWaiting = false; moveWhenFree() }
    }, "hatch-engine-move").apply { isDaemon = true }.start()
  }

  /** On disk the phone stays on Termux until hatchd is ready (onReady), so a crash in here ends up there. */
  private fun move() {
    Log.i(TAG, "changing over to the built-in engine")
    writeState { it.remove("retryPassed") }
    restarts.clear()
    portRetry = false
    trial = true
    fellBack = false
    engineKind = "v2"
    emit("starting")
    if (portOpen()) {
      if (!stopTermuxHatchd()) return unsupported("Termux's engine holds port $PORT and Hatch may not stop it")
      val until = System.currentTimeMillis() + 10_000
      while (portOpen()) {
        if (System.currentTimeMillis() > until) return unsupported("Termux's engine did not stop")
        Thread.sleep(300)
      }
    }
    try {
      startHatchd()
    } catch (e: Exception) {
      unsupported("could not start hatchd: $e")
    }
  }

  private fun portOpen(): Boolean = try {
    Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 500); true }
  } catch (_: IOException) {
    false
  }

  /** engine/bin symlinks to the executables, engine/lib symlinks for versioned sonames. */
  private fun links() {
    binDir.mkdirs(); libDir.mkdirs(); home.mkdirs(); tmp.mkdirs()
    File(engineDir, "git-templates").mkdirs()
    fun link(target: String, at: File) {
      try {
        if (at.exists() || isSymlink(at)) {
          if (Os.readlink(at.path) == target) return
          at.delete()
        }
      } catch (_: Exception) {
        at.delete()
      }
      Os.symlink(target, at.path)
    }
    for ((name, lib) in EXES) link("$nld/$lib", File(binDir, name))
    // jniLibs only takes lib*.so: libz.so.1 ships as libz.so.1.so.
    File(nld).listFiles()?.filter { Regex("""^lib.+\.so\.\d+\.so$""").matches(it.name) }?.forEach {
      link(it.path, File(libDir, it.name.removeSuffix(".so")))
    }
  }

  private fun isSymlink(f: File) = try {
    android.system.OsConstants.S_ISLNK(Os.lstat(f.path).st_mode)
  } catch (_: Exception) {
    false
  }

  /** Environment for hatchd and everything it runs. */
  private fun env(): Map<String, String> = mapOf(
    "HOME" to home.path,
    "TMPDIR" to tmp.path,
    "PATH" to "${binDir.path}:/system/bin",
    "LD_LIBRARY_PATH" to "${libDir.path}:$nld",
    "SHELL" to File(binDir, "bash").path,
    "LANG" to "C.UTF-8",
    "TERM" to "dumb",
    "GIT_EXEC_PATH" to binDir.path,
    "GIT_TEMPLATE_DIR" to File(engineDir, "git-templates").path,
    "GIT_CONFIG_NOSYSTEM" to "1",
    // Every git under hatchd (its own, the ones git starts, Claude's) trusts Hatch's repos whoever
    // owns their files: "dubious ownership" stopped a built-in app update (build 264). hatchd's
    // git wrapper adds the same (hatchd config.mjs gitSafeEnv).
    "GIT_CONFIG_COUNT" to "1",
    "GIT_CONFIG_KEY_0" to "safe.directory",
    "GIT_CONFIG_VALUE_0" to "*",
    "ESBUILD_BINARY_PATH" to File(binDir, "esbuild").path,
    "HATCH_RESOLV_CONF" to resolvConf.path,
    "HATCH_CLAUDE_BIN" to claudeBin.path,
    // Hatch updates claude itself, by pin (see CLAUDE_VERSION).
    "DISABLE_AUTOUPDATER" to "1",
    "HATCH_ENGINE" to "v2",
    "HATCH_CLAUDE" to claudePrefix(),
    // Hatch's private storage (Engine.token), never /sdcard (SPEC 4.3).
    "HATCH_TOKEN_FILE" to File(files, "hatchd-token").path,
    "HATCH_ROOT" to HatchPaths.root.path,
    // Hatch's private storage for hatchd's own files Android reads too (automations.json, SPEC 6.9).
    "HATCH_PRIVATE" to File(files, "hatch").path,
    // App copies (HatchLauncher ApkCopies.kt): edits in progress, and the decoded projects they read.
    "HATCH_APK_COPY_WORK" to File(app.noBackupFilesDir, "app-copy-work").path,
    "HATCH_APK_COPY_PROJECTS" to File(app.noBackupFilesDir, "app-copies").path,
  ) + apkEnv()

  /**
   * Which APK this is, so hatchd can tell the first start after a Hatch update
   * (hatchd/src/afterUpdate.mjs, SPEC 3.3 "Getting fixed"): the build number
   * (CI run number) and the install time (local builds all use code 1).
   */
  private fun apkEnv(): Map<String, String> = try {
    val info = app.packageManager.getPackageInfo(app.packageName, 0)
    mapOf("HATCH_APK_VERSION" to info.longVersionCode.toString(), "HATCH_APK_STAMP" to info.lastUpdateTime.toString())
  } catch (_: Exception) {
    emptyMap()
  }

  /**
   * TEST ONLY: `adb shell setprop debug.hatch.mock_api http://10.0.2.2:47123` points
   * claude at a local stand-in for the Messages API (scripts/engine/test/mock-api.mjs),
   * so a whole turn can be tested on an emulator without anyone's login. Only adb
   * (shell) can set debug.* properties, and only loopback or the emulator's host
   * address is accepted, so this can never send a real account's work or bill an
   * API key. Unset in normal use: claude runs with no ANTHROPIC_* at all (SPEC 4.1).
   */
  private fun prop(name: String): String = try {
    ProcessBuilder("/system/bin/getprop", name).start().inputStream.bufferedReader().readText().trim()
  } catch (_: Exception) {
    ""
  }

  private fun mockApi(): String? = prop("debug.hatch.mock_api").takeIf { Regex("""^http://(127\.0\.0\.1|10\.0\.2\.2):\d+$""").matches(it) }

  /**
   * TEST ONLY, and only together with the mock API: `debug.hatch.test_token` (16+
   * chars) is a second hello token, so an adb-forwarded test driver
   * (scripts/engine/test/turn.mjs) can send a turn without reading Hatch's private token.
   */
  private fun testEnv(): Map<String, String> {
    if (mockApi() == null) return emptyMap()
    val t = prop("debug.hatch.test_token")
    return if (t.length >= 16) mapOf("HATCH_TEST_TOKEN" to t) else emptyMap()
  }

  private fun claudePrefix(): String {
    val mock = mockApi() ?: ""
    if (mock.isNotEmpty()) {
      Log.w(TAG, "TEST: claude uses the mock API at $mock")
      return "[\"/system/bin/env\",\"ANTHROPIC_BASE_URL=$mock\",\"CLAUDE_CODE_OAUTH_TOKEN=mock-test\",\"claude\"]"
    }
    return "[\"claude\"]"
  }

  private fun process(cmd: List<String>): ProcessBuilder {
    val pb = ProcessBuilder(cmd)
    val e = pb.environment()
    e.keys.filter { it.startsWith("ANTHROPIC_") || it.startsWith("CLAUDE") }.forEach { e.remove(it) }
    e.putAll(env())
    e.putAll(testEnv())
    return pb
  }

  /** Runs a short command; returns (exit code, output) or null when it could not start or timed out. */
  private fun runTool(cmd: List<String>, timeoutS: Long, cwd: File = home): Pair<Int, String>? = try {
    val p = process(cmd).directory(cwd).redirectErrorStream(true).start()
    p.outputStream.close()
    val out = StringBuilder()
    val reader = Thread { try { p.inputStream.bufferedReader().forEachLine { synchronized(out) { if (out.length < 20000) out.appendLine(it) } } } catch (_: Exception) {} }
    reader.start()
    if (!p.waitFor(timeoutS, TimeUnit.SECONDS)) {
      p.destroyForcibly(); null
    } else {
      reader.join(2000)
      Pair(p.exitValue(), synchronized(out) { out.toString() })
    }
  } catch (e: Exception) {
    Log.w(TAG, "could not run ${cmd.firstOrNull()}", e)
    null
  }

  /** Every bundled tool must start in this app's sandbox (SELinux, seccomp), or v2 is not usable here. */
  private fun selfTestTools(): String? {
    val t0 = System.currentTimeMillis()
    val checks = listOf(
      listOf("$nld/libbun.so", "--version") to Regex("""^\d+\.\d+"""),
      listOf(File(binDir, "git").path, "--version") to Regex("git version"),
      listOf(File(binDir, "bash").path, "-c", "echo hatch-ok") to Regex("hatch-ok"),
      listOf(File(binDir, "esbuild").path, "--version") to Regex("""\d+\.\d+"""),
    )
    for ((cmd, want) in checks) {
      val r = runTool(cmd, 30) ?: return "${File(cmd[0]).name} did not run"
      if (r.first != 0 || !want.containsMatchIn(r.second)) return "${File(cmd[0]).name}: exit ${r.first} ${r.second.take(300)}"
      Log.i(TAG, "${File(cmd[0]).name}: ${r.second.trim().take(80)}")
    }
    timing("selfTest", System.currentTimeMillis() - t0)
    return null
  }

  // ---- claude download ----
  private fun download(again: Boolean = false): Boolean {
    val t0 = System.currentTimeMillis()
    emit("downloading", progress = progress(0, null))
    val base = "$RELEASES/$CLAUDE_VERSION"
    val manifest = try {
      JSONObject(httpText("$base/manifest.json"))
    } catch (e: UnknownHostException) {
      emit("failed", "offline", e.toString()); return false
    } catch (e: IOException) {
      emit("failed", if (isOnline()) "download" else "offline", e.toString()); return false
    }
    val plat = manifest.optJSONObject("platforms")?.optJSONObject(PLATFORM)
    val sha = plat?.optString("checksum")
    val size = plat?.optLong("size") ?: 0L
    if (sha.isNullOrEmpty() || !sha.equals(CLAUDE_SHA256, ignoreCase = true)) {
      emit("failed", "checksum", "manifest checksum $sha does not match the pin"); return false
    }
    // Room for the .zst, the unpacked binary and some slack.
    val cacheZst = File(app.cacheDir, "claude-$CLAUDE_VERSION.zst")
    val need = size + 200L * 1024 * 1024 - (if (cacheZst.isFile) cacheZst.length() else 0)
    val free = StatFs(files.path).availableBytes
    if (free < need) {
      emit("failed", "storage", "need ${need / 1048576} MB, have ${free / 1048576} MB"); return false
    }
    val zstOk = try {
      fetchTo("$base/$PLATFORM/claude.zst", cacheZst)
    } catch (e: UnknownHostException) {
      emit("failed", "offline", e.toString()); return false
    } catch (e: IOException) {
      emit("failed", if (isOnline()) "download" else "offline", e.toString()); return false
    }
    if (!zstOk) return false
    timing("download", System.currentTimeMillis() - t0)
    writeState { it.put("downloadBytes", cacheZst.length()) }

    emit("preparing")
    val t1 = System.currentTimeMillis()
    val dir = claudeBin.parentFile!!
    dir.setWritable(true, true)
    dir.mkdirs()
    copyHatchd()
    val r = runTool(listOf("$nld/libbun.so", File(hatchdDir, "tools.mjs").path, "unzstd", cacheZst.path, claudeBin.path, CLAUDE_SHA256), 900)
    timing("unpack", System.currentTimeMillis() - t1)
    val line = r?.second?.lines()?.lastOrNull { it.startsWith("{") }
    val res = try { JSONObject(line ?: "{}") } catch (_: Exception) { JSONObject() }
    if (r == null || r.first != 0 || !res.optBoolean("ok")) {
      Log.e(TAG, "unpack failed: ${r?.first} ${r?.second?.take(500)}")
      // A damaged file goes, and is fetched once more: kept, it failed again at every "Try again". It stays when
      // nothing was said about it (the tool was killed) or Android's answer was no (ENOSPC, EACCES).
      val error = res.optString("error")
      if (error.isNotEmpty() && !Regex("""^E[A-Z]{3,}\b""").containsMatchIn(error)) {
        cacheZst.delete()
        if (!again) return download(again = true)
      }
      if (error.startsWith("ENOSPC")) {
        emit("failed", "storage", error)
      } else if (error == "checksum") {
        emit("failed", "checksum", "unpacked sha256 ${res.optString("sha256")}")
      } else if (r == null) {
        unsupported("bun could not unpack claude")
      } else {
        emit("failed", "unknown", "unpack: ${r.second.take(300)}")
      }
      return false
    }
    cacheZst.delete()
    // Read-only: claude is run as downloaded, never changed.
    claudeBin.setWritable(false, false)
    claudeBin.setExecutable(false, false)
    claudeBin.setReadable(true, true)
    dir.setWritable(false, false)
    return true
  }

  private fun removeOldClaudes() {
    claudeDir.listFiles()?.filter { it.name != CLAUDE_VERSION }?.forEach { old ->
      old.setWritable(true, true)
      old.listFiles()?.forEach { it.setWritable(true, true) }
      old.deleteRecursively()
    }
  }

  private fun progress(bytes: Long, total: Long?) = mapOf(
    "bytes" to bytes.toDouble(),
    "total" to total?.toDouble(),
    "fraction" to if (total != null && total > 0) bytes.toDouble() / total else null,
  )

  private fun isOnline(): Boolean {
    val cm = app.getSystemService(ConnectivityManager::class.java) ?: return false
    return cm.activeNetwork != null
  }

  private fun httpText(url: String): String {
    val c = URL(url).openConnection() as HttpURLConnection
    c.connectTimeout = 15000; c.readTimeout = 30000
    try {
      if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode} for $url")
      return c.inputStream.bufferedReader().readText()
    } finally {
      c.disconnect()
    }
  }

  /** Downloads to [dest], resuming a .part file. Emits progress. */
  private fun fetchTo(url: String, dest: File): Boolean {
    if (dest.isFile) return true
    val part = File(dest.path + ".part")
    val have = if (part.isFile) part.length() else 0L
    val c = URL(url).openConnection() as HttpURLConnection
    c.connectTimeout = 15000; c.readTimeout = 60000
    if (have > 0) c.setRequestProperty("Range", "bytes=$have-")
    try {
      val code = c.responseCode
      val resumed = code == 206
      if (code != 200 && code != 206) throw IOException("HTTP $code for $url")
      val len = c.contentLengthLong.takeIf { it >= 0 }
      val total = len?.let { if (resumed) it + have else it }
      var got = if (resumed) have else 0L
      c.inputStream.use { input ->
        java.io.FileOutputStream(part, resumed).use { out ->
          val buf = ByteArray(256 * 1024)
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
            got += n
            val now = System.currentTimeMillis()
            if (now - lastProgressAt > 250) {
              lastProgressAt = now
              emit("downloading", progress = progress(got, total))
            }
          }
          // On the disk before it gets its final name: a phone that loses power keeps a .part, not a damaged file.
          out.fd.sync()
        }
      }
      if (total != null && got != total) throw IOException("short download: $got of $total")
      emit("downloading", progress = progress(got, total))
      part.renameTo(dest)
      return true
    } finally {
      c.disconnect()
    }
  }

  // ---- DNS ----
  /** musl reads $HATCH_RESOLV_CONF (Android has no /etc/resolv.conf). Rewritten on every network change. */
  private fun writeResolvConf(lp: LinkProperties? = null) {
    val cm = app.getSystemService(ConnectivityManager::class.java)
    val props = lp ?: cm?.activeNetwork?.let { cm.getLinkProperties(it) }
    val servers = props?.dnsServers?.mapNotNull { it.hostAddress } ?: emptyList()
    if (servers.isEmpty()) {
      // Keep the last good file; with none, the emulator's resolver is a safe guess only there.
      if (!resolvConf.isFile) Log.w(TAG, "no DNS servers known yet")
      return
    }
    val text = servers.joinToString("") { "nameserver $it\n" } +
      (props?.domains?.takeIf { it.isNotBlank() }?.let { "search $it\n" } ?: "")
    if (resolvConf.isFile && resolvConf.readText() == text) return
    engineDir.mkdirs()
    val t = File(engineDir, "resolv.conf.tmp")
    t.writeText(text)
    t.renameTo(resolvConf)
    Log.i(TAG, "resolv.conf: ${servers.joinToString()}")
  }

  private var watching = false
  private fun watchNetwork() {
    if (watching) return
    val cm = app.getSystemService(ConnectivityManager::class.java) ?: return
    try {
      cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
        /** Back online: a download that stopped goes on from where it was, also with Hatch closed. */
        override fun onAvailable(network: Network) {
          if (status["phase"] == "failed" && status["reason"] in listOf("offline", "download")) start(app)
        }

        override fun onLinkPropertiesChanged(network: Network, lp: LinkProperties) {
          try { writeResolvConf(lp) } catch (e: Exception) { Log.w(TAG, "resolv.conf", e) }
        }
      })
      watching = true
    } catch (e: Exception) {
      Log.w(TAG, "network callback", e)
    }
  }

  // ---- hatchd ----
  @Volatile private var hatchd: Process? = null
  @Volatile private var stopping = false
  private val restarts = ArrayDeque<Long>()
  private var portRetry = false
  private var wakeLock: PowerManager.WakeLock? = null

  /** Copies hatchd (one-file Bun build) and its helpers from the APK when they changed. */
  private fun copyHatchd() {
    hatchdDir.mkdirs()
    val am = app.assets
    for (name in am.list("engine-v2/hatchd") ?: emptyArray()) {
      val bytes = am.open("engine-v2/hatchd/$name").use { it.readBytes() }
      val f = File(hatchdDir, name)
      if (f.isFile && f.length() == bytes.size.toLong() && f.readBytes().contentEquals(bytes)) continue
      val t = File(hatchdDir, "$name.tmp")
      t.writeBytes(bytes)
      t.renameTo(f)
    }
  }

  private val pidFile get() = File(engineDir, "hatchd.pid")

  /** A hatchd left from an earlier Hatch process (same uid) would hold the port. */
  private fun killStale() {
    val pid = try { pidFile.readText().trim().toInt() } catch (_: Exception) { return }
    try {
      val cmdline = File("/proc/$pid/cmdline").readText()
      if (cmdline.contains("hatchd.js")) {
        android.os.Process.killProcess(pid)
        Log.i(TAG, "stopped a stale hatchd ($pid)")
        Thread.sleep(300)
      }
    } catch (_: Exception) {
    }
    pidFile.delete()
  }

  private fun logFile(): File {
    val shared = HatchPaths.logs
    return if ((shared.isDirectory || shared.mkdirs()) && shared.canWrite()) File(shared, "hatchd.log") else File(engineDir, "hatchd.log")
  }

  /**
   * Starts hatchd and returns at once; its output thread reports ready, and a
   * watch thread says "still starting" or stops a stuck one (HatchdStart).
   * Worker thread only.
   */
  private fun startHatchd() {
    if (!HatchdStart.mayStart(running = hatchd?.isAlive == true)) {
      Log.i(TAG, "startHatchd: one is already running")
      return
    }
    emit("starting")
    val t0 = System.currentTimeMillis()
    copyHatchd()
    killStale()
    stopping = false
    val log = logFile()
    if (log.isFile && log.length() > 2_000_000) log.renameTo(File(log.path + ".1"))
    val p = try {
      process(listOf("$nld/libbun.so", File(hatchdDir, "hatchd.js").path))
        .directory(home).redirectErrorStream(true).start()
    } catch (e: Exception) {
      return unsupported("bun could not start hatchd: $e")
    }
    p.outputStream.close()
    hatchd = p
    try { pidFile.writeText(pidOf(p).toString()) } catch (_: Exception) {}
    val gotReady = java.util.concurrent.atomic.AtomicBoolean(false)
    val lastLineAt = java.util.concurrent.atomic.AtomicLong(t0)
    var portBusy = false
    Thread({
      try {
        java.io.FileWriter(log, true).use { w ->
          w.write("=== hatchd (v2 engine) ${java.util.Date()} ===\n")
          p.inputStream.bufferedReader().forEachLine { line ->
            lastLineAt.set(System.currentTimeMillis())
            when {
              line == "@@hatch:alive" -> {}
              line == "@@hatch:ready" -> {
                gotReady.set(true)
                worker.execute { onReady(p, t0) }
              }
              line == "@@hatch:wake:1" -> busy(true)
              line == "@@hatch:wake:0" -> busy(false)
              // hatchd changed the rules registry (SPEC 6.9): the app process re-arms.
              line == "@@hatch:automations" -> try { Rules.changed(app) } catch (e: Exception) { Log.w(TAG, "rules", e) }
              // An app is ready or needs the owner while they are away (hatchd appStatus.mjs).
              line.startsWith("@@hatch:notice ") -> try { AppNotices.handle(app, line.substring(15)) } catch (e: Exception) { Log.w(TAG, "notice", e) }
              else -> {
                if (line.contains("is in use: another hatchd")) portBusy = true
                w.write(line); w.write("\n"); w.flush()
              }
            }
          }
        }
      } catch (_: Exception) {
      }
    }, "hatchd-out").start()
    Thread({
      val code = try { p.waitFor() } catch (_: InterruptedException) { -1 }
      onExit(p, code, portBusy)
    }, "hatchd-wait").start()
    Thread({
      var slowShown = false
      while (true) {
        try { Thread.sleep(2000) } catch (_: InterruptedException) { break }
        if (gotReady.get() || hatchd !== p || !p.isAlive) break
        val now = System.currentTimeMillis()
        when (HatchdStart.verdict(now, t0, lastLineAt.get())) {
          HatchdStart.Verdict.WAIT -> {}
          HatchdStart.Verdict.SLOW -> if (!slowShown) {
            slowShown = true
            worker.execute { if (hatchd === p && !gotReady.get()) emit("starting", "slow", "hatchd is still starting") }
          }
          HatchdStart.Verdict.STUCK -> {
            // onExit restarts it (at most 5 times in 5 minutes).
            Log.w(TAG, "hatchd printed nothing for ${(now - lastLineAt.get()) / 1000} s while starting: stopping it")
            p.destroyForcibly()
            break
          }
        }
      }
    }, "hatchd-start").start()
  }

  /** Worker thread. */
  private fun onReady(p: Process, t0: Long) {
    if (hatchd !== p || !p.isAlive) return
    timing("hatchdStart", System.currentTimeMillis() - t0)
    writeState {
      it.put("engine", "v2").put("lastReady", System.currentTimeMillis())
      if (trial) {
        it.put("fellBack", false).put("movedBack", true)
        it.remove("v2Error")
      }
    }
    trial = false
    emit("ready")
  }

  private fun pidOf(p: Process): Int = try {
    val f = p.javaClass.getDeclaredField("pid"); f.isAccessible = true; f.getInt(p)
  } catch (_: Exception) {
    -1
  }

  private fun onExit(p: Process, code: Int, portBusy: Boolean) {
    if (hatchd !== p) return
    hatchd = null
    busy(false)
    pidFile.delete()
    if (stopping) return
    Log.w(TAG, "hatchd exited with $code${if (portBusy) " (port busy)" else ""}")
    if (portBusy) {
      // A Termux hatchd from v1 still holds port 7457. Ask Termux to stop it once.
      if (!portRetry && stopTermuxHatchd()) {
        portRetry = true
        worker.execute { Thread.sleep(3000); startHatchd() }
      } else if (trial) {
        worker.execute { unsupported("port $PORT is in use by another hatchd") }
      } else {
        emit("failed", "start", "port $PORT is in use by another hatchd")
      }
      return
    }
    val now = System.currentTimeMillis()
    while (restarts.isNotEmpty() && now - restarts.first() > 5 * 60_000) restarts.removeFirst()
    if (restarts.size >= 5) {
      // A phone that came back from Termux still has it to go back to.
      if (trial || (mode() == "auto" && readState().optBoolean("movedBack"))) {
        worker.execute { unsupported("hatchd stopped 5 times in 5 minutes (last exit $code)") }
        return
      }
      emit("failed", "start", "hatchd stopped 5 times in 5 minutes (last exit $code)")
      return
    }
    restarts.addLast(now)
    val delay = 1000L shl (restarts.size - 1)
    emit("starting")
    worker.execute { Thread.sleep(delay); if (hatchd == null && !stopping) startHatchd() }
  }

  private fun stopTermuxHatchd(): Boolean = try {
    if (app.checkSelfPermission(Engine.RUN_COMMAND_PERMISSION) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
      false
    } else {
      Engine.runCommand(app, "/data/data/com.termux/files/usr/bin/bash", listOf("-c", "pkill -f 'hatchd/src/index.mjs'"), true, null)
      true
    }
  } catch (e: Exception) {
    Log.w(TAG, "could not ask Termux to stop its hatchd", e)
    false
  }

  private fun stopHatchd() {
    val p = hatchd ?: return
    stopping = true
    p.destroy()
    if (!p.waitFor(3, TimeUnit.SECONDS)) p.destroyForcibly()
    hatchd = null
    busy(false)
    emit("idle")
  }

  // ---- while a turn or a sign-in runs: wake lock + foreground service ----
  @Synchronized
  private fun busy(on: Boolean) {
    if (on) {
      if (wakeLock == null) {
        wakeLock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
          .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hatch:engine").apply { setReferenceCounted(false) }
      }
      // Bounded: a turn that hangs must not keep the phone awake forever.
      wakeLock?.acquire(30 * 60_000L)
      EngineService.busy(app, true)
    } else {
      wakeLock?.let { if (it.isHeld) it.release() }
      EngineService.busy(app, false)
    }
  }
}
