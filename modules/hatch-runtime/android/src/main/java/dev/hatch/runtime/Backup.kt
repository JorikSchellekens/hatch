package dev.hatch.runtime

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Backup and restore (SPEC 13). The work is done by packages/bare/src/backup in a
 * Bare process that lives for one job; this starts it, answers for the picked
 * place (BackupPlace) and the data engine, runs it at night, and tells the person.
 *
 * files/hatch/backup/place.json   where backups go and how the last one went
 * files/hatch/restore.json        a restore that is ready, done or failed (restore.js)
 * shared preference hatch-backup  the recovery code. Android's own backup takes it along
 *   when it is encrypted with the screen lock (app/plugins/withHatchEngine.js), so
 *   the code may already be there on a new phone. The person keeps it as well.
 */
object Backup {
  private const val TAG = "HatchBackup"
  private const val NIGHT = "hatch-backup"
  private const val NOW = "hatch-backup-now"
  private const val CHANNEL = "backup"
  private const val NOTIFY_ID = 7470
  /** Once a day: the job looks every few hours and does nothing when there is a backup from today. */
  private const val EVERY_MS = 20 * 60 * 60 * 1000L
  private const val FINISH_MS = 25_000L

  class BackupException(val code: String, message: String) : Exception(message)

  private val one = Mutex()
  @Volatile private var running = false
  private val listeners = ArrayList<(Map<String, Any?>) -> Unit>()

  fun available(context: Context) = BareHost.available(context)

  // ---- what is kept ----

  private fun file(context: Context) = File(context.filesDir, "hatch/backup/place.json")

  @Synchronized
  private fun read(context: Context): JSONObject = try {
    JSONObject(file(context).readText())
  } catch (_: Exception) {
    JSONObject()
  }

  @Synchronized
  private fun change(context: Context, fn: (JSONObject) -> Unit) {
    val f = file(context)
    val o = read(context)
    fn(o)
    f.parentFile?.mkdirs()
    val tmp = File(f.path + ".tmp")
    tmp.writeText(o.toString())
    tmp.renameTo(f)
    tell(status(context))
  }

  private fun prefs(context: Context) = context.getSharedPreferences("hatch-backup", Context.MODE_PRIVATE)
  fun code(context: Context): String? = prefs(context).getString("code", null)
  private fun keepCode(context: Context, code: String) = prefs(context).edit().putString("code", code).commit()

  fun onChange(fn: (Map<String, Any?>) -> Unit): () -> Unit {
    synchronized(listeners) { listeners.add(fn) }
    return { synchronized(listeners) { listeners.remove(fn) } }
  }

  private fun tell(m: Map<String, Any?>) = synchronized(listeners) { listeners.toList() }.forEach { runCatching { it(m) } }

  fun status(context: Context): Map<String, Any?> {
    val o = read(context)
    val plan = plan(context)
    return mapOf(
      "available" to available(context),
      "on" to o.optBoolean("on"),
      "kind" to o.optString("kind").ifEmpty { null },
      "place" to o.optString("name").ifEmpty { null },
      "lastAt" to o.optLong("lastAt").takeIf { it > 0 }?.toDouble(),
      "failed" to o.optString("failed").ifEmpty { null },
      "running" to running,
      "hasCode" to (code(context) != null),
      // "done": what was there before can still come back. "failed": nothing changed, told once.
      "restored" to plan?.optString("step"),
      "restoredFrom" to plan?.optJSONObject("from")?.optLong("at")?.toDouble(),
    )
  }

  // ---- the place ----

