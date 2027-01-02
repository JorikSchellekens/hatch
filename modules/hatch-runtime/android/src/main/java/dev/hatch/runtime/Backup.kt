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
import android.os.SystemClock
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Backup and restore (SPEC 13). The work is done by packages/bare/src/backup in a
 * Bare process that lives for one job; this starts it, answers for the picked
 * place (BackupPlace) and the data engine, runs it at night, and tells the person.
 *
 * files/hatch/backup/place.json   where backups go and how the last one went
 * files/hatch/restore.json        a restore that is ready, done or failed (restore.js)
 * files/hatch/restore.go          it is to be carried out before Hatch opens (RestoreActivity)
 * shared preference hatch-backup  the recovery code. Android's own backup takes it along
 *   when it is encrypted with the screen lock (app/plugins/withHatchEngine.js), so
 *   the code may already be there on a new phone. The person keeps it as well.
 *   After a restore the code is that backup's; the one before comes back with "Go back to before".
 */
object Backup {
  private const val TAG = "HatchBackup"
  private const val NIGHT = "hatch-backup"
  private const val NOW = "hatch-backup-now"
  private const val CHANNEL = "backup"
  private const val NOTIFY_ID = 7470
  /** Once a day: the job looks every few hours and does nothing when there is a backup from today. */
  private const val EVERY_MS = 20 * 60 * 60 * 1000L
  /** A job that says nothing for this long hangs. One that counts files says so (restore.js). */
  private const val SILENT_MS = 120_000L
  /** Deleting what a restore left waits until Hatch has started. */
  private const val SWEEP_AFTER_MS = 60_000L
  private const val KEPT_MS = 7 * 86_400_000L // restore.js KEPT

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

