package dev.hatch.engine

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.hatch.runtime.Backup
import dev.hatch.runtime.Engine
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Hatch updates itself (SPEC 10, "Self-update"). Part of the fixed core: no
 * mini-app, home included, and no Claude turn can change it.
 *
 * - Check: version.json from the rolling "latest" GitHub release (CI writes it
 *   next to hatch.apk), every 4 hours on any network (WorkManager), and when
 *   Hatch comes to the foreground, at most once an hour.
 * - Download: only on an unmetered network unless the owner taps Update now,
 *   into app-private storage, resumable. Then three checks, any of which
 *   refuses the file: its sha256 matches version.json, its package is dev.hatch
 *   with that versionCode, and it is signed with the same certificate as the
 *   Hatch that is installed.
 * - Install: a PackageInstaller session that asks for no user action. Android
 *   allows that for an app updating itself that holds
 *   UPDATE_PACKAGES_WITHOUT_USER_ACTION, once "Install unknown apps" is on for
 *   Hatch. Otherwise Android answers STATUS_PENDING_USER_ACTION and a
 *   notification "Hatch update ready" opens its confirm screen.
 * - When: never while a change runs (hatchd's status.busy; no answer counts as
 *   busy, except while a restore is halfway: Backup.stuck), and only with the screen off, or at once for Update now.
 *
 * Testing on a phone: `adb logcat -s HatchUpdate`.
 */
object SelfUpdate {
  private const val TAG = "HatchUpdate"
  const val VERSION_URL = "https://github.com/JorikSchellekens/hatch/releases/download/latest/version.json"
  private const val APK_BASE = "https://github.com/JorikSchellekens/hatch/releases/download/latest/"
  private const val PORT = 7457
  private const val PREFS = "hatch-update"
  private const val CHECK_WORK = "hatch-update-check"
  private const val RUN_WORK = "hatch-update-run"
  private const val RETRY_WORK = "hatch-update-retry"
  private const val CHECK_EVERY_HOURS = 4L
  private const val RETRY_MINUTES = 10L
  /** Retries while a change runs with the screen off: 12 x 10 min, then the next screen-off or check. */
  private const val MAX_RETRIES = 12
  private const val CHANNEL = "updates"
  private const val NOTIFY_ID = 7460
  const val ACTION_STATUS = "dev.hatch.engine.UPDATE_STATUS"

  @Volatile private var app: Context? = null
  @Volatile private var state = "idle"
  @Volatile private var error: String? = null
  @Volatile private var progress: Double? = null
  @Volatile private var needsTap = false
  /** Set while a Hatch screen is in front: the confirm screen may then open directly. */
  @Volatile var foreground = false
  private val runLock = Any()
  private val listeners = mutableListOf<(Map<String, Any?>) -> Unit>()

  private fun prefs(c: Context): SharedPreferences = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun dir(c: Context) = File(c.filesDir, "update").apply { mkdirs() }

  // ---- start ------------------------------------------------------------

