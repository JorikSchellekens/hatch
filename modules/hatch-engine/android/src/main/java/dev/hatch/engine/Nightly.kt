package dev.hatch.engine

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.hatch.runtime.Backup
import dev.hatch.runtime.Engine
import dev.hatch.runtime.HatchPaths
import dev.hatch.runtime.SelfTest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.time.LocalDate
import java.time.LocalTime
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Overnight improvements (SPEC 4.4). An hourly WorkManager job that only acts
 * when the phone is charging, on an unmetered network and idle, between 02:00
 * and 06:00, once per night. It starts the engine, asks hatchd for one pass
 * ({type:"nightly"}), runs the off-screen test runs hatchd asks for (it offers
 * caps.selfTest, like the host JS) and posts one quiet notification with a
 * line per changed app. The switch lives in /sdcard/Hatch/improve.json
 * ("nightly", default on), shared with hatchd.
 *
 * Testing: `adb shell am broadcast -a dev.hatch.IMPROVE_NOW -n dev.hatch/dev.hatch.engine.NightlyReceiver`
 * runs a pass at once, without the constraints, the window or the switch.
 */
object Nightly {
  private const val TAG = "HatchNightly"
  private const val WORK = "hatch-nightly"
  private const val NOW_WORK = "hatch-nightly-now"
  private const val PORT = 7457
  private const val CHANNEL = "overnight"
  private const val NOTIFY_ID = 7458
  const val EXTRA_MORNING = "dev.hatch.morning"
  private const val FROM_HOUR = 2
  private const val TO_HOUR = 6

  /** Idempotent; called whenever the engine module loads. */
  fun schedule(context: Context) {
    try {
      val constraints = Constraints.Builder()
        .setRequiresCharging(true)
        .setRequiredNetworkType(NetworkType.UNMETERED)
        .setRequiresDeviceIdle(true)
        .build()
      val req = PeriodicWorkRequestBuilder<NightlyWorker>(1, TimeUnit.HOURS).setConstraints(constraints).build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    } catch (e: Exception) {
      Log.w(TAG, "could not schedule the overnight job", e)
    }
  }

  fun runNow(context: Context) {
    val req = OneTimeWorkRequestBuilder<NightlyWorker>().setInputData(workDataOf("force" to true)).build()
    WorkManager.getInstance(context).enqueueUniqueWork(NOW_WORK, ExistingWorkPolicy.REPLACE, req)
  }

  private fun settingsOn(): Boolean = try {
    val f = File(HatchPaths.root, "improve.json")
    !f.isFile || JSONObject(f.readText()).optBoolean("nightly", true)
  } catch (_: Exception) {
    true
  }

  private fun stateFile(context: Context) = File(context.filesDir, "nightly.json")

  private fun ranTonight(context: Context): Boolean = try {
    JSONObject(stateFile(context).readText()).optString("night") == LocalDate.now().toString()
  } catch (_: Exception) {
    false
  }

  private fun markTonight(context: Context, result: JSONObject) {
    try {
      stateFile(context).writeText(JSONObject().put("night", LocalDate.now().toString()).put("result", result).toString())
    } catch (_: Exception) {
    }
  }

  /** Whether the scheduled job should run now. */
  fun due(context: Context): Boolean {
    val h = LocalTime.now().hour
    return h in FROM_HOUR until TO_HOUR && !ranTonight(context) && settingsOn()
  }