  /**
   * The code goes with what is on the phone: a restored backup's own code from the moment
   * it is in place ("next" until then), and the one from before again when it is taken back
   * ("before"). With another code backups go to a folder of their own (backup.js ownSet).
   */
  private fun settleCode(context: Context, plan: JSONObject) {
    val p = prefs(context)
    val next = p.getString("next", null)
    val e = p.edit()
    when {
      plan.has("failed") -> e.remove("next")
      plan.optString("step") == "done" -> {
        if (next == null) return
        if (!p.contains("before")) e.putString("before", p.getString("code", null) ?: "")
        e.putString("code", next).remove("next")
      }
      plan.optString("step") == "undone" -> {
        e.remove("next").remove("before")
        val before = p.getString("before", null) ?: return
        // Without a code before, the restored one stays: it is the only one the person has.
        if (before.isNotEmpty()) e.putString("code", before)
      }
      else -> return
    }
    e.commit()
  }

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
      "lastAt" to lastAt(context, o).takeIf { it > 0 }?.toDouble(),
      // What the last backup is without: files that could not be read, files that are in it as they were before, and apps whose worker's own store cannot be copied.
      "missing" to o.optInt("missing"),
      "older" to o.optInt("older"),
      "apart" to (o.optJSONArray("apart")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList<String>()),
      // One that was ended without a word (no charger any more, the phone restarted) says so too.
      "failed" to (o.optString("failed").ifEmpty { null } ?: if (o.has("began") && !running) "UNFINISHED" else null),
      "checkedAt" to o.optLong("checked").takeIf { it > 0 && lastAt(context, o) > 0 }?.toDouble(),
      "running" to running,
      "hasCode" to (code(context) != null),
      // "done": what was there before can still come back. "failed": nothing changed, told once.
      // "in", "out": still to be done, and what it `needs`. "stays": it could not be taken back, so all of it is still there.
      "restored" to plan?.let { if (it.has("failed")) (if (it.has("stays")) "stays" else "failed") else it.optString("step") },
      // What should have been there and was deleted by something else: apps by their name.
      "lost" to (plan?.optJSONArray("lost")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty().map { it.substringAfterLast('/').let { n -> if (it.startsWith("apps/")) appName(n) else n } }),
      // Copies of what was there before restores: how much they take, and until when the oldest one stays.
      "copies" to plan?.optLong("size")?.takeIf { it > 0 && copiesAt(plan).isNotEmpty() }?.toDouble(),
      "copiesUntil" to copiesAt(plan).minOrNull()?.takeIf { it > 0 }?.let { (it + KEPT_MS).toDouble() },
      "undoUntil" to plan?.optJSONArray("copies")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) }.find { it.optString("id") == plan.optString("id") } }?.let { (it.optLong("at") + KEPT_MS).toDouble() },
      "needs" to if (RestoreStart.waits(plan)) RestoreStart.needs(HatchPaths.allowed(context) && HatchPaths.root.isDirectory, context.filesDir.usableSpace) else null,
      "signOut" to (plan?.let { prefs(context).getStringSet("signOut", null) }.orEmpty().map { appName(it) }),
      "restoredFrom" to plan?.optJSONObject("from")?.optLong("at")?.toDouble(),
    )
  }

  private fun appName(id: String) = runCatching { JSONObject(File(HatchPaths.apps, "$id/app.json").readText()).getString("name") }.getOrDefault(id)

  /** When the last backup was made that the code in use opens; 0 without one. */
  private fun lastAt(context: Context, o: JSONObject): Long = if (o.optInt("lastCode") == code(context).hashCode()) o.optLong("lastAt") else 0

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
    @Volatile private var heard = SystemClock.elapsedRealtime()
    private val proc: BareHost.Proc

    init {
      val args = listOf("backup", "--hatch", HatchPaths.root.absolutePath, "--priv", context.filesDir.absolutePath)
      proc = BareHost.start(context, "backup", args, object : BareHost.Listener {
        override fun onJson(obj: JSONObject) {
          heard = SystemClock.elapsedRealtime()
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

    /** For one that takes as long as it takes: given up on only when nothing is heard from it. */
    suspend fun callLong(method: String): Any? = supervisorScope {
      val answer = async { call(method) }
      while (withTimeoutOrNull(5000) { answer.join() } == null) {
        if (SystemClock.elapsedRealtime() - heard < SILENT_MS) continue
        answer.cancel()
        throw BackupException(RestoreStart.STUCK, "nothing heard for ${SILENT_MS / 1000} s")
      }
      answer.await()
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
    val ago = System.currentTimeMillis() - lastAt(context, o)
    return o.optBoolean("on") && (ago > EVERY_MS || ago < 0)
  }

  /** One backup. A failure is told once: again only after a backup worked in between, or for another reason. */
  suspend fun run(context: Context, byHand: Boolean) = one.withLock {
    val o = read(context)
    if (!o.optBoolean("on") || (!byHand && !due(context))) {
      running = false
      return@withLock
    }
    if (o.has("began")) failed(context, "UNFINISHED", byHand)
    running = true
    change(context) { it.put("began", System.currentTimeMillis()) }
    val kind = o.optString("kind")
    val with = code(context)
    try {
      val ask = JSONObject().put("kind", kind).put("set", o.optString("set")).put("place", o.optJSONArray("uris").toString()).put("code", with).put("phone", phone(context))
        .put("version", context.packageManager.getPackageInfo(context.packageName, 0).versionName)
      withContext(Dispatchers.IO) { AppStores.settle() }
      val r = job(context, place(context, kind, uris(o))) { it.call("backup", ask) } as JSONObject
      val missing = r.optJSONArray("missing")?.length() ?: 0
      val older = r.optJSONArray("older")?.length() ?: 0
      Log.i(TAG, "backup made: ${r.optLong("wrote")} bytes, $missing files could not be read, $older are as they were before")
      running = false
      // Only now, that it was opened again with this code (backup.js).
      change(context) {
        it.put("lastAt", System.currentTimeMillis()).put("lastCode", with.hashCode()).put("missing", missing).put("older", older)
          .put("apart", r.optJSONArray("apart") ?: JSONArray()).put("checked", r.optLong("checked"))
        for (k in listOf("failed", "told", "began")) it.remove(k)
      }
      context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFY_ID)
    } catch (e: Exception) {
      val code = if (e is CancellationException) "UNFINISHED" else (e as? BackupException)?.code ?: "ERROR"
      Log.w(TAG, "backup failed: $code ${e.message}")
      running = false
      failed(context, code, byHand)
      if (e is CancellationException) throw e
    }
  }

  /** Told once per reason until a backup worked. One that was only stopped goes on the next night: that is told when it has been days. */
  private fun failed(context: Context, code: String, byHand: Boolean) {
    val o = read(context)
    val tell = !byHand && o.optString("told") != code && (code != "UNFINISHED" || System.currentTimeMillis() - lastAt(context, o) > 3 * 86_400_000L)
    change(context) {
      it.put("failed", code).remove("began")
      if (tell) it.put("told", code)
    }
    if (tell) notify(context, code)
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
      "NO_PLACE" -> "Hatch can't reach the place you chose. Choose it again in Hatch's settings." // notify.backup.place
      "NO_SPACE" -> "The place you chose is full. Make room there, or choose another in Hatch's settings." // notify.backup.full
      "UNREADABLE" -> "Hatch couldn't read all of its files on this phone. The backups you have are still there." // notify.backup.unreadable
      "EMPTY" -> "Hatch found no apps on this phone, so it made no new backup. The backups you have are still there." // notify.backup.empty
      "UNFINISHED" ->
        if (read(context).optString("kind") == "file") "The last backups were stopped, and each one starts over. Open Hatch and tap Back up now, or choose a folder: that goes on where it stopped." // notify.backup.unfinished.file
        else "The last backups were stopped before they were done. Open Hatch and tap Back up now." // notify.backup.unfinished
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
   * Everything is fetched and checked next to what is there; then this process ends and
   * RestoreActivity puts it in place, while nothing has a file open, and opens Hatch.
   */
  suspend fun restore(context: Context, set: String, name: String, code: String) = one.withLock {
    val (kind, place) = fromPlace(context)
    job(context, place) {
      val clean = it.call("readCode", code) as String
      // A code from before an earlier restore only counts while that one can be taken back.
      val e = prefs(context).edit().remove("next")
      if (plan(context)?.optString("step") != "done") e.remove("before")
      e.commit()
      it.call("prepare", JSONObject().put("kind", kind).put("set", set).put("name", name).put("code", clean))
      prefs(context).edit().putString("next", clean).commit()
    }
    go(context)
  }

  suspend fun restoreCancel(context: Context) = one.withLock {
    val kind = from?.first
    from = null
    if (kind == "file") job(context, null) { it.call("drop") }
  }

  /** On to RestoreActivity, in a process of its own: this one and all others end, so nothing has a file open. */
  private fun go(context: Context) {
    runCatching { goFile(context).createNewFile() }
    GroupsEngine.stop()
    endOthers(context)
    context.startActivity(RestoreActivity.intent(context))
    Runtime.getRuntime().exit(0)
  }

  /** One that waits for access or room: another go. */
  suspend fun retryRestore(context: Context) = one.withLock { go(context) }

  /** Back to before the restore: also carried out by RestoreActivity. */
  suspend fun undoRestore(context: Context) = one.withLock {
    job(context, null) { it.call("undo") }
    go(context)
  }

  /** What restores and going back moved aside: its size, and the apps that are only there. JSON. */
  suspend fun copies(context: Context): String = one.withLock { job(context, null) { it.call("copies") }.toString() }

  /** All of it goes now. `known`: the ids of the apps the person was told are only there. */
  suspend fun deleteCopies(context: Context, known: List<String>) {
    one.withLock {
      job(context, null) { it.call("forget", JSONArray(known)) }
      prefs(context).edit().remove("before").commit()
    }
    tell(status(context))
  }

  /** The person does not want to wait for a restore that could not be done yet. Or they read how one went. */
  suspend fun forgetRestore(context: Context) {
    one.withLock {
      val waits = RestoreStart.waits(plan(context))
      job(context, null) { it.call(if (waits) "cancel" else "told") }
      if (waits) prefs(context).edit().remove("next").commit()
    }
    tell(status(context))
  }

  private fun plan(context: Context): JSONObject? = try {
    File(context.filesDir, "hatch/restore.json").takeIf { it.isFile }?.let { JSONObject(it.readText()) }
  } catch (_: Exception) {
    null
  }

  // ---- at process start ----

  /** A restore has to be carried out first: HatchComponents makes none of Hatch's screens and services, and RestoreActivity does it. */
  @Volatile var stuck = false
    private set
  private val started = CountDownLatch(1)

  /**
   * First thing at process start, Hatch's own process only: may it open? One look at the plan and
   * nothing else, because Android ends a start that takes long. When a restore is to be carried
   * out RestoreActivity does that, also when Android started Hatch for something in the background.
   * False when Hatch must not open now. It never ends the process.
   */
  @Synchronized
  fun mayOpen(context: Context): Boolean {
    if (started.count == 0L) return !stuck
    try {
      val plan = plan(context)
      look(context, plan)
      if (stuck) {
        Log.i(TAG, "a restore comes first")
        // Not when it waits for the person: the screen would come up over whatever they do about it.
        if (going(context)) context.startActivity(RestoreActivity.intent(context))
      } else if (RestoreStart.waits(plan)) counted(context).delete() // it opens as it was, and what was counted may change
      else if (plan != null) {
        settle(context, plan)
        sweepLater(context, plan)
      }
    } catch (e: Throwable) {
      Log.e(TAG, "the restore could not be looked at", e)
    } finally {
      started.countDown()
    }
    return !stuck
  }

  private fun look(context: Context, plan: JSONObject?) {
    stuck = !RestoreStart.opens(plan, going(context))
  }

  /** In the engine's process: its services stay away as well. */
  fun lookOnly(context: Context) = look(context, plan(context))

  /** For work Android starts by itself: waits until the start is through. False: not now. */
  fun opened(): Boolean = started.await(3, TimeUnit.MINUTES) && !stuck

  /**
   * There while a restore, or taking one back, is to be carried out at once. Gone when RestoreActivity
   * has done what it could: Hatch then opens, or that screen waits for the person. A file, because
   * deleting one also works on a full disk.
   */
  private fun goFile(context: Context) = File(context.filesDir, "hatch/restore.go")
  fun going(context: Context) = goFile(context).exists()
  private fun counted(context: Context) = File(context.filesDir, "hatch/restore.counted") // restore.js

  /** RestoreActivity's work, on a thread of its own there. It may take as long as it takes, and be ended anywhere. */
  fun carryOut(context: Context): RestoreStart.Now {
    runCatching { goFile(context).createNewFile() }
    Log.i(TAG, "restore: carried out from here")
    // What was just fetched is on the disk before anything makes way for it.
    if (!RestoreStart.halfway(plan(context))) runCatching { ProcessBuilder("sync").start().waitFor(30, TimeUnit.SECONDS) }
    var now = attempt(context)
    // Early after the phone starts its shared storage may not be there yet.
    for (i in 1..10) {
      if (!now.open || now.needs != RestoreStart.NO_ACCESS || !HatchPaths.allowed(context)) break
      Thread.sleep(3000)
      now = attempt(context)
    }
    Log.i(TAG, "restore: ${now.plan?.optString("step")}${if (now.open) "" else ", not finished"}${now.needs?.let { ", $it" } ?: ""}")
    return now
  }

  private fun attempt(context: Context) = RestoreStart({ plan(context) }, { BareHost.endAll("backup") }) {
    try {
      runBlocking { job(context, null) { it.callLong("finish") } }
      null
    } catch (e: Exception) {
      Log.w(TAG, "the restore could not be finished", e)
      (e as? BackupException)?.code ?: RestoreStart.STUCK
    }
  }.run()

  /** After carryOut(), on the main thread. True when Hatch can open: call open() then. */
  fun carriedOut(context: Context, now: RestoreStart.Now): Boolean {
    if (now.open) now.plan?.takeIf { !RestoreStart.waits(it) }?.let { settle(context, it) }
    // While something may still move things without the plan saying so, the file keeps Hatch closed.
    if (now.open || RestoreStart.halfway(now.plan)) goFile(context).delete()
    return now.open && !going(context)
  }

  /** Everything is on one side: the code and the sign-ins of apps from other people. Again does nothing. */
  private fun settle(context: Context, plan: JSONObject) {
    runCatching { settleCode(context, plan) }.onFailure { Log.e(TAG, "the code could not be kept", it) }
    runCatching { signOut(context, plan) }.onFailure { Log.e(TAG, "signing out", it) }
  }

  /**
   * An app from someone else that has the same id after a restore may be another one: they all
   * sign in again, once per restore. One that fails holds up nothing else. It is written in the
   * log and on the Backup screen, and tried again at the next start. The ones still to do.
   */
  private fun signOut(context: Context, plan: JSONObject): Set<String> {
    val p = prefs(context)
    val waiting = p.getStringSet("signOut", null).orEmpty()
    val step = plan.optString("step")
    val key = "$step ${plan.optString("id")} ${plan.optLong("at")}"
    val new = step in setOf("done", "undone") && !plan.has("failed") && p.getString("signedOut", null) != key
    if (!new && waiting.isEmpty()) return emptySet()
    val left = AppStores.signOut(context, waiting, new)
    if (left.isNotEmpty()) AppLog.append("backup", "could not sign out after the restore: ${left.joinToString()}")
    val e = p.edit().putStringSet("signOut", left)
    if (new) e.putString("signedOut", key)
    e.commit()
    return left
  }

  /** When each kept copy was made (restore.js). */
  private fun copiesAt(plan: JSONObject?): List<Long> = plan?.optJSONArray("copies")?.let { a -> (0 until a.length()).map { a.getJSONObject(it).optLong("at") } }.orEmpty()

  /** Deletes what a restore left behind, in the background; and each copy of what was there before once it is a week old. */
  private fun sweepLater(context: Context, plan: JSONObject) {
    // While an app is not signed out the plan stays, so that the next start tries again.
    val forget = prefs(context).getStringSet("signOut", null).isNullOrEmpty()
    if (!forget && plan.optString("step") != "done") return
    val step = plan.optString("step")
    val copies = copiesAt(plan)
    val over = step == "over" || System.currentTimeMillis() - (copies.minOrNull() ?: plan.optLong("at")) >= KEPT_MS
    if (over && !forget || !over && plan.optBoolean("swept")) return
    Thread {
      runCatching {
        Thread.sleep(SWEEP_AFTER_MS)
        runBlocking { one.withLock { job(context, null) { if (over) it.call("forget") else it.call("sweep") } } }
        tell(status(context))
      }
    }.apply { priority = Thread.MIN_PRIORITY }.start()
  }

  private fun endOthers(context: Context) {
    val am = context.getSystemService(ActivityManager::class.java)
    am?.runningAppProcesses?.filter { it.pid != Process.myPid() && it.uid == Process.myUid() }?.forEach { Process.killProcess(it.pid) }
  }

  /** From RestoreActivity: Hatch, new and in front, whatever was there. */
  fun open(context: Context) {
    endOthers(context)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    }
  }
}

class BackupWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    if (!Backup.opened()) return Result.retry()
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
