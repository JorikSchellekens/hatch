package dev.hatch.engine

import android.app.NotificationManager
import android.app.PendingIntent
import android.app.SearchManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Bundle
import android.provider.AlarmClock
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import dev.hatch.launcher.HatchNotificationListener
import dev.hatch.runtime.Engine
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
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * The steps that act on the phone (SPEC 6.9): open, speak, play, Do Not
 * Disturb, ringer, volume, torch, timer, alarm, and the background Claude
 * task. Android lets a background app start another app's screen only from
 * a notification tap: a step that needs a screen starts it directly when a
 * Hatch screen is in front, and otherwise posts "Tap to ...".
 */
object RulePhone {
  private const val TAG = Rules.TAG
  private const val PORT = 7457

  private fun ok(route: String? = null) = JSONObject().put("ok", true).apply { if (route != null) put("route", route) }
  private fun fail(error: String) = JSONObject().put("ok", false).put("error", error)

  /** Starts [intent] now if Hatch is in front, else a notification that starts it on tap. */
  private fun startOrTap(ctx: Context, r: JSONObject, intent: Intent, tapLine: String): JSONObject {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (Rules.inFront()) {
      try {
        ctx.startActivity(intent)
        return ok("started")
      } catch (e: Exception) {
        Log.w(TAG, "start failed", e)
      }
    }
    val pi = PendingIntent.getActivity(ctx, Rules.notifyId(Rules.keyOf(r)) + 5, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    Rules.post(ctx, r, tapLine, buttons = listOf("Go" to pi)) // notify.auto.go
    return ok("tap")
  }

  // ---- open ---------------------------------------------------------------------

  fun open(ctx: Context, r: JSONObject, s: JSONObject): JSONObject {
    val pkg = s.optString("package")
    if (pkg.isNotEmpty()) {
      val intent = ctx.packageManager.getLaunchIntentForPackage(pkg) ?: return fail("not installed")
      val label = s.optString("label").ifEmpty { pkg }
      return startOrTap(ctx, r, intent, "Tap to open $label") // notify.auto.open
    }
    val app = s.optString("app")
    if (!Rules.isLocalApp(ctx, app) && app != Rules.appOf(r)) return fail("not one of your apps")
    val intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.setAction("dev.hatch.OPEN")?.putExtra("id", app) ?: return fail("no launcher")
    return startOrTap(ctx, r, intent, "Tap to open ${Rules.appName(app)}") // notify.auto.open
  }

  // ---- sound --------------------------------------------------------------------

  private fun audio(ctx: Context) = ctx.getSystemService(AudioManager::class.java)

  /** Sets a stream to [percent] of its range; returns the old index, or null when Android refused. */
  private fun setVolume(ctx: Context, stream: Int, percent: Int): Int? {
    val am = audio(ctx) ?: return null
    return try {
      val old = am.getStreamVolume(stream)
      val max = am.getStreamMaxVolume(stream)
      am.setStreamVolume(stream, (max * percent.coerceIn(0, 100) + 50) / 100, 0)
      old
    } catch (e: SecurityException) {
      // Changing the volume can be refused while Do Not Disturb is on.
      Log.w(TAG, "volume refused", e)
      null
    }
  }

  fun volume(ctx: Context, stream: String, percent: Int): JSONObject {
    val s = when (stream) {
      "ring" -> AudioManager.STREAM_RING
      "alarm" -> AudioManager.STREAM_ALARM
      "notification" -> AudioManager.STREAM_NOTIFICATION
      else -> AudioManager.STREAM_MUSIC
    }
    return if (setVolume(ctx, s, percent) != null) ok() else fail("Android refused")
  }

  /** Says [text] out loud; with [volume], media volume is raised for it and put back after. */
  suspend fun speak(ctx: Context, text: String, volume: Int?): JSONObject {
    if (text.isEmpty()) return fail("nothing to say")
    val old = volume?.let { setVolume(ctx, AudioManager.STREAM_MUSIC, it) }
    val ready = CompletableDeferred<Boolean>()
    val done = CompletableDeferred<Boolean>()
    var tts: TextToSpeech? = null
    withContext(Dispatchers.Main) {
      tts = TextToSpeech(ctx.applicationContext) { status -> ready.complete(status == TextToSpeech.SUCCESS) }
    }
    val engine = tts ?: return fail("no speech")
    try {
      if (withTimeoutOrNull(10_000L) { ready.await() } != true) return fail("speech did not start")
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {}
        override fun onDone(utteranceId: String?) { done.complete(true) }
        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) { done.complete(false) }
      })
      engine.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), UUID.randomUUID().toString())
      val said = withTimeoutOrNull(60_000L) { done.await() } == true
      return if (said) ok() else fail("speech failed")
    } finally {
      withContext(Dispatchers.Main) { engine.shutdown() }
      if (old != null) try { audio(ctx)?.setStreamVolume(AudioManager.STREAM_MUSIC, old, 0) } catch (_: Exception) {}
    }
  }

  /**
   * Plays a song, artist or playlist by name ("query"), or a link ("uri"), in
   * the owner's music app, without that app's SDK. It reports ok only when it
   * saw the player's session PLAYING (or BUFFERING); anything else is
   * {ok: false, route, why} so the run log never says music played when it
   * did not (S22 2026-12-08: Spotify's play-from-search screen opened its
   * search page and played nothing, and the step said ok).
   *  1. The app's media session, if Hatch can see it (needs notification
   *     access): playFromSearch / playFromUri, the path the Assistant uses.
   *  2. Its media browser service (starts the player when it is not running;
   *     Spotify lets only its partners in).
   *  3. A screen intent: the link as ACTION_VIEW (a Spotify track, album or
   *     playlist link plays, measured on the S22), else "play from search".
   *     Started directly when Hatch is in front, else a notification to tap.
   *     Then, with notification access: wait for the app's session, ask it
   *     to play from search if it only opened, and check it plays.
   * "volume" raises media volume first and leaves it there (the song outlasts the step).
   */
  suspend fun play(ctx: Context, r: JSONObject, s: JSONObject, vars: Map<String, String>): JSONObject {
    val query = Rules.fill(s.optString("query"), vars)
    val uri = musicUri(s.optString("uri"))
    val pkg = s.optString("package").ifEmpty { lastPlayer() ?: "" }
    if (s.has("volume")) setVolume(ctx, AudioManager.STREAM_MUSIC, s.optInt("volume"))
    val extras = Bundle()
    fun go(c: MediaController) {
      if (uri.isNotEmpty()) c.transportControls.playFromUri(Uri.parse(uri), extras) else c.transportControls.playFromSearch(query, extras)
    }
    val canSee = HatchNotificationListener.hasAccess(ctx)
    // 1. A session the app already has.
    val session = sessions(ctx).firstOrNull { pkg.isEmpty() || it.packageName == pkg }
    if (session != null) {
      go(session)
      if (playing(session)) return ok("session").put("player", session.packageName)
    }
    // 2. Its media browser service (cold start).
    if (pkg.isNotEmpty()) {
      val c = browse(ctx, pkg)
      if (c != null) {
        go(c)
        if (playing(c)) return ok("browser").put("player", pkg)
      }
    }
    // 3. The link, or the play-from-search screen.
    val intent = if (uri.isNotEmpty()) Intent(Intent.ACTION_VIEW, Uri.parse(uri)) else
      Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(SearchManager.QUERY, query).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
    if (pkg.isNotEmpty()) intent.setPackage(pkg)
    if (intent.resolveActivity(ctx.packageManager) == null) {
      if (pkg.isEmpty()) return fail("no music app")
      intent.setPackage(null)
      if (intent.resolveActivity(ctx.packageManager) == null) return fail("no music app")
    }
    val player = pkg.ifEmpty { intent.resolveActivity(ctx.packageManager)?.packageName ?: "" }
    val label = appLabel(ctx, player)
    val started = startOrTap(ctx, r, intent, "Tap to play ${query.ifEmpty { "it" }}") // notify.auto.play
    // Waiting for a tap: nothing has played yet, and the notification says what to do.
    if (started.optString("route") == "tap") return started.put("player", player).put("label", label)
    if (!canSee) {
      // Hatch cannot see the player's session: it opened the app and cannot tell more.
      // A search screen usually only searches (Spotify did on the S22); a link usually plays.
      return JSONObject().put("ok", false).put("route", "opened").put("player", player).put("label", label)
        .put("why", if (uri.isNotEmpty()) "cannot confirm" else "needs notification access")
        .put("error", if (uri.isNotEmpty()) "cannot confirm it played" else "needs notification access")
    }
    // The app is up now: its session appears, and it can play from search if it only opened.
    val c = withTimeoutOrNull(OPEN_WAIT_MS) {
      var found: MediaController? = null
      while (found == null) {
        found = sessions(ctx).firstOrNull { player.isEmpty() || it.packageName == player }
        if (found == null) delay(300)
      }
      found
    }
    if (c != null) {
      // Asked even when it already plays: a search screen leaves the song from before playing.
      // (PLAYING says music plays, not which song; the session's metadata is not compared.)
      go(c)
      if (playing(c)) return ok("opened+session").put("player", c.packageName).put("label", label)
    }
    return JSONObject().put("ok", false).put("route", "opened").put("player", player).put("label", label)
      .put("why", "not playing").put("error", "did not start playing")
  }

  /** How long the player gets to come up after its screen started (Spotify played a link within 8 s on the S22). */
  private const val OPEN_WAIT_MS = 10_000L

  /**
   * A web link to the music app's own link: https://open.spotify.com/track/<id>
   * (also album, playlist, artist, episode, show; "intl-xx/" and "?si=" dropped)
   * becomes spotify:track:<id>. Anything else is kept as given.
   */
  fun musicUri(raw: String): String {
    val u = raw.trim()
    val m = Regex("^https?://open\\.spotify\\.com/(?:intl-[a-zA-Z-]+/)?(track|album|playlist|artist|episode|show)/([A-Za-z0-9]+)").find(u)
    return if (m != null) "spotify:${m.groupValues[1]}:${m.groupValues[2]}" else u
  }

  private fun appLabel(ctx: Context, pkg: String): String = try {
    if (pkg.isEmpty()) "" else ctx.packageManager.getApplicationLabel(ctx.packageManager.getApplicationInfo(pkg, 0)).toString()
  } catch (_: Exception) {
    pkg
  }

  private fun lastPlayer(): String? = HatchNotificationListener.media?.get("package") as? String

  private fun sessions(ctx: Context): List<MediaController> = try {
    val msm = ctx.getSystemService(MediaSessionManager::class.java)
    msm?.getActiveSessions(ComponentName(ctx, HatchNotificationListener::class.java)) ?: emptyList()
  } catch (e: SecurityException) {
    // No notification access.
    emptyList()
  }

  private suspend fun playing(c: MediaController): Boolean =
    withTimeoutOrNull(5_000L) {
      while (c.playbackState?.state != PlaybackState.STATE_PLAYING && c.playbackState?.state != PlaybackState.STATE_BUFFERING) delay(200)
      true
    } == true

  /** Connects to [pkg]'s MediaBrowserService (if it lets Hatch in) and returns a controller for its session. */
  private suspend fun browse(ctx: Context, pkg: String): MediaController? {
    val service = try {
      ctx.packageManager.queryIntentServices(Intent("android.media.browse.MediaBrowserService").setPackage(pkg), 0).firstOrNull()?.serviceInfo
    } catch (_: Exception) {
      null
    } ?: return null
    val got = CompletableDeferred<MediaController?>()
    var browser: MediaBrowser? = null
    withContext(Dispatchers.Main) {
      browser = MediaBrowser(ctx, ComponentName(service.packageName, service.name), object : MediaBrowser.ConnectionCallback() {
        override fun onConnected() {
          got.complete(try { browser?.sessionToken?.let { MediaController(ctx, it) } } catch (_: Exception) { null })
        }
        override fun onConnectionFailed() { got.complete(null) }
        override fun onConnectionSuspended() { got.complete(null) }
      }, null)
      browser?.connect()
    }
    val c = withTimeoutOrNull(8_000L) { got.await() }
    if (c == null) withContext(Dispatchers.Main) { try { browser?.disconnect() } catch (_: Exception) {} }
    return c
  }

  // ---- Do Not Disturb, ringer, torch ----------------------------------------------------------

  fun dnd(ctx: Context, mode: String): JSONObject {
    // Same values in NotificationManager and NotificationListenerService.
    val filter = when (mode) {
      "priority" -> NotificationManager.INTERRUPTION_FILTER_PRIORITY
      "alarms" -> NotificationManager.INTERRUPTION_FILTER_ALARMS
      "silence" -> NotificationManager.INTERRUPTION_FILTER_NONE
      else -> NotificationManager.INTERRUPTION_FILTER_ALL
    }
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return fail("no notifications")
    if (nm.isNotificationPolicyAccessGranted) {
      nm.setInterruptionFilter(filter)
      return ok("policy")
    }
    // Hatch's notification listener may ask for it without Do Not Disturb access.
    val l = HatchNotificationListener.instance ?: return fail("needs Do Not Disturb access")
    return try {
      l.requestInterruptionFilter(filter)
      ok("listener")
    } catch (e: Exception) {
      fail("needs Do Not Disturb access")
    }
  }

  fun ringer(ctx: Context, mode: String): JSONObject {
    val am = audio(ctx) ?: return fail("no audio")
    return try {
      am.ringerMode = when (mode) {
        "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
        "silent" -> AudioManager.RINGER_MODE_SILENT
        else -> AudioManager.RINGER_MODE_NORMAL
      }
      ok()
    } catch (e: SecurityException) {
      // Silent needs Do Not Disturb access on Android 7+.
      fail("needs Do Not Disturb access")
    }
  }

  fun torch(ctx: Context, on: Boolean): JSONObject {
    val cm = ctx.getSystemService(CameraManager::class.java) ?: return fail("no camera")
    return try {
      val id = cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: return fail("no torch")
      cm.setTorchMode(id, on)
      ok()
    } catch (e: Exception) {
      fail("torch busy")
    }
  }

  // ---- clock ----------------------------------------------------------------------------

  fun timer(ctx: Context, r: JSONObject, minutes: Int, label: String?): JSONObject {
    val intent = Intent(AlarmClock.ACTION_SET_TIMER)
      .putExtra(AlarmClock.EXTRA_LENGTH, minutes * 60)
      .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
    if (label != null) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
    if (intent.resolveActivity(ctx.packageManager) == null) return fail("no clock app")
    return startOrTap(ctx, r, intent, "Tap to start a $minutes min timer") // notify.auto.timer
  }

  fun alarm(ctx: Context, r: JSONObject, s: JSONObject): JSONObject {
    val parts = s.optString("at").split(":")
    val h = parts.getOrNull(0)?.toIntOrNull() ?: return fail("bad time")
    val m = parts.getOrNull(1)?.toIntOrNull() ?: return fail("bad time")
    val intent = Intent(AlarmClock.ACTION_SET_ALARM)
      .putExtra(AlarmClock.EXTRA_HOUR, h)
      .putExtra(AlarmClock.EXTRA_MINUTES, m)
      .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
    s.optString("label").takeIf { it.isNotEmpty() }?.let { intent.putExtra(AlarmClock.EXTRA_MESSAGE, it) }
    s.optJSONArray("days")?.let { a ->
      // 1 = Monday ... 7 = Sunday, to java.util.Calendar's 1 = Sunday ... 7 = Saturday.
      intent.putExtra(AlarmClock.EXTRA_DAYS, ArrayList((0 until a.length()).map { val d = a.optInt(it); if (d == 7) 1 else d + 1 }))
    }
    if (intent.resolveActivity(ctx.packageManager) == null) return fail("no clock app")
    return startOrTap(ctx, r, intent, "Tap to set an alarm for ${s.optString("at")}") // notify.auto.alarm
  }

  // ---- Claude in the background ---------------------------------------------------------------

  private fun portOpen(): Boolean = try {
    Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 500); true }
  } catch (_: Exception) {
    false
  }

  /** One request to hatchd over its socket (like Nightly.kt): sends [msg] after hello, waits for [done]. */
  private suspend fun ask(ctx: Context, msg: JSONObject, timeoutMs: Long, done: (JSONObject) -> Boolean): JSONObject? {
    try {
      withContext(Dispatchers.IO) { EngineClient.call(ctx, "start") }
    } catch (e: Exception) {
      Log.w(TAG, "could not reach the engine process", e)
      return null
    }
    if (withTimeoutOrNull(3 * 60_000L) { while (!portOpen()) delay(1000); true } != true) return null
    val answer = CompletableDeferred<JSONObject?>()
    val client = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(30, TimeUnit.SECONDS).build()
    val ws = client.newWebSocket(Request.Builder().url("ws://127.0.0.1:$PORT").build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        webSocket.send(JSONObject().put("type", "hello").put("token", Engine.token(ctx)).toString())
      }
      override fun onMessage(webSocket: WebSocket, text: String) {
        val m = try { JSONObject(text) } catch (_: Exception) { return }
        if (m.optString("type") == "hello") webSocket.send(msg.toString())
        else if (done(m)) answer.complete(m)
      }
      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { answer.complete(null) }
      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { answer.complete(null) }
    })
    val r = withTimeoutOrNull(timeoutMs) { answer.await() }
    ws.close(1000, null)
    client.dispatcher.executorService.shutdown()
    return r
  }

  /**
   * A rule's `claude` step: hatchd runs it as a background turn on [app]
   * (at most 3 a day, counted there), committed so Changes shows it. The
   * notification says what changed, with Undo.
   */
  suspend fun claude(ctx: Context, r: JSONObject, app: String, prompt: String, notes: JSONArray? = null): JSONObject {
    val requestId = "rule-${UUID.randomUUID()}"
    val msg = JSONObject().put("type", "ruleTask").put("requestId", requestId).put("appId", app).put("prompt", prompt).put("rule", r.optString("name"))
    if (notes != null) msg.put("notifications", notes)
    val m = ask(ctx, msg, 60 * 60_000L) { it.optString("type") == "ruleTaskDone" && it.optString("requestId") == requestId }
      ?: return fail("engine not reachable").also { Rules.post(ctx, r, "Claude couldn't start, Hatch's engine is off") } // notify.auto.claudeOff
    val commit = m.optString("commit")
    if (commit.isNotEmpty()) {
      val undo = PendingIntent.getBroadcast(
        ctx, Rules.notifyId(Rules.keyOf(r)) + 6,
        Intent(ctx, RuleReceiver::class.java).setAction(RuleWatchers.ACTION_UNDO).putExtra("app", app).putExtra("commit", commit),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      Rules.post(ctx, r, "${Rules.appName(app)}: ${m.optString("line", "Changed")}", buttons = listOf("Undo" to undo)) // notify.auto.claudeDone
      return ok().put("commit", commit)
    }
    val skipped = m.optString("skipped")
    if (skipped == "daily limit") Rules.post(ctx, r, "Skipped: Claude already ran 3 times today") // notify.auto.claudeLimit
    else Rules.post(ctx, r, "Claude couldn't change ${Rules.appName(app)} this time") // notify.auto.claudeFailed
    return fail(skipped.ifEmpty { m.optString("error", "failed") })
  }

  /**
   * A rule's `claude` step with "answer": Claude only reads (the new picture
   * at {path}, ...) and answers the named values; each goes into [vars] for
   * the steps after it ({title}, {start}). No app changes, so no notification:
   * the later steps say what happened. {skip: true} stops the rule's run.
   */
  suspend fun answer(ctx: Context, r: JSONObject, app: String, prompt: String, answer: JSONArray, vars: MutableMap<String, String>, notes: JSONArray? = null): JSONObject {
    val requestId = "ask-${UUID.randomUUID()}"
    val msg = JSONObject().put("type", "ruleTask").put("requestId", requestId).put("appId", app).put("prompt", prompt).put("rule", r.optString("name")).put("answer", answer)
    if (notes != null) msg.put("notifications", notes)
    val m = ask(ctx, msg, 10 * 60_000L) { it.optString("type") == "ruleTaskDone" && it.optString("requestId") == requestId }
      ?: return fail("engine not reachable").put("stop", true).also { Rules.post(ctx, r, "Claude couldn't start, Hatch's engine is off") } // notify.auto.claudeOff
    if (m.optBoolean("skip")) return ok().put("skip", true).put("stop", true)
    val got = m.optJSONObject("answer") ?: return fail(m.optString("skipped").ifEmpty { m.optString("error", "no answer") }).put("stop", true)
    for (k in got.keys()) vars[k] = got.optString(k)
    return ok().put("answered", JSONArray(got.keys().asSequence().toList()))
  }

  /** Undo on a Claude notification: the app goes back to the revision before, as a new revision. */
  suspend fun undo(ctx: Context, app: String, commit: String) {
    if (!Regex("^[0-9a-f]{7,40}$").matches(commit) || !Rules.isLocalApp(ctx, app)) return
    val requestId = "undo-${UUID.randomUUID()}"
    val msg = JSONObject().put("type", "restore").put("requestId", requestId).put("appId", app).put("commit", "$commit^")
    val m = ask(ctx, msg, 60_000L) { it.optString("type") == "restored" && it.optString("requestId") == requestId }
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    Rules.channel(nm)
    val n = android.app.Notification.Builder(ctx, Rules.CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(Rules.appName(app))
      .setContentText(if (m != null) "Undone" else "Couldn't undo, try in Changes") // notify.auto.undone, notify.auto.undoFailed
      .setAutoCancel(true)
      .setTimeoutAfter(10_000)
      .build()
    try { nm.notify(0x7AFE, n) } catch (_: SecurityException) {}
  }
}
