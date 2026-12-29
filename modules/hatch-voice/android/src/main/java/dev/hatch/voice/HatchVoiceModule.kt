package dev.hatch.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.Window
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.lang.reflect.Proxy

/**
 * Hold to talk (SPEC 4.0, DESIGN 5.4) and crisp haptics (DESIGN 5.7).
 *
 * Speech: Android's own SpeechRecognizer with partial results. A hold listens
 * until it ends, however long the person talks or pauses.
 *
 * No lost words (Android 13+, "feed" mode): Hatch records the mic itself, once
 * for the whole hold (AudioFeed), and each recognizer session reads that audio
 * from a pipe (EXTRA_AUDIO_SOURCE). Recognizers end a session at a pause; the
 * next session starts at once and first reads the audio that came in
 * meanwhile, so a restart loses nothing. If the recognizer does not read the
 * pipe (it ignores EXTRA_AUDIO_SOURCE), the hold falls back to "mic" mode, where
 * the recognizer uses the mic itself and restarts at pauses (words spoken during
 * a restart can be lost there); that recognizer is remembered, so later holds
 * start in mic mode.
 *
 * How a hold ends, always:
 *  - the finger lifts (ACTION_UP seen at the window) or the system cancels the
 *    touch (ACTION_CANCEL): `released` how=up / cancel;
 *  - a latched hold (started after the permission prompt) ends at the next tap
 *    anywhere: how=tap;
 *  - a held start whose finger had already lifted never opens the mic: how=up
 *    at once (a lifted finger is never a hold);
 *  - the window loses focus or the app goes to the background: how=focus /
 *    background; the safety cap (maxHoldMs, at most 10 minutes): how=cap;
 *  - JS calls stop (release) or cancel.
 * The window's touches are watched through a Window.Callback proxy that only
 * reads the action of each event and passes everything on unchanged.
 *
 * Events go out on one channel, `onSpeech`, each tagged with the hold's `id`:
 * ready | partial | segment | level | released | latched | mode | error | end.
 * `end` is always the last event of a hold. JS joins the pieces
 * (app/src/bar/transcript.ts).
 *
 * Privacy: no words are logged or stored. Audio stays in memory and is dropped
 * at the end of the hold. The log has counts and timings only.
 *
 * Restart beeps: only in mic mode, STREAM_MUSIC is muted from the first restart
 * until the hold ends (only if this module muted it). Feed mode does not mute.
 */
class HatchVoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  /** Bumped on every session start, stop cap and cancel, so callbacks of an old session are dropped. */
  private var session = 0
  private var lastLevelAt = 0L

  // One hold. Touched on the main thread only.
  private var inHold = false
  private var holdId: Any? = null
  private var holding = false
  private var finishing = false
  private var latched = false
  private var opts = Opts()
  private var sessionsThisHold = 0
  /** Errors in a row other than "nothing heard"; any words reset it. */
  private var failures = 0
  private var sawSegments = false
  private var mutedMusic = false
  private var pendingRestart: Runnable? = null
  private var stopCap: Runnable? = null
  private var stopPoll: Runnable? = null
  private var tick: Runnable? = null

  // Feed mode.
  private var feed: AudioFeed? = null
  private var sessionPipe: ParcelFileDescriptor? = null
  private var useFeed = false
  private var fellBack = false

  // Counters (one hold).
  private var holdStartAt = 0L
  private var sessionStartAt = 0L
  private var sessionReadyAt = 0L
  private var micCoveredMs = 0L
  private var micGapMs = 0L
  private var lastSessionEndAt = 0L
  private var sessionWords = 0
  private val wordsPerSession = ArrayList<Int>()

  // Touches at the window.
  private var watch: TouchWatch? = null

  private data class Opts(
    val language: String? = null,
    /** True: the finger is down now and lifting it ends the hold. False: latched (a tap ends it). */
    val held: Boolean = true,
    /** Record the mic once and feed the recognizer (Android 13+). */
    val feed: Boolean = true,
    val replayMs: Int = 300,
    val maxHoldMs: Long = MAX_HOLD_MS,
    val dictation: Boolean = true,
    /** "quality", "latency" or null: RecognizerIntent.EXTRA_ENABLE_FORMATTING (Android 13+). */
    val formatting: String? = null,
    val onDevice: Boolean = false,
  )

  override fun definition() = ModuleDefinition {
    Name("HatchVoice")

    Events("onSpeech")

    OnCreate { main.post { watchTouches() } }

    OnActivityEntersForeground { main.post { watchTouches() } }

    OnActivityEntersBackground { main.post { released("background") } }

    OnDestroy {
      main.post {
        session++
        holding = false
        inHold = false
        clearTimers()
        destroyRecognizer()
        closeFeed()
        unmuteNow()
      }
    }

    Function("isAvailable") {
      try {
        SpeechRecognizer.isRecognitionAvailable(context)
      } catch (_: Exception) {
        false
      }
    }

    Function("hasPermission") {
      context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    }

    AsyncFunction("requestPermission") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.RECORD_AUDIO)
    }

    Function("start") { o: Map<String, Any?>? ->
      val id = o?.get("id")
      val parsed = Opts(
        language = o?.get("language") as? String,
        held = o?.get("held") as? Boolean ?: true,
        feed = o?.get("feed") as? Boolean ?: true,
        replayMs = ((o?.get("replayMs") as? Number)?.toInt() ?: 300).coerceIn(0, AudioFeed.REPLAY_MAX_MS),
        maxHoldMs = ((o?.get("maxHoldMs") as? Number)?.toLong() ?: MAX_HOLD_MS).coerceIn(10_000L, MAX_HOLD_MS),
        dictation = o?.get("dictation") as? Boolean ?: true,
        formatting = o?.get("formatting") as? String,
        onDevice = o?.get("onDevice") as? Boolean ?: false,
      )
      main.post { beginHold(id, parsed) }
    }

    /** Release: stops listening, sends the last piece as `segment`, then `end` (within STOP_CAP_MS). */
    Function("stop") {
      main.post { stopHold() }
    }

    /** Drops this hold: no more pieces, just `end`. */
    Function("cancel") {
      main.post {
        if (!inHold) return@post
        dropSession()
        endHold()
      }
    }

    /**
     * The finger as the window saw it, from the MotionEvents' own times, not from when JS got to it:
     * known (false: no touch seen yet), down now, and heldMs (down to now, or down to up).
     * The bar decides tap or hold from this (app/src/bar/hold.ts pressCheck).
     */
    Function("touch") {
      val w = watch
      // The watch must be on the window shown now. Each app is its own activity, and a watch left
      // on another window reported "lifted" for a finger still down: holds became silent taps
      // (device 2026-12-07, Deep Focus). Unknown instead, and watch this window for next time.
      val current = appContext.currentActivity?.window
      val ours = current?.callback?.let { cb -> Proxy.isProxyClass(cb.javaClass) && Proxy.getInvocationHandler(cb) === w } ?: false
      if (w != null && current != null && (w.window !== current || !ours)) {
        Log.i(TAG, "touch: watch was on another window; rewatching")
        main.post { watchTouches() }
        return@Function mapOf("known" to false, "down" to false, "heldMs" to 0)
      }
      if (w == null || !w.known || w.downTime == 0L) {
        mapOf("known" to false, "down" to false, "heldMs" to 0)
      } else {
        val up = w.upTime
        val down = up == 0L && w.fingers > 0
        val end = if (down) SystemClock.uptimeMillis() else maxOf(up, w.downTime)
        mapOf("known" to true, "down" to down, "heldMs" to (end - w.downTime).toDouble())
      }
    }

    /** True when the constant exists on this phone (the haptic then plays on the UI thread). */
    Function("performHaptic") { name: String ->
      val constant = hapticConstant(name) ?: return@Function false
      main.post {
        val view = appContext.currentActivity?.window?.decorView ?: return@post
        view.performHapticFeedback(constant)
      }
      true
    }
  }

  private fun emit(body: Map<String, Any?>) = sendEvent("onSpeech", body + ("id" to holdId))

  // --- Touches at the window ---

  /** Reads each touch's action at the window and passes the call on unchanged. */
  private inner class TouchWatch(val original: Window.Callback, val window: Window) : InvocationHandler {
    @Volatile var fingers = 0
    /** False until the first ACTION_DOWN seen (installed mid-touch: unknown). */
    @Volatile var known = false
    /** The last press, from the MotionEvents' own times (uptimeMillis): when the finger went down, and when it came up (0: still down). */
    @Volatile var downTime = 0L
    @Volatile var upTime = 0L
    var downSinceStart = false

    override fun invoke(proxy: Any?, method: Method, args: Array<out Any?>?): Any? {
      try {
        when (method.name) {
          "dispatchTouchEvent" -> (args?.getOrNull(0) as? MotionEvent)?.let { onTouch(this, it) }
          "onWindowFocusChanged" -> if (args?.getOrNull(0) == false && watch === this) released("focus")
        }
      } catch (e: Exception) {
        Log.w(TAG, "touch watch", e)
      }
      return try {
        if (args == null) method.invoke(original) else method.invoke(original, *args)
      } catch (e: InvocationTargetException) {
        throw e.targetException ?: e
      }
    }
  }

  private fun watchTouches() {
    try {
      val window = appContext.currentActivity?.window ?: return
      val cb = window.callback ?: return
      if (Proxy.isProxyClass(cb.javaClass)) {
        val h = Proxy.getInvocationHandler(cb)
        if (h is TouchWatch) {
          watch = h
          return
        }
      }
      val h = TouchWatch(cb, window)
      window.callback = Proxy.newProxyInstance(Window.Callback::class.java.classLoader, arrayOf(Window.Callback::class.java), h) as Window.Callback
      watch = h
    } catch (e: Exception) {
      Log.w(TAG, "could not watch touches; release relies on the bar's gesture", e)
    }
  }

  private fun onTouch(w: TouchWatch, e: MotionEvent) {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        w.downTime = e.downTime
        w.upTime = 0L
        w.fingers = 1
        w.known = true
        if (inHold) w.downSinceStart = true
      }
      MotionEvent.ACTION_POINTER_DOWN -> w.fingers = e.pointerCount
      MotionEvent.ACTION_POINTER_UP -> w.fingers = maxOf(0, e.pointerCount - 1)
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        w.upTime = e.eventTime
        w.fingers = 0
        w.known = true
        if (!inHold || w !== watch) return
        if (latched) {
          if (w.downSinceStart) released("tap")
        } else {
          released(if (e.actionMasked == MotionEvent.ACTION_UP) "up" else "cancel")
        }
      }
    }
  }

  /** The hold ends for a reason seen here (not a JS call): JS hears why, then the last piece and `end`. */
  private fun released(how: String) {
    if (!inHold || !holding) return
    Log.i(TAG, "release seen: $how")
    emit(mapOf("type" to "released", "how" to how))
    stopHold()
  }

  // --- The hold ---

  private fun destroyRecognizer() {
    try {
      recognizer?.destroy()
    } catch (_: Exception) {
    }
    recognizer = null
  }

  private fun closePipe() {
    try {
      sessionPipe?.close()
    } catch (_: Exception) {
    }
    sessionPipe = null
  }

  private fun closeFeed() {
    closePipe()
    feed?.release()
    feed = null
  }

  /** Stops the current session without waiting for its callbacks. */
  private fun dropSession() {
    session++
    try {
      recognizer?.cancel()
    } catch (_: Exception) {
    }
  }

  private fun clearTimers() {
    for (r in listOf(pendingRestart, stopCap, stopPoll, tick)) r?.let { main.removeCallbacks(it) }
    pendingRestart = null
    stopCap = null
    stopPoll = null
    tick = null
  }

  private fun beginHold(id: Any?, o: Opts) {
    // A hold still running is dropped: its `end` goes out under its own id.
    if (inHold) {
      dropSession()
      endHold()
    }
    watchTouches()
    inHold = true
    holdId = id
    holding = true
    finishing = false
    opts = o
    latched = !o.held
    sessionsThisHold = 0
    failures = 0
    sawSegments = false
    holdStartAt = SystemClock.uptimeMillis()
    micCoveredMs = 0
    micGapMs = 0
    lastSessionEndAt = 0
    sessionWords = 0
    wordsPerSession.clear()
    fellBack = false
    watch?.downSinceStart = false
    // The finger was already up when the hold began (it lifted between JS's check and here):
    // a lifted finger never starts the mic. The hold ends at once, as a release.
    val w = watch
    if (o.held && w != null && w.known && w.fingers == 0) {
      Log.i(TAG, "finger already up at start: no mic")
      emit(mapOf("type" to "released", "how" to "up"))
      endHold()
      return
    }
    logSetup()
    useFeed = o.feed && Build.VERSION.SDK_INT >= 33 && !feedBroken()
    if (useFeed) {
      val f = AudioFeed { dbfs -> emit(mapOf("type" to "level", "dbfs" to dbfs)) }
      if (f.start()) {
        feed = f
      } else {
        useFeed = false
        Log.i(TAG, "could not open the mic for feed mode; the recognizer uses it")
      }
    }
    Log.i(TAG, "mode ${if (useFeed) "feed" else "mic"}")
    emit(mapOf("type" to "mode", "mode" to if (useFeed) "feed" else "mic"))
    scheduleTick()
    startSession()
  }

  /** Every half second while holding: the safety cap and the feed check. */
  private fun scheduleTick() {
    val r = Runnable {
      tick = null
      if (!inHold) return@Runnable
      val now = SystemClock.uptimeMillis()
      if (holding && now - holdStartAt >= opts.maxHoldMs) {
        released("cap")
        return@Runnable
      }
      val f = feed
      if (useFeed && f != null && holding && sessionStartAt > 0 && pendingRestart == null &&
        now - sessionStartAt > FEED_STALL_MS && f.fedSincePipe() < AudioFeed.PIPE_BYTES * 2
      ) {
        fallBack("the recognizer does not read Hatch's audio")
      }
      if (inHold) scheduleTick()
    }
    tick = r
    main.postDelayed(r, TICK_MS)
  }

  /** Feed mode does not work with this recognizer: let it use the mic itself, now and in later holds. */
  private fun fallBack(why: String) {
    Log.w(TAG, "$why; switching to mic mode")
    rememberFeedBroken()
    fellBack = true
    useFeed = false
    dropSession()
    destroyRecognizer()
    closeFeed()
    emit(mapOf("type" to "mode", "mode" to "mic"))
    pendingRestart?.let { main.removeCallbacks(it) }
    pendingRestart = null
    startSession()
  }

  /** The hold is ending (release, tap, cap, focus...). */
  private fun stopHold() {
    if (!inHold) return
    holding = false
    if (finishing) return
    finishing = true
    val f = feed
    if (pendingRestart != null) {
      // Between two sessions. In feed mode the audio of the gap is still here: one last session hears it.
      if (useFeed && f != null && f.pendingMs() >= MIN_TAIL_MS) {
        main.removeCallbacks(pendingRestart!!)
        pendingRestart = null
        startSession()
      } else {
        endHold()
        return
      }
    }
    val r = recognizer
    if (r == null) {
      endHold()
      return
    }
    if (useFeed && f != null) {
      // Everything recorded goes in, then end of stream; then stopListening.
      f.finishInput()
      val poll = object : Runnable {
        override fun run() {
          stopPoll = null
          if (!inHold) return
          if (f.pendingMs() > 0) {
            stopPoll = this
            main.postDelayed(this, 40)
            return
          }
          try {
            recognizer?.stopListening()
          } catch (_: Exception) {
          }
        }
      }
      stopPoll = poll
      main.post(poll)
    } else {
      try {
        r.stopListening()
      } catch (_: Exception) {
        endHold()
        return
      }
    }
    // Wait for the last piece, but not for long. JS still has that piece's partial words.
    val cap = Runnable {
      stopCap = null
      if (!inHold) return@Runnable
      Log.i(TAG, "no last result within $STOP_CAP_MS ms; sending what was heard")
      dropSession()
      endHold()
    }
    stopCap = cap
    main.postDelayed(cap, STOP_CAP_MS)
  }

  /** The last event of a hold. */
  private fun endHold() {
    clearTimers()
    destroyRecognizer()
    if (inHold) {
      closeSessionCounters()
      logCounters()
      emit(mapOf("type" to "end"))
    }
    closeFeed()
    inHold = false
    holdId = null
    holding = false
    finishing = false
    latched = false
    sessionStartAt = 0
    unmuteSoon()
  }

  private fun fail(code: Int) {
    emit(mapOf("type" to "error", "code" to code, "message" to errorName(code)))
    dropSession()
    endHold()
  }

  private fun closeSessionCounters() {
    if (sessionStartAt == 0L) return
    val now = SystemClock.uptimeMillis()
    if (sessionReadyAt > 0) micCoveredMs += now - sessionReadyAt
    lastSessionEndAt = now
    wordsPerSession.add(sessionWords)
    sessionWords = 0
    sessionStartAt = 0
    sessionReadyAt = 0
  }

  /** A session ended. Keep listening while the person holds; otherwise the hold is over. */
  private fun sessionOver(delayMs: Long = 0L, fresh: Boolean = false) {
    closeSessionCounters()
    feed?.detach()
    closePipe()
    if (!holding) {
      // Released: in feed mode, audio recorded since this session's end may still be waiting.
      val f = feed
      if (useFeed && f != null && finishing && f.pendingMs() >= MIN_TAIL_MS && sessionsThisHold < MAX_TAIL_SESSIONS) {
        startSession()
        try {
          recognizer?.stopListening()
        } catch (_: Exception) {
        }
        return
      }
      endHold()
      return
    }
    // Mic mode: later sessions in this hold would beep at every start and end.
    if (!useFeed) mute()
    if (fresh) destroyRecognizer()
    val run = Runnable {
      pendingRestart = null
      if (holding) startSession()
    }
    pendingRestart = run
    if (delayMs > 0) main.postDelayed(run, delayMs) else main.post(run)
  }

  private fun startSession() {
    val mySession = ++session
    sessionsThisHold++
    val now = SystemClock.uptimeMillis()
    sessionStartAt = now
    sessionReadyAt = 0
    sessionWords = 0
    val r = recognizer ?: try {
      val made = if (opts.onDevice && Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
        SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      } else {
        SpeechRecognizer.createSpeechRecognizer(context)
      }
      made.also { recognizer = it }
    } catch (e: Exception) {
      Log.w(TAG, "no recognizer", e)
      fail(-1)
      return
    }
    r.setRecognitionListener(object : RecognitionListener {
      private fun live() = mySession == session

      override fun onReadyForSpeech(params: Bundle?) {
        if (!live()) return
        val t = SystemClock.uptimeMillis()
        sessionReadyAt = t
        if (lastSessionEndAt > 0) micGapMs += t - lastSessionEndAt
        emit(mapOf("type" to "ready"))
      }

      override fun onBeginningOfSpeech() {}

      override fun onRmsChanged(rmsdB: Float) {
        if (!live() || useFeed) return // feed mode measures the level from its own audio
        // About 30 Hz is plenty: the wave smooths the level on the UI thread.
        val t = SystemClock.uptimeMillis()
        if (t - lastLevelAt < LEVEL_EVERY_MS) return
        lastLevelAt = t
        emit(mapOf("type" to "level", "rmsDb" to rmsdB.toDouble()))
      }

      override fun onBufferReceived(buffer: ByteArray?) {}

      override fun onEndOfSpeech() {}

      override fun onError(error: Int) {
        if (!live()) return
        val f = feed
        // Feed mode, first session, the recognizer refused or did not read the audio: use mic mode.
        if (useFeed && f != null && holding && sessionsThisHold == 1 && f.fedSincePipe() < AudioFeed.PIPE_BYTES * 2 &&
          error != SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS && error != SpeechRecognizer.ERROR_NO_MATCH &&
          error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT && error != SpeechRecognizer.ERROR_RECOGNIZER_BUSY
        ) {
          fallBack("first session in feed mode failed (${errorName(error)})")
          return
        }
        when (error) {
          // Nothing (more) heard in this piece: the words so far stay, listen on.
          SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> {
            emit(mapOf("type" to "segment", "text" to ""))
            sessionOver()
          }
          SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
          SpeechRecognizer.ERROR_AUDIO,
          ERROR_LANGUAGE_NOT_SUPPORTED,
          ERROR_LANGUAGE_UNAVAILABLE -> fail(error)
          else -> {
            // Busy, client, server, network: the piece heard so far stays; try again shortly.
            emit(mapOf("type" to "segment", "text" to ""))
            if (!holding) {
              sessionOver()
              return
            }
            failures++
            if (failures > MAX_FAILURES) {
              Log.w(TAG, "giving up after $failures errors in a row (last ${errorName(error)})")
              fail(error)
              return
            }
            Log.i(TAG, "restart after ${errorName(error)} ($failures)")
            // Busy: the same recognizer is still winding down. Anything else: a new one.
            sessionOver(RETRY_MS * failures, fresh = error != SpeechRecognizer.ERROR_RECOGNIZER_BUSY)
          }
        }
      }

      override fun onResults(results: Bundle?) {
        if (!live()) return
        // A plain session (or one that ignored segmented mode) ended at a pause.
        piece(best(results))
        sessionOver()
      }

      override fun onPartialResults(partialResults: Bundle?) {
        if (!live()) return
        val text = best(partialResults)
        if (text.isNotEmpty()) {
          failures = 0
          emit(mapOf("type" to "partial", "text" to text))
        }
      }

      override fun onSegmentResults(segmentResults: Bundle) {
        if (!live()) return
        if (!sawSegments) Log.i(TAG, "segmented session is on")
        sawSegments = true
        piece(best(segmentResults))
      }

      override fun onEndOfSegmentedSession() {
        if (!live()) return
        sessionOver()
      }

      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
      // Hints that a pause is not the end. Many recognizers ignore them; the restart covers that.
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, HOLD_MS)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, HOLD_MS)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, HOLD_MS)
      // Google's recognizer: dictation rather than a search query (an unlisted extra; others ignore it).
      if (opts.dictation) putExtra(EXTRA_DICTATION_MODE, true)
      if (Build.VERSION.SDK_INT >= 33) {
        // One session that lasts at least HOLD_MS (stop ends it sooner), results in pieces.
        putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS)
        when (opts.formatting) {
          "quality" -> putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
          "latency" -> putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_LATENCY)
        }
      }
      if (!opts.language.isNullOrBlank()) putExtra(RecognizerIntent.EXTRA_LANGUAGE, opts.language)
    }
    val f = feed
    if (useFeed && f != null && Build.VERSION.SDK_INT >= 33) {
      // The first session gets no replay (nothing came before it).
      val pipe = f.newPipe(if (sessionsThisHold > 1) opts.replayMs else 0)
      if (pipe == null) {
        fallBack("no pipe")
        return
      }
      sessionPipe = pipe
      intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, pipe)
      intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
      intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
      intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, AudioFeed.RATE)
    }
    if (sessionsThisHold > 1) Log.i(TAG, "session $sessionsThisHold in this hold")
    try {
      r.startListening(intent)
    } catch (e: Exception) {
      Log.w(TAG, "startListening failed", e)
      failures++
      if (sessionsThisHold == 1 && useFeed) {
        fallBack("startListening refused the audio source")
        return
      }
      if (sessionsThisHold == 1 || failures > MAX_FAILURES) fail(-1) else sessionOver(RETRY_MS * failures, fresh = true)
    }
  }

  private fun piece(text: String) {
    if (text.isNotEmpty()) {
      failures = 0
      sessionWords += text.split(Regex("\\s+")).count { it.isNotEmpty() }
    }
    emit(mapOf("type" to "segment", "text" to text))
  }

  /** Counts and timings only: never the words. */
  private fun logCounters() {
    val totalMs = SystemClock.uptimeMillis() - holdStartAt
    val f = feed
    val words = wordsPerSession.joinToString(",")
    if (f != null && useFeed) {
      val captured = f.capturedBytes / AudioFeed.BYTES_PER_MS
      val fed = f.fedBytes / AudioFeed.BYTES_PER_MS
      val replayed = f.replayedBytes / AudioFeed.BYTES_PER_MS
      val gap = f.droppedBytes / AudioFeed.BYTES_PER_MS + f.pendingMs()
      Log.i(TAG, "hold over: mode feed, ${totalMs} ms, captured ${captured} ms, fed to sessions ${fed} ms (replayed ${replayed} ms), gaps ${gap} ms, $sessionsThisHold session(s), segmented ${yes(sawSegments)}, words per session [$words]")
    } else {
      Log.i(TAG, "hold over: mode mic${if (fellBack) " (fell back)" else ""}, ${totalMs} ms, sessions listening ${micCoveredMs} ms, gaps between sessions ${micGapMs} ms, $sessionsThisHold session(s), segmented ${yes(sawSegments)}, words per session [$words]")
    }
  }

  private fun yes(b: Boolean) = if (b) "yes" else "no"

  private fun logSetup() {
    try {
      val service = Settings.Secure.getString(context.contentResolver, "voice_recognition_service")
      val onDevice = if (Build.VERSION.SDK_INT >= 31) SpeechRecognizer.isOnDeviceRecognitionAvailable(context) else false
      Log.i(TAG, "hold: sdk ${Build.VERSION.SDK_INT}, recognizer $service, on-device available $onDevice, held ${opts.held}, feed asked ${opts.feed}, feed known broken ${feedBroken()}")
    } catch (_: Exception) {
    }
  }

  // A recognizer that does not read EXTRA_AUDIO_SOURCE is remembered (a flag per recognizer service; no audio, no words).
  private fun prefs() = context.getSharedPreferences("hatch-voice", Context.MODE_PRIVATE)

  private fun serviceKey(): String = try {
    "feedBroken:" + (Settings.Secure.getString(context.contentResolver, "voice_recognition_service") ?: "default")
  } catch (_: Exception) {
    "feedBroken:default"
  }

  /** Remembered for FEED_RETRY_AFTER_MS, then feed mode is tried again (the recognizer may have updated). */
  private fun feedBroken(): Boolean = try {
    val at = prefs().getLong(serviceKey(), 0L)
    at > 0L && System.currentTimeMillis() - at < FEED_RETRY_AFTER_MS
  } catch (_: Exception) {
    false
  }

  private fun rememberFeedBroken() {
    try {
      prefs().edit().putLong(serviceKey(), System.currentTimeMillis()).apply()
    } catch (_: Exception) {
    }
  }

  private fun audio(): AudioManager? = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private fun mute() {
    if (mutedMusic) return
    try {
      val am = audio() ?: return
      if (am.isVolumeFixed || am.isStreamMute(AudioManager.STREAM_MUSIC)) return
      am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0)
      mutedMusic = true
    } catch (e: Exception) {
      Log.w(TAG, "could not mute the restart beep", e)
    }
  }

  /** After a short wait, so the closing beep of the last session is muted too. */
  private fun unmuteSoon() {
    if (!mutedMusic) return
    main.postDelayed({
      // A new hold took over: it unmutes when it ends.
      if (!inHold) unmuteNow()
    }, UNMUTE_AFTER_MS)
  }

  private fun unmuteNow() {
    if (!mutedMusic) return
    mutedMusic = false
    try {
      audio()?.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0)
    } catch (e: Exception) {
      Log.w(TAG, "could not unmute", e)
    }
  }

  private fun best(b: Bundle?): String =
    b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: ""

  companion object {
    private const val TAG = "HatchVoice"
    private const val LEVEL_EVERY_MS = 33L
    /** Release waits this long for the last piece, then sends what it has. */
    private const val STOP_CAP_MS = 2000L
    /** Silence and length hints (integers, per RecognizerIntent): 10 minutes, longer than any hold. */
    private const val HOLD_MS = 600_000
    /** The safety cap on a hold: the mic is never left on longer than this. */
    private const val MAX_HOLD_MS = 600_000L
    private const val RETRY_MS = 150L
    private const val MAX_FAILURES = 5
    private const val UNMUTE_AFTER_MS = 400L
    private const val TICK_MS = 500L
    /** Feed mode: a session that has read under two pipes' worth after this long is not reading. */
    private const val FEED_STALL_MS = 2000L
    /** After release, recorded audio this long or longer still gets a session. */
    private const val MIN_TAIL_MS = 250L
    private const val MAX_TAIL_SESSIONS = 200
    private const val FEED_RETRY_AFTER_MS = 3L * 24 * 60 * 60 * 1000
    private const val EXTRA_DICTATION_MODE = "android.speech.extra.DICTATION_MODE"
    // SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED / ERROR_LANGUAGE_UNAVAILABLE (API 31).
    private const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    private const val ERROR_LANGUAGE_UNAVAILABLE = 13
    private val constants = HashMap<String, Int?>()

    fun hapticConstant(name: String): Int? = synchronized(constants) {
      if (constants.containsKey(name)) return constants[name]
      val v = try {
        HapticFeedbackConstants::class.java.getField(name).getInt(null)
      } catch (_: Exception) {
        null
      }
      constants[name] = v
      v
    }

    fun errorName(code: Int): String = when (code) {
      SpeechRecognizer.ERROR_NO_MATCH -> "noMatch"
      SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "speechTimeout"
      SpeechRecognizer.ERROR_AUDIO -> "audio"
      SpeechRecognizer.ERROR_CLIENT -> "client"
      SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
      SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
      SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
      SpeechRecognizer.ERROR_SERVER -> "server"
      else -> "error$code"
    }
  }
}
