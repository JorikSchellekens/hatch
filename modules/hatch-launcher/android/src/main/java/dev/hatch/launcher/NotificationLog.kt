package dev.hatch.launcher

import android.app.Notification
import android.content.Context
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * A rolling log of the notifications Hatch's listener sees, for the owner's
 * own Claude jobs ("At 7:30, scan my overnight notifications") and for
 * hatch.notifications.history. Kept in Hatch's private storage only (never
 * shared storage, never uploaded: a rule's claude step sends it to Claude
 * only when the owner made that rule and allowed it).
 *
 * Only while something asked for it: [all] when an enabled rule reads the log
 * (Rules.sync sets it), else only the packages in [sources] (an app allowed to
 * read that app's notifications asked for its history). Titles and texts only,
 * no ongoing ones or group summaries, at most [KEEP_MS] old and [MAX_LINES].
 */
object NotificationLog {
  private const val TAG = "HatchNotificationLog"
  const val KEEP_MS = 24 * 3_600_000L
  private const val MAX_LINES = 2000
  private const val PRUNE_EVERY_MS = 10 * 60_000L

  /** An enabled rule reads the whole log. */
  @Volatile var all = false
  @Volatile private var lastPrune = 0L
  private val lastByKey = HashMap<String, String>()

  private fun file(ctx: Context) = File(ctx.filesDir, "hatch/notifications.jsonl")
  private fun sourcesFile(ctx: Context) = File(ctx.filesDir, "hatch/notification-sources.json")

  /** Packages some app reads the history of. */
  fun sources(ctx: Context): Set<String> = try {
    val a = JSONObject(sourcesFile(ctx).readText()).optJSONArray("sources")
    if (a == null) emptySet() else (0 until a.length()).map { a.optString(it) }.filter { it.isNotEmpty() }.toSet()
  } catch (_: Exception) {
    emptySet()
  }

  /** An app allowed `notifications:<pkg>` asked for its history: keep that package from now on. */
  @Synchronized
  fun addSource(ctx: Context, pkg: String) {
    val now = sources(ctx)
    if (pkg in now) return
    try {
      val f = sourcesFile(ctx)
      f.parentFile?.mkdirs()
      f.writeText(JSONObject().put("sources", org.json.JSONArray((now + pkg).sorted())).toString())
    } catch (e: Exception) {
      Log.w(TAG, "could not save sources", e)
    }
  }

  /** From the listener: keeps it when something asked for this kind of notification. */
  @Synchronized
  fun add(ctx: Context, sbn: StatusBarNotification) {
    val pkg = sbn.packageName
    if (pkg == ctx.packageName) return
    if (!all && pkg !in sources(ctx)) return
    val n = sbn.notification ?: return
    if ((n.flags and Notification.FLAG_ONGOING_EVENT) != 0 || (n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
    val ex = n.extras ?: return
    val title = ex.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.take(120).orEmpty()
    val text = (ex.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: ex.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.take(400).orEmpty()
    if (title.isBlank() && text.isBlank()) return
    // Updates of one notification that say the same thing are one line.
    val said = "$title\u0000$text"
    if (lastByKey[sbn.key] == said) return
    lastByKey[sbn.key] = said
    if (lastByKey.size > 500) lastByKey.clear()
    val label = try {
      val pm = ctx.packageManager
      pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
      pkg
    }
    val line = JSONObject().put("t", sbn.postTime).put("key", sbn.key).put("pkg", pkg).put("app", label).put("title", title).put("text", text)
    try {
      val f = file(ctx)
      f.parentFile?.mkdirs()
      f.appendText(line.toString() + "\n")
      val now = System.currentTimeMillis()
      if (now - lastPrune > PRUNE_EVERY_MS) {
        lastPrune = now
        prune(ctx, now)
      }
    } catch (e: Exception) {
      Log.w(TAG, "could not keep a notification", e)
    }
  }

  /** Drops lines older than KEEP_MS and all but the newest MAX_LINES. */
  @Synchronized
  fun prune(ctx: Context, now: Long = System.currentTimeMillis()) {
    val f = file(ctx)
    if (!f.isFile) return
    val keep = f.readLines().filter { l -> (try { JSONObject(l).optLong("t") } catch (_: Exception) { 0L }) > now - KEEP_MS }.takeLast(MAX_LINES)
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(if (keep.isEmpty()) "" else keep.joinToString("\n", postfix = "\n"))
    tmp.renameTo(f)
  }

  /** Lines since [since] (ms), oldest first; only [pkg]'s when given. */
  @Synchronized
  fun read(ctx: Context, since: Long, pkg: String? = null): List<JSONObject> {
    val f = file(ctx)
    if (!f.isFile) return emptyList()
    val floor = maxOf(since, System.currentTimeMillis() - KEEP_MS)
    return f.readLines().mapNotNull { l -> try { JSONObject(l) } catch (_: Exception) { null } }
      .filter { it.optLong("t") >= floor && (pkg == null || it.optString("pkg") == pkg) }
  }

  /** Forget everything (nothing reads the log any more). */
  @Synchronized
  fun clear(ctx: Context) {
    file(ctx).delete()
    lastByKey.clear()
  }
}