  private fun persist(context: Context, uri: Uri) =
    context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)

  /** The person picked a folder, or two files. Backups go there from now on; what the last place had stays in it. */
  suspend fun choose(context: Context, kind: String, uris: List<Uri>): String {
    uris.forEach { persist(context, it) }
    val code = code(context) ?: (job(context, null) { it.call("newCode") } as String).also { keepCode(context, it) }
    val name = BackupPlace.label(context, uris.first(), kind == "folder")
    val was = read(context).optBoolean("on")
    change(context) { o ->
      for (k in o.keys().asSequence().toList()) o.remove(k)
      o.put("kind", kind).put("uris", JSONArray(uris.map { it.toString() })).put("name", name).put("set", "${phone(context)} ${id()}").put("on", was)
    }
    if (was) now(context) // another place: it has nothing yet
    return code
  }

  /** The person has the code: the first backup starts now, the others at night. */
  fun turnOn(context: Context) {
    change(context) { it.put("on", true) }
    schedule(context)
    now(context)
  }

  /** The backups that are there stay. */
  fun turnOff(context: Context) {
    val o = read(context)
    for (u in uris(o)) runCatching { context.contentResolver.releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
    WorkManager.getInstance(context).cancelUniqueWork(NIGHT)
    change(context) { it.put("on", false) }
  }

  private fun uris(o: JSONObject): List<Uri> = o.optJSONArray("uris")?.let { a -> (0 until a.length()).map { Uri.parse(a.getString(it)) } } ?: emptyList()

  private fun place(context: Context, kind: String, uris: List<Uri>) =
    if (kind == "folder") BackupPlace(context, uris.firstOrNull(), emptyList()) else BackupPlace(context, null, uris)

  private fun phone(context: Context): String =
    (Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) ?: Build.MODEL).replace(Regex("[^\\p{L}\\p{N} ._-]"), "").trim().take(40).ifEmpty { "Phone" }

  private fun id(): String = ByteArray(2).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }

  // ---- the job ----

  /** One Bare process for one thing. What it asks is answered on a thread of its own: reading must go on meanwhile. */
  private class Job(private val context: Context, private val place: BackupPlace?) {
    private val waiting = HashMap<Int, CompletableDeferred<Any?>>()
    private val work = Executors.newSingleThreadExecutor()
    private var next = 0
    private val proc: BareHost.Proc

    init {
      val args = listOf("backup", "--hatch", HatchPaths.root.absolutePath, "--priv", context.filesDir.absolutePath)
      proc = BareHost.start(context, "backup", args, object : BareHost.Listener {
        override fun onJson(obj: JSONObject) {
          if (obj.has("rq")) return ask(obj, null)
          val id = obj.optInt("id", 0)
          if (id == 0) {
            obj.optJSONObject("ev")?.let { if (it.optString("type") == "restore") tell(mapOf("progress" to it.optDouble("done") / it.optDouble("of", 1.0))) }
            return
          }
          val w = synchronized(waiting) { waiting.remove(id) } ?: return
          val e = obj.optJSONObject("e")
          if (e != null) w.completeExceptionally(BackupException(e.optString("code", "ERROR"), e.optString("message")))
          else w.complete(obj.opt("r").takeIf { it != JSONObject.NULL })
        }

        override fun onBin(meta: JSONObject, bytes: ByteArray) = ask(meta, bytes)

        override fun onStderr(line: String) {
          Log.i(TAG, line)
          AppLog.append("backup", line)
        }

        override fun onExit(code: Int) {
          val left = synchronized(waiting) { waiting.values.toList().also { waiting.clear() } }
          left.forEach { it.completeExceptionally(BackupException("STOPPED", "The backup stopped")) }
        }
      })
    }

    private fun ask(m: JSONObject, bytes: ByteArray?) {
      work.execute {
        val rq = m.getInt("rq")
        val reply = JSONObject().put("rs", rq)
        try {
          val r = if (m.optString("op") == "export") {
            val o = JSONObject().put("dir", m.getString("dir")).put("have", m.getJSONArray("have"))
            JSONObject(runBlocking { GroupsEngine.call(context, "exportData", JSONArray().put(o), null) })
          } else (place ?: throw PlaceException("NO_PLACE", "No place was picked")).answer(m, bytes)
          if (r is ByteArray) proc.sendBin(reply, r) else proc.sendJson(reply.put("r", r ?: JSONObject.NULL))
        } catch (e: Exception) {
          val code = (e as? PlaceException)?.code ?: (e as? GroupsEngine.GroupsException)?.code ?: "ERROR"
          runCatching { proc.sendJson(reply.put("e", JSONObject().put("code", code).put("message", e.message ?: "$e"))) }
        }
      }
    }

    suspend fun call(method: String, vararg args: Any?): Any? {
      val d = CompletableDeferred<Any?>()
      val id = synchronized(waiting) { ++next }
      synchronized(waiting) { waiting[id] = d }
      proc.sendJson(JSONObject().put("id", id).put("m", method).put("a", JSONArray(args.toList())))
      return d.await()
    }

    fun close() {
      proc.stop()
      work.shutdownNow()
      place?.close()
    }
  }

  private suspend fun <T> job(context: Context, place: BackupPlace?, fn: suspend (Job) -> T): T {
    if (!available(context)) throw BackupException("MISSING", "Backups are not in this version of Hatch")
    val j = Job(context.applicationContext, place)
    try {
      return fn(j)
    } finally {
      j.close()
    }
  }

  // ---- making backups ----

  fun schedule(context: Context) {
    if (!read(context).optBoolean("on")) return
    val c = Constraints.Builder().setRequiresCharging(true).setRequiresDeviceIdle(true).build()
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(NIGHT, ExistingPeriodicWorkPolicy.KEEP, PeriodicWorkRequestBuilder<BackupWorker>(3, TimeUnit.HOURS).setConstraints(c).build())
  }

  fun now(context: Context) {
    running = true
    tell(status(context))
    WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, OneTimeWorkRequestBuilder<BackupWorker>().setInputData(workDataOf("now" to true)).build())
  }

  fun due(context: Context): Boolean {
    val o = read(context)
    val ago = System.currentTimeMillis() - o.optLong("lastAt")
    return o.optBoolean("on") && (ago > EVERY_MS || ago < 0)
  }

  /** One backup. A failure is told once: again only after a backup worked in between, or for another reason. */
  suspend fun run(context: Context, byHand: Boolean) = one.withLock {
    val o = read(context)
    if (!o.optBoolean("on") || (!byHand && !due(context))) {
      running = false
      return@withLock
    }
    running = true
    tell(status(context))
    val kind = o.optString("kind")
    try {
      val ask = JSONObject().put("kind", kind).put("set", o.optString("set")).put("code", code(context)).put("phone", phone(context))
        .put("version", context.packageManager.getPackageInfo(context.packageName, 0).versionName)
      withContext(Dispatchers.IO) { AppStores.settle() }
      val r = job(context, place(context, kind, uris(o))) { it.call("backup", ask) } as JSONObject
      Log.i(TAG, "backup made: ${r.optLong("wrote")} bytes, ${r.optJSONArray("left")?.length() ?: 0} files could not be read")
      running = false
      change(context) { it.put("lastAt", System.currentTimeMillis()).remove("failed") }
      context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFY_ID)
    } catch (e: Exception) {
      val code = (e as? BackupException)?.code ?: "ERROR"
      Log.w(TAG, "backup failed: $code ${e.message}")
      running = false
      val told = o.optString("failed") == code
      change(context) { it.put("failed", code) }
      if (!byHand && !told) notify(context, code)
    }
  }

  private fun channel(context: Context): NotificationManager? {
    val nm = context.getSystemService(NotificationManager::class.java) ?: return null
    if (nm.getNotificationChannel(CHANNEL) == null) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Backup", NotificationManager.IMPORTANCE_LOW)) // notify.backup.channel
    return nm
  }

  private fun notify(context: Context, code: String) {
    val nm = channel(context) ?: return
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val text = when (code) {
      "NO_PLACE" -> "Hatch can't reach the place you chose. Choose it again in Home settings." // notify.backup.place
      "NO_SPACE" -> "The place you chose is full. Make room there, or choose another in Home settings." // notify.backup.full
      else -> "Hatch tries again the next time the phone charges." // notify.backup.other
    }
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_error) // PLACEHOLDER until the kit has a monochrome Hatch glyph
      .setContentTitle("Hatch couldn't back up") // notify.backup.title
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setAutoCancel(true)
      .setContentIntent(open?.let { PendingIntent.getActivity(context, NOTIFY_ID, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) })
      .build()
    try {
      nm.notify(NOTIFY_ID, n)
    } catch (e: SecurityException) {
      Log.w(TAG, "no notification permission", e)
    }
  }

  fun foregroundInfo(context: Context): ForegroundInfo {
    channel(context)
    val n = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("Backing up") // notify.backup.running
      .setOngoing(true)
      .build()
    return ForegroundInfo(NOTIFY_ID + 1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
  }

  // ---- putting one back ----

  /** What was picked to restore from. Only while the screen is open. */
  @Volatile private var from: Pair<String, List<Uri>>? = null

  private fun fromPlace(context: Context): Pair<String, BackupPlace> {
    val (kind, uris) = from ?: throw BackupException("NO_PLACE", "Nothing was picked")
    return kind to place(context, kind, uris)
  }

  /** Which phones' backups are in what the person picked: a JSON list. */
  suspend fun restorePicked(context: Context, kind: String, uri: Uri): String = one.withLock {
    from = kind to listOf(uri)
    job(context, fromPlace(context).second) {
      if (kind == "file") it.call("take")
      it.call("sets", kind)
    }.toString()
  }

  suspend fun restoreLook(context: Context, set: String, code: String): String = one.withLock {
    val (kind, place) = fromPlace(context)
    job(context, place) {
      val clean = it.call("readCode", code)
      val look = it.call("look", JSONObject().put("kind", kind).put("set", set).put("code", clean)) as JSONObject
      look.put("here", it.call("here")).toString()
    }
  }

  /**
   * Everything is fetched and checked next to what is there; then Hatch starts again,
   * and its start puts it in place (finishRestore) before anything has a file open.
   */
  suspend fun restore(context: Context, set: String, name: String, code: String) = one.withLock {
    val (kind, place) = fromPlace(context)
    job(context, place) {
      val clean = it.call("readCode", code) as String
      it.call("prepare", JSONObject().put("kind", kind).put("set", set).put("name", name).put("code", clean))
      keepCode(context, clean)
    }
    restart(context)
  }

  suspend fun restoreCancel(context: Context) = one.withLock {
    val kind = from?.first
    from = null
    if (kind == "file") job(context, null) { it.call("drop") }
  }

  /** Back to before the restore: also done by Hatch's start. */
  suspend fun undoRestore(context: Context) {
    one.withLock { job(context, null) { it.call("undo") } }
    restart(context)
  }

  /** The person is done with it: what was there before goes now. */
  suspend fun forgetRestore(context: Context) {
    one.withLock { job(context, null) { it.call("forget", true) } }
    tell(status(context))
  }

  private fun plan(context: Context): JSONObject? = try {
    File(context.filesDir, "hatch/restore.json").takeIf { it.isFile }?.let { JSONObject(it.readText()) }
  } catch (_: Exception) {
    null
  }

  /**
   * First thing at process start, Hatch's own process only: a restore that is ready is
   * put in place, and one that was cut short is finished. Holds the start for as long as
   * a few renames take; without a restore it is one look at whether a file is there.
   */
  @Synchronized
  fun finishRestore(context: Context) {
    val plan = plan(context) ?: return
    val step = plan.optString("step")
    if (step != "in" && step != "out") {
      // What was there before a restore goes after a week (restore.js KEPT), whenever Hatch next starts.
      if (step == "undone" || System.currentTimeMillis() - plan.optLong("at") > 7 * 86_400_000L && step == "done")
        Thread { runCatching { runBlocking { one.withLock { job(context, null) { it.call("forget", false) } } } } }.start()
      return
    }
    try {
      AppStores.beforeRestore(context)
      val r = runBlocking { withTimeout(FINISH_MS) { job(context, null) { it.call("finish") } } }
      Log.i(TAG, "restore: ${(r as? JSONObject)?.optString("step")}")
    } catch (e: Exception) {
      Log.w(TAG, "the restore could not be finished; the next start goes on", e)
    }
  }

  private fun restart(context: Context) {
    GroupsEngine.stop()
    val am = context.getSystemService(ActivityManager::class.java)
    am?.runningAppProcesses?.filter { it.pid != Process.myPid() && it.uid == Process.myUid() }?.forEach { Process.killProcess(it.pid) }
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    }
    Runtime.getRuntime().exit(0)
  }
}

class BackupWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val now = inputData.getBoolean("now", false)
    if (!now && !Backup.due(applicationContext)) return Result.success()
    // The first backup may take longer than the 10 minutes a plain worker gets. Android may
    // refuse this from the background: then a long one is cut off and goes on the next time.
    try {
      setForeground(Backup.foregroundInfo(applicationContext))
    } catch (e: Exception) {
      Log.w("HatchBackup", "foreground refused", e)
    }
    Backup.run(applicationContext, now)
    return Result.success()
  }
}