  private fun portOpen(): Boolean = try {
    Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 500); true }
  } catch (_: Exception) {
    false
  }

  /** One pass: start the engine, ask hatchd, answer its test-run requests, notify. */
  suspend fun pass(context: Context, force: Boolean): JSONObject? {
    // hatchd belongs to the ":engine" process (EngineService). This worker runs in
    // the app process, so it asks the engine process to start it, never EngineV2 here.
    try {
      withContext(Dispatchers.IO) { EngineClient.call(context, "start") }
    } catch (e: Exception) {
      Log.w(TAG, "could not reach the engine process", e)
      return JSONObject().put("skipped", "engine not reachable: ${e.message}")
    }
    val up = withTimeoutOrNull(5 * 60 * 1000L) {
      while (!portOpen()) delay(2000)
      true
    }
    if (up != true) {
      Log.w(TAG, "engine did not start")
      return null
    }
    val done = CompletableDeferred<JSONObject>()
    val requestId = "night-${UUID.randomUUID()}"
    val client = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(30, TimeUnit.SECONDS).build()
    val ws = client.newWebSocket(Request.Builder().url("ws://127.0.0.1:$PORT").build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        webSocket.send(JSONObject().put("type", "hello").put("token", Engine.token(context)).put("caps", JSONObject().put("selfTest", true)).toString())
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        val m = try { JSONObject(text) } catch (_: Exception) { return }
        when (m.optString("type")) {
          "hello" -> webSocket.send(JSONObject().put("type", "nightly").put("requestId", requestId).put("force", force).toString())
          "selfTest" -> runTest(context, webSocket, m)
          "nightlyDone" -> if (m.optString("requestId") == requestId) done.complete(m)
        }
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        Log.w(TAG, "connection to the engine failed", t)
        done.complete(JSONObject().put("skipped", "connection failed: ${t.message}"))
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        done.complete(JSONObject().put("skipped", "connection closed"))
      }
    })
    // One Claude turn plus fix rounds and test runs.
    val r = withTimeoutOrNull(90 * 60 * 1000L) { done.await() } ?: JSONObject().put("skipped", "timed out")
    ws.close(1000, null)
    client.dispatcher.executorService.shutdown()
    Log.i(TAG, "pass: $r")
    notify(context, r)
    return r
  }

  /** hatchd asks for an off-screen test run (SPEC 4.4); dir must be inside that app's .hatch. */
  private fun runTest(context: Context, ws: WebSocket, m: JSONObject) {
    val testId = m.optString("testId")
    val appId = m.optString("appId")
    val dir = File(m.optString("dir")).canonicalFile
    val allowed = File(HatchPaths.apps, "$appId/.hatch").canonicalFile
    if (!Regex("^[a-z0-9][a-z0-9-]{0,62}$").matches(appId) || !dir.path.startsWith(allowed.path + File.separator)) {
      ws.send(JSONObject().put("type", "selfTestResult").put("testId", testId).put("report", JSONObject().put("ok", false).put("skipped", "bad request")).toString())
      return
    }
    dir.mkdirs()
    SelfTest.run(context, appId, dir, m.optInt("taps", 6), m.optLong("timeoutMs", 60000)) { report ->
      val r = try { JSONObject(report) } catch (_: Exception) { JSONObject().put("ok", false).put("error", "bad report") }
      ws.send(JSONObject().put("type", "selfTestResult").put("testId", testId).put("report", r).toString())
    }
  }

  /** One quiet notification, one line per changed app; tapping it opens that app's history. */
  private fun notify(context: Context, r: JSONObject) {
    val results = r.optJSONArray("results") ?: JSONArray()
    val changed = (0 until results.length()).map { results.getJSONObject(it) }.filter { !it.isNull("commit") && it.optString("commit").isNotEmpty() }
    if (changed.isEmpty()) return
    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    if (!nm.areNotificationsEnabled()) return
    channel(nm)
    val lines = changed.map { "${it.optString("name")}: ${it.optString("line")}" } // notify.overnight.line
    val first = changed.first()
    val morning = JSONObject().put("appId", first.optString("appId")).put("name", first.optString("name")).put("since", System.currentTimeMillis() - 6 * 60 * 60 * 1000L)
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      putExtra(EXTRA_MORNING, morning.toString())
    }
    val pi = open?.let { PendingIntent.getActivity(context, NOTIFY_ID, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    val style = Notification.InboxStyle()
    lines.forEach { style.addLine(it) }
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.star_on)
      .setContentTitle("Better this morning") // notify.overnight.title
      .setContentText(lines.first())
      .setStyle(style)
      .setAutoCancel(true)
      .setContentIntent(pi)
      .build()
    try {
      nm.notify(NOTIFY_ID, n)
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  private fun channel(nm: NotificationManager) {
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Overnight changes", NotificationManager.IMPORTANCE_LOW)) // notify.overnight.channel
    }
  }

  /** The silent notification Android shows while the pass runs as a foreground worker. */
  fun foregroundInfo(context: Context): ForegroundInfo {
    val nm = context.getSystemService(NotificationManager::class.java)
    channel(nm)
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("Improving an app") // PLACEHOLDER: no COPY.md key yet
      .setOngoing(true)
      .build()
    return ForegroundInfo(NOTIFY_ID + 1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
  }

  internal fun finished(context: Context, r: JSONObject?) {
    if (r != null) markTonight(context, r)
  }
}

class NightlyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    if (!Backup.opened()) return Result.retry() // a restore is halfway
    val force = inputData.getBoolean("force", false)
    if (!force && !Nightly.due(applicationContext)) return Result.success()
    // A pass takes longer than the 10 minutes WorkManager gives a plain worker:
    // run as a foreground worker. Android may refuse that from the background;
    // the pass still runs then (hatchd keeps its own wake lock and service).
    try {
      setForeground(Nightly.foregroundInfo(applicationContext))
    } catch (e: Exception) {
      Log.w("HatchNightly", "foreground refused", e)
    }
    val r = Nightly.pass(applicationContext, force)
    if (!force) Nightly.finished(applicationContext, r)
    return Result.success()
  }
}

/** adb only (the sender needs android.permission.DUMP): run a pass now. */
class NightlyReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == "dev.hatch.IMPROVE_NOW") Nightly.runNow(context)
  }
}