  /** App process start (HatchEnginePackage). Records a new version, schedules the check, listens for screen off. */
  @Synchronized
  fun init(context: Context) {
    val c = context.applicationContext
    if (app != null) return
    app = c
    val installed = installedVersion(c)
    val p = prefs(c)
    val lastSeen = p.getLong("lastSeen", 0)
    val e = p.edit()
    if (lastSeen in 1 until installed) {
      // First start of a new version: the bar shows "Hatch updated" once (takeUpdatedNote).
      val last = JSONObject().put("from", lastSeen).put("to", installed).put("at", System.currentTimeMillis())
      e.putString("lastUpdate", last.toString()).putLong("note", installed)
      Log.i(TAG, "updated from $lastSeen to $installed")
    }
    e.putLong("lastSeen", installed).remove("installing")
    // The available version is no news once it is installed.
    val avail = availableInfo(c)
    if (avail != null && avail.versionCode <= installed) e.remove("available").remove("ready")
    e.apply()
    cleanFiles(c, keep = avail?.takeIf { it.versionCode > installed })
    state = if (readyFile(c) != null) "ready" else "idle"
    schedule(c)
    val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
    val screenOff = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) = onScreenOff(ctx)
    }
    try {
      if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(screenOff, filter, Context.RECEIVER_NOT_EXPORTED)
      else c.registerReceiver(screenOff, filter)
    } catch (ex: Exception) {
      Log.w(TAG, "could not listen for screen off", ex)
    }
  }

  private fun schedule(c: Context) {
    try {
      val req = PeriodicWorkRequestBuilder<UpdateWorker>(CHECK_EVERY_HOURS, TimeUnit.HOURS)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setInputData(workDataOf("mode" to "check"))
        .build()
      WorkManager.getInstance(c).enqueueUniquePeriodicWork(CHECK_WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    } catch (e: Exception) {
      Log.w(TAG, "could not schedule the update check", e)
    }
  }

  /** mode "check": fetch version.json, download, then install if allowed. "install": only the last step. */
  fun enqueue(c: Context, mode: String, manual: Boolean, delayMinutes: Long = 0) {
    try {
      val b = OneTimeWorkRequestBuilder<UpdateWorker>().setInputData(workDataOf("mode" to mode, "manual" to manual))
      if (delayMinutes > 0) b.setInitialDelay(delayMinutes, TimeUnit.MINUTES)
      if (mode == "check") b.setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      val wm = WorkManager.getInstance(c)
      when {
        delayMinutes > 0 -> wm.enqueueUniqueWork(RETRY_WORK, ExistingWorkPolicy.KEEP, b.build())
        // The owner asked: run after whatever runs now (never cancel a download halfway).
        manual -> wm.enqueueUniqueWork(RUN_WORK, ExistingWorkPolicy.APPEND_OR_REPLACE, b.build())
        else -> wm.enqueueUniqueWork(RUN_WORK, ExistingWorkPolicy.KEEP, b.build())
      }
    } catch (e: Exception) {
      Log.w(TAG, "could not queue the update ($mode)", e)
    }
  }

  /** Hatch came to the foreground (HatchUpdateModule): check at most once an hour. */
  fun onForeground(c: Context) {
    foreground = true
    if (state == "needs-permission" && c.packageManager.canRequestPackageInstalls()) {
      // The owner just allowed "Install unknown apps": the ready update waits for the screen to go off.
      setState(if (readyFile(c) != null) "waiting-for-idle" else "idle")
    }
    if (UpdatePolicy.foregroundCheckDue(prefs(c).getLong("lastCheckAt", 0), System.currentTimeMillis())) enqueue(c, "check", false)
  }

  private fun onScreenOff(c: Context) {
    foreground = false
    // Waiting for a tap on Android's confirm screen: the notification is up; do not stage it again.
    if (needsTap) return
    if (state == "ready" || state == "waiting-for-idle") {
      prefs(c).edit().putInt("retries", 0).apply()
      enqueue(c, "install", false)
    }
  }

  // ---- state ------------------------------------------------------------

  fun addListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.add(l) }
  fun removeListener(l: (Map<String, Any?>) -> Unit) = synchronized(listeners) { listeners.remove(l) }

  private fun setState(s: String, err: String? = null) {
    state = s
    error = err
    if (s != "downloading") progress = null
    if (s != "ready") needsTap = false
    if (err != null) Log.w(TAG, "$s: $err") else Log.i(TAG, s)
    emit()
  }

  private fun emit() {
    val c = app ?: return
    val s = status(c)
    val copy = synchronized(listeners) { listeners.toList() }
    for (l in copy) try { l(s) } catch (e: Exception) { Log.w(TAG, "listener", e) }
  }

  /** For JS (HatchUpdate.status()). */
  fun status(c: Context): Map<String, Any?> {
    val installed = installedVersion(c)
    val avail = availableInfo(c)?.takeIf { it.versionCode > installed }
    val last = prefs(c).getString("lastUpdate", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    return mapOf(
      "installed" to installed.toDouble(),
      "available" to avail?.versionCode?.toDouble(),
      "availableName" to avail?.versionName,
      "availableCommit" to avail?.commit,
      "state" to state,
      "error" to error,
      "progress" to progress,
      "needsTap" to needsTap,
      "canInstall" to c.packageManager.canRequestPackageInstalls(),
      "lastCheckAt" to prefs(c).getLong("lastCheckAt", 0).toDouble(),
      "lastUpdate" to last?.let { mapOf("from" to it.optLong("from").toDouble(), "to" to it.optLong("to").toDouble(), "at" to it.optLong("at").toDouble()) },
    )
  }

  /** The versionCode Hatch was just updated to, once (the bar's "Hatch updated" note); else null. */
  fun takeUpdatedNote(c: Context): Long? {
    val p = prefs(c)
    val v = p.getLong("note", 0)
    if (v <= 0) return null
    p.edit().remove("note").apply()
    return v
  }

  fun installedVersion(c: Context): Long = try {
    val pi = c.packageManager.getPackageInfo(c.packageName, 0)
    if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
  } catch (_: Exception) {
    0
  }

  private fun availableInfo(c: Context): UpdatePolicy.Info? = prefs(c).getString("available", null)?.let { UpdatePolicy.parse(it) }

  /** The downloaded and verified APK for the available version, if there is one. */
  private fun readyFile(c: Context): File? {
    val info = availableInfo(c) ?: return null
    if (prefs(c).getString("ready", null) != info.sha256) return null
    return finalFile(c, info).takeIf { it.isFile && it.length() == info.size }
  }

  private fun finalFile(c: Context, info: UpdatePolicy.Info) = File(dir(c), "hatch-${info.versionCode}.apk")
  private fun partFile(c: Context, info: UpdatePolicy.Info) = File(dir(c), "hatch-${info.versionCode}-${info.sha256.take(12)}.part")

  /** Deletes every update file except keep's (its APK and its part file). */
  private fun cleanFiles(c: Context, keep: UpdatePolicy.Info?) {
    val names = keep?.let { setOf(finalFile(c, it).name, partFile(c, it).name) } ?: emptySet()
    dir(c).listFiles()?.forEach { if (it.name !in names) it.delete() }
  }

  // ---- the run ----------------------------------------------------------

  /** One run (UpdateWorker). Blocking; one at a time. stopped(): WorkManager wants the worker to stop. */
  fun run(worker: UpdateWorker, mode: String, manual: Boolean) = synchronized(runLock) {
    val c = worker.applicationContext
    if (app == null) init(c)
    if (mode == "check" && !check(c, manual, worker)) return@synchronized
    install(c, manual)
  }

  /** True when a verified APK newer than this Hatch is ready. */
  private fun check(c: Context, manual: Boolean, worker: UpdateWorker): Boolean {
    val installed = installedVersion(c)
    setState("checking")
    val text = try {
      httpText(VERSION_URL)
    } catch (e: Exception) {
      setState("error", "could not check: ${e.message ?: e}")
      return false
    }
    val info = UpdatePolicy.parse(text)
    if (info == null) {
      setState("error", "version.json is malformed")
      return false
    }
    prefs(c).edit().putLong("lastCheckAt", System.currentTimeMillis()).putString("available", info.toJson().toString()).apply()
    if (!UpdatePolicy.isNewer(info.versionCode, installed)) {
      Log.i(TAG, "up to date: installed $installed, latest ${info.versionCode}")
      cleanFiles(c, null)
      setState("idle")
      return false
    }
    cleanFiles(c, info)
    if (readyFile(c) != null) return true
    if (!UpdatePolicy.mayDownload(metered(c), manual)) {
      Log.i(TAG, "version ${info.versionCode} is out; waiting for Wi-Fi to download it")
      setState("idle")
      return false
    }
    if (manual) worker.foreground(c)
    setState("downloading")
    val apk = download(c, info, worker) ?: return false
    val why = verify(c, apk, info)
    if (why != null) {
      apk.delete()
      setState("error", "refused version ${info.versionCode}: $why")
      return false
    }
    val done = finalFile(c, info)
    if (!apk.renameTo(done)) {
      setState("error", "could not keep the download")
      return false
    }
    prefs(c).edit().putString("ready", info.sha256).apply()
    setState("ready")
    return true
  }

  private fun metered(c: Context): Boolean = try {
    c.getSystemService(ConnectivityManager::class.java)?.isActiveNetworkMetered ?: true
  } catch (_: Exception) {
    true
  }

  private fun open(url: String, range: Long = 0): HttpURLConnection {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 15_000
    conn.readTimeout = 30_000
    conn.instanceFollowRedirects = true
    conn.setRequestProperty("Cache-Control", "no-cache")
    conn.setRequestProperty("User-Agent", "Hatch-updater")
    if (range > 0) conn.setRequestProperty("Range", "bytes=$range-")
    return conn
  }

  private fun httpText(url: String): String {
    val conn = open(url)
    try {
      val code = conn.responseCode
      if (code != 200) throw IllegalStateException("HTTP $code")
      return conn.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
    } finally {
      conn.disconnect()
    }
  }

  /** Downloads to the part file, resuming a part left by an earlier run. Null on failure (state set). */
  private fun download(c: Context, info: UpdatePolicy.Info, worker: UpdateWorker): File? {
    val part = partFile(c, info)
    // The download and the PackageInstaller's own copy both need room.
    val free = dir(c).usableSpace
    val need = info.size * 2 + 64L * 1024 * 1024 - part.length()
    if (free < need) {
      setState("error", "not enough space: need ${need / 1048576} MB, have ${free / 1048576} MB")
      return null
    }
    if (part.length() > info.size) part.delete()
    val have = part.length()
    val conn = try {
      open(APK_BASE + info.apk, have)
    } catch (e: Exception) {
      setState("error", "download: ${e.message ?: e}")
      return null
    }
    try {
      val code = conn.responseCode
      val append = code == 206 && have > 0
      if (code != 200 && code != 206) {
        setState("error", "download: HTTP $code")
        return null
      }
      var done = if (append) have else 0L
      conn.inputStream.use { input ->
        FileOutputStream(part, append).use { out ->
          val buf = ByteArray(1 shl 16)
          var lastEmit = 0L
          while (true) {
            if (worker.isStopped) {
              Log.i(TAG, "download paused at ${done / 1048576} MB; resumes next run")
              setState("idle")
              return null
            }
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
            done += n
            if (done - lastEmit >= 4L * 1024 * 1024) {
              lastEmit = done
              progress = done.toDouble() / info.size
              emit()
            }
          }
        }
      }
    } catch (e: Exception) {
      setState("error", "download stopped at ${part.length() / 1048576} MB: ${e.message ?: e}")
      return null
    } finally {
      conn.disconnect()
    }
    if (part.length() != info.size) {
      if (part.length() > info.size) part.delete()
      setState("error", "download is ${part.length()} bytes, expected ${info.size}")
      return null
    }
    return part
  }

  /** Null when the file may be installed; otherwise why not. */
  private fun verify(c: Context, apk: File, info: UpdatePolicy.Info): String? {
    val sha = sha256(apk)
    if (sha != info.sha256) return "sha256 $sha does not match version.json"
    val pm = c.packageManager
    val flags = PackageManager.GET_SIGNING_CERTIFICATES
    val arch: PackageInfo = (if (Build.VERSION.SDK_INT >= 33) pm.getPackageArchiveInfo(apk.path, PackageManager.PackageInfoFlags.of(flags.toLong()))
    else @Suppress("DEPRECATION") pm.getPackageArchiveInfo(apk.path, flags)) ?: return "not a readable APK"
    if (arch.packageName != c.packageName) return "package ${arch.packageName}, expected ${c.packageName}"
    val code = if (Build.VERSION.SDK_INT >= 28) arch.longVersionCode else @Suppress("DEPRECATION") arch.versionCode.toLong()
    if (code != info.versionCode) return "versionCode $code, version.json says ${info.versionCode}"
    if (code <= installedVersion(c)) return "versionCode $code is not newer than ${installedVersion(c)}"
    val mine = pm.getPackageInfo(c.packageName, flags)
    val theirs = certs(arch)
    val ours = certs(mine)
    if (theirs.isEmpty()) return "the APK's signing certificate could not be read"
    if (theirs != ours) return "signed by ${theirs.joinToString()}, this Hatch by ${ours.joinToString()}"
    Log.i(TAG, "version $code verified: sha256 ok, signer ${ours.joinToString()}")
    return null
  }

  private fun certs(pi: PackageInfo): Set<String> {
    val signers = pi.signingInfo?.apkContentsSigners ?: return emptySet()
    return signers.map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }.toSet()
  }

  private fun sha256(f: File): String {
    val md = MessageDigest.getInstance("SHA-256")
    f.inputStream().use { input ->
      val buf = ByteArray(1 shl 16)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        md.update(buf, 0, n)
      }
    }
    return hex(md.digest())
  }

  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

  private fun screenOn(c: Context): Boolean = c.getSystemService(PowerManager::class.java)?.isInteractive ?: true

  /** Asks hatchd whether any change runs ({type:"status"}.busy). Null when hatchd does not answer. */
  internal fun engineBusy(c: Context): Boolean? {
    val open = try {
      Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 1000); true }
    } catch (_: Exception) {
      false
    }
    // While a restore waits for the person no engine is started, so no change can run: a new Hatch may be
    // the way out. Not while it is being carried out.
    if (!open) return if (Backup.stuck) Backup.going(c) else null
    val latch = CountDownLatch(1)
    var result: Boolean? = null
    val client = OkHttpClient.Builder().connectTimeout(3, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS).build()
    val ws = client.newWebSocket(Request.Builder().url("ws://127.0.0.1:$PORT").build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        webSocket.send(JSONObject().put("type", "hello").put("token", Engine.token(c)).toString())
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        val m = try { JSONObject(text) } catch (_: Exception) { return }
        when (m.optString("type")) {
          "hello" -> webSocket.send(JSONObject().put("type", "status").toString())
          "status" -> {
            // An older hatchd without busy: a turn working is the best it can say.
            result = if (m.has("busy")) m.optBoolean("busy", true) else m.optInt("working", 1) > 0
            latch.countDown()
          }
        }
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        latch.countDown()
      }
    })
    latch.await(6, TimeUnit.SECONDS)
    ws.close(1000, null)
    client.dispatcher.executorService.shutdown()
    return result
  }

  private fun waitForIdle(c: Context, busy: Boolean?, manual: Boolean) {
    setState("waiting-for-idle")
    if (busy == false) return // only the screen: the screen-off receiver starts the install
    // A change runs (or hatchd did not answer): ask again in a while if the screen stays off.
    val p = prefs(c)
    val n = p.getInt("retries", 0)
    if (!screenOn(c) || manual) {
      if (n < MAX_RETRIES) {
        p.edit().putInt("retries", n + 1).apply()
        enqueue(c, "install", manual, RETRY_MINUTES)
      } else {
        Log.i(TAG, "still busy after $n tries; waiting for the next screen off or check")
      }
    }
  }

  /** Installs the ready APK if nothing stops it now. */
  private fun install(c: Context, manual: Boolean) {
    val apk = readyFile(c) ?: return
    val info = availableInfo(c) ?: return
    if (!UpdatePolicy.isNewer(info.versionCode, installedVersion(c))) return
    if (!c.packageManager.canRequestPackageInstalls()) {
      setState("needs-permission")
      notifyAllow(c)
      return
    }
    val busy = engineBusy(c)
    when (UpdatePolicy.decide(busy, screenOn(c), manual)) {
      UpdatePolicy.Decision.WAIT_BUSY, UpdatePolicy.Decision.WAIT_SCREEN -> return waitForIdle(c, busy, manual)
      UpdatePolicy.Decision.INSTALL -> {}
    }
    val pi = c.packageManager.packageInstaller
    val sessionId = try {
      pi.createSession(params(c, apk, withInstaller = true))
    } catch (e: SecurityException) {
      // Setting the installer to Hatch itself was refused: the session's creator is the installer anyway.
      Log.w(TAG, "installer name refused; using the default", e)
      try { pi.createSession(params(c, apk, withInstaller = false)) } catch (e2: Exception) { return setState("error", "install: ${e2.message ?: e2}") }
    } catch (e: Exception) {
      return setState("error", "install: ${e.message ?: e}")
    }
    var session: PackageInstaller.Session? = null
    try {
      val s = pi.openSession(sessionId)
      session = s
      s.openWrite("hatch.apk", 0, apk.length()).use { out ->
        apk.inputStream().use { it.copyTo(out, 1 shl 16) }
        s.fsync(out)
      }
      // Copying takes a while: ask once more right before the point of no return.
      val again = engineBusy(c)
      if (UpdatePolicy.decide(again, screenOn(c), manual) != UpdatePolicy.Decision.INSTALL) {
        session = null
        s.abandon()
        return waitForIdle(c, again, manual)
      }
      prefs(c).edit().putLong("installing", info.versionCode).putInt("retries", 0).apply()
      setState("installing")
      val intent = Intent(c, UpdateInstallReceiver::class.java).setAction(ACTION_STATUS).setPackage(c.packageName)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
      val sender = PendingIntent.getBroadcast(c, sessionId, intent, flags).intentSender
      Log.i(TAG, "installing version ${info.versionCode} (manual=$manual)")
      // Android stops this process to replace it; hatchd recovers on the next start.
      s.commit(sender)
      session = null
      s.close()
    } catch (e: Exception) {
      try { session?.abandon() } catch (_: Exception) {}
      setState("error", "install: ${e.message ?: e}")
    }
  }

  private fun params(c: Context, apk: File, withInstaller: Boolean) = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
    setAppPackageName(c.packageName)
    setSize(apk.length())
    setInstallReason(PackageManager.INSTALL_REASON_USER)
    if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    if (withInstaller && Build.VERSION.SDK_INT >= 30) setInstallerPackageName(c.packageName)
    // Not LOCAL_FILE or DOWNLOADED_FILE: Android 13+ puts "restricted settings" on those,
    // and Hatch needs its notification listener and accessibility service.
    if (Build.VERSION.SDK_INT >= 33) setPackageSource(PackageInstaller.PACKAGE_SOURCE_OTHER)
  }

  // ---- the install's answer (UpdateInstallReceiver) ----------------------

  internal fun onInstallStatus(c: Context, status: Int, message: String?, confirm: Intent?) {
    if (app == null) init(c)
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        // The first update after an adb install, or a phone that wants a tap: one notification.
        setState("ready")
        needsTap = true
        emit()
        if (confirm == null) return
        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (foreground) {
          try {
            c.startActivity(confirm)
            return
          } catch (e: Exception) {
            Log.w(TAG, "could not open the confirm screen", e)
          }
        }
        notifyReady(c, confirm)
      }
      PackageInstaller.STATUS_SUCCESS -> Log.i(TAG, "installed") // usually never seen: Android stops Hatch first
      else -> {
        prefs(c).edit().remove("installing").apply()
        // A version Android will not take again as it is (conflict, incompatible): download afresh next time.
        if (status == PackageInstaller.STATUS_FAILURE_INVALID || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE || status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
          prefs(c).edit().remove("ready").apply()
        }
        setState(if (status == PackageInstaller.STATUS_FAILURE_ABORTED) "ready" else "error", "install status $status: ${message ?: ""}")
      }
    }
  }

  // ---- notifications ----------------------------------------------------

  private fun channel(nm: NotificationManager) {
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Hatch updates", NotificationManager.IMPORTANCE_LOW)) // update.channel
    }
  }

  private fun post(c: Context, title: String, body: String, intent: Intent) {
    val nm = c.getSystemService(NotificationManager::class.java) ?: return
    if (!nm.areNotificationsEnabled()) return
    channel(nm)
    val pi = PendingIntent.getActivity(c, NOTIFY_ID, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val n = Notification.Builder(c, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(title)
      .setContentText(body)
      .setAutoCancel(true)
      .setContentIntent(pi)
      .build()
    try {
      nm.notify(NOTIFY_ID, n)
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  private fun notifyReady(c: Context, confirm: Intent) =
    post(c, "Hatch update ready", "Tap to install it.", confirm) // update.ready.title, update.ready.body

  private fun allowIntent(c: Context) =
    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${c.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  private fun notifyAllow(c: Context) =
    post(c, "Let Hatch update itself", "Tap, then turn on Allow from this source.", allowIntent(c)) // update.allow.title, update.allow.body

  /** Settings > Install unknown apps > Hatch. Hatch never turns it on itself. */
  fun openAllowSettings(c: Context) = c.startActivity(allowIntent(c))

  internal fun downloadForeground(c: Context): ForegroundInfo {
    val nm = c.getSystemService(NotificationManager::class.java)
    channel(nm)
    val n = Notification.Builder(c, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle("Getting a Hatch update") // update.downloading
      .setOngoing(true)
      .build()
    return ForegroundInfo(NOTIFY_ID + 1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
  }
}

/** Every update step runs here, one at a time (SelfUpdate.run). */
class UpdateWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val mode = inputData.getString("mode") ?: "check"
    try {
      SelfUpdate.run(this, mode, inputData.getBoolean("manual", false))
    } catch (e: Exception) {
      Log.w("HatchUpdate", "update run failed", e)
    }
    return Result.success()
  }

  /** Update now: the download may take longer than a plain worker's 10 minutes. */
  internal fun foreground(c: Context) {
    try {
      setForegroundAsync(SelfUpdate.downloadForeground(c)).get(5, TimeUnit.SECONDS)
    } catch (e: Exception) {
      Log.w("HatchUpdate", "foreground refused; downloading anyway", e)
    }
  }
}

/** PackageInstaller's answer to a commit (explicit intent from SelfUpdate only). */
class UpdateInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != SelfUpdate.ACTION_STATUS) return
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
    val confirm = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
    else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_INTENT)
    SelfUpdate.onInstallStatus(context, status, message, confirm)
  }
}
