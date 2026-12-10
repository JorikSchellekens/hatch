package dev.hatch.launcher

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import androidx.core.app.NotificationManagerCompat

/**
 * Notification dots (`notifications:counts`) and now playing (`media:changed`).
 *
 * Counts are per package, keyed "pkg" for the main user and "pkg@serial" for
 * other profiles. Ongoing notifications, group summaries and channels that
 * turned badges off are not counted. The same listener grants access to the
 * active media sessions.
 *
 * Sideloaded apps on Android 13+ may first need "Allow restricted settings"
 * in Hatch's App info before the access toggle can be turned on.
 */
class HatchNotificationListener : NotificationListenerService() {
  private val main = Handler(Looper.getMainLooper())
  private var sessions: MediaSessionManager? = null
  private var controller: MediaController? = null

  override fun onListenerConnected() {
    super.onListenerConnected()
    instance = this
    Launcher.init(applicationContext)
    recount()
    watchMedia()
  }

  override fun onListenerDisconnected() {
    if (instance === this) instance = null
    sessions?.removeOnActiveSessionsChangedListener(sessionsListener)
    controller?.unregisterCallback(mediaCallback)
    super.onListenerDisconnected()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    scheduleRecount()
    observers.forEach { runCatching { it(sbn, true) } }
    // The rolling log (only while a rule or an app asked for it), off the main thread.
    val ctx = applicationContext
    logThread.execute { runCatching { NotificationLog.add(ctx, sbn) } }
  }

  override fun onNotificationRemoved(sbn: StatusBarNotification) {
    scheduleRecount()
    observers.forEach { runCatching { it(sbn, false) } }
  }
  override fun onNotificationRankingUpdate(rankingMap: RankingMap) = scheduleRecount()

  private val recountRunnable = Runnable { recount() }

  /** Bursts of posts (a group arriving) produce one event. */
  private fun scheduleRecount() {
    main.removeCallbacks(recountRunnable)
    main.postDelayed(recountRunnable, 100)
  }

  private fun recount() {
    val active = try {
      activeNotifications ?: emptyArray()
    } catch (e: Exception) {
      Log.w(TAG, "activeNotifications failed", e)
      return
    }
    val ranking = try {
      currentRanking
    } catch (_: Exception) {
      null
    }
    val r = Ranking()
    val out = HashMap<String, Int>()
    for (sbn in active) {
      val n = sbn.notification
      if ((n.flags and Notification.FLAG_ONGOING_EVENT) != 0) continue
      if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) continue
      if (ranking != null && ranking.getRanking(sbn.key, r) && !r.canShowBadge()) continue
      val serial = Launcher.userSerial(sbn.user)
      val key = if (sbn.user == android.os.Process.myUserHandle()) sbn.packageName else "${sbn.packageName}@$serial"
      out[key] = (out[key] ?: 0) + 1
    }
    if (out != counts) {
      counts = out
      Launcher.emit("onNotificationCounts", mapOf("counts" to out))
    }
  }

  // ---- now playing ----------------------------------------------------

  private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list -> pick(list) }

  private fun watchMedia() {
    try {
      val m = getSystemService(MediaSessionManager::class.java)
      sessions = m
      val me = ComponentName(this, HatchNotificationListener::class.java)
      m.addOnActiveSessionsChangedListener(sessionsListener, me, main)
      pick(m.getActiveSessions(me))
    } catch (e: Exception) {
      Log.w(TAG, "media sessions unavailable", e)
    }
  }

  private val mediaCallback = object : MediaController.Callback() {
    override fun onMetadataChanged(metadata: MediaMetadata?) = publish()
    override fun onPlaybackStateChanged(state: PlaybackState?) = publish()
    override fun onSessionDestroyed() = publish()
  }

  private fun pick(list: List<MediaController>?) {
    val playing = list?.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list?.firstOrNull()
    if (playing?.sessionToken == controller?.sessionToken) {
      publish()
      return
    }
    controller?.unregisterCallback(mediaCallback)
    controller = playing
    playing?.registerCallback(mediaCallback, main)
    publish()
  }

  private fun publish() {
    val c = controller
    val md = c?.metadata
    media = if (c == null || md == null) null else mapOf(
      "package" to c.packageName,
      "title" to md.getString(MediaMetadata.METADATA_KEY_TITLE),
      "artist" to (md.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)),
      "playing" to (c.playbackState?.state == PlaybackState.STATE_PLAYING),
    )
    Launcher.emit("onMediaChanged", mapOf("media" to media))
  }

  companion object {
    private const val TAG = "HatchNotifications"
    private val logThread = java.util.concurrent.Executors.newSingleThreadExecutor()
    @Volatile var instance: HatchNotificationListener? = null
    @Volatile var counts: Map<String, Int> = emptyMap()
    @Volatile var media: Map<String, Any?>? = null
    /**
     * Posted (true) and removed (false) notifications, for hatch.notifications
     * (modules/hatch-personal), which filters them per app and per granted source.
     */
    val observers = java.util.concurrent.CopyOnWriteArrayList<(StatusBarNotification, Boolean) -> Unit>()

    fun hasAccess(ctx: Context): Boolean =
      NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName)

    /** Opens the player of the current session (tap on "now playing"). */
    fun openMedia(ctx: Context): Boolean {
      val c = instance?.controller ?: return false
      return try {
        val pi = c.sessionActivity
        if (pi != null) {
          pi.send()
          true
        } else {
          val launch = ctx.packageManager.getLaunchIntentForPackage(c.packageName) ?: return false
          launch.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(launch)
          true
        }
      } catch (_: Exception) {
        false
      }
    }

    fun playPause(): Boolean {
      val c = instance?.controller ?: return false
      val t = c.transportControls
      if (c.playbackState?.state == PlaybackState.STATE_PLAYING) t.pause() else t.play()
      return true
    }
  }
}
