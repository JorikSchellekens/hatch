package dev.hatch.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import android.view.HapticFeedbackConstants
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Hold to talk (SPEC 4.0, DESIGN 5.4) and crisp haptics (DESIGN 5.7).
 *
 * Speech: Android's own SpeechRecognizer, preferring the on-device model
 * (EXTRA_PREFER_OFFLINE), with partial results. A hold listens until release,
 * however long the person talks or pauses:
 *  - Android 13+: one segmented session (EXTRA_SEGMENTED_SESSION). Each piece
 *    arrives in onSegmentResults; the session ends with onEndOfSegmentedSession.
 *  - Any version, and recognizers that ignore segmented mode: a plain session
 *    ends at the first pause (onResults, or ERROR_SPEECH_TIMEOUT / ERROR_NO_MATCH).
 *    While the hold lasts, a new session starts at once.
 * Only `stop` (release) or `cancel` ends the hold.
 *
 * Events go out on one channel, `onSpeech`, each tagged with the hold's `id`:
 * {type: ready | partial | segment | level | error | end}. `partial` is the
 * piece being heard now, `segment` a finished piece (empty text: nothing heard
 * in that piece). `error` is sent only when the hold cannot go on. `end` is
 * always the last event of a hold. JS joins the pieces (app/src/bar/transcript.ts).
 *
 * Restart beeps: the first time a session ends while held, the media stream is
 * muted until the hold ends, so later restarts do not beep. That the
 * recognizer's beep plays on STREAM_MUSIC is an assumption: needs checking on
 * the S22 Ultra. Only a stream this module muted is unmuted again.
 *
 * Haptics: View.performHapticFeedback with a HapticFeedbackConstants field
 * looked up by name, so newer constants (GESTURE_START, SEGMENT_TICK, CONFIRM,
 * REJECT) work where the phone has them. It respects the system setting.
 */
class HatchVoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  /** Bumped on every session start, stop cap and cancel, so callbacks of an old session are dropped. */
  private var session = 0
  private var lastLevelAt = 0L

  // One hold (press to release). Touched on the main thread only.
  private var inHold = false
  private var holdId: Any? = null
  private var holding = false
  private var finishing = false
  private var language: String? = null
  private var sessionsThisHold = 0
  /** Errors in a row other than "nothing heard"; any words reset it. */
  private var failures = 0
  private var sawSegments = false
  private var mutedMusic = false
  private var pendingRestart: Runnable? = null
  private var stopCap: Runnable? = null

  override fun definition() = ModuleDefinition {
    Name("HatchVoice")

    Events("onSpeech")

    OnDestroy {
      main.post {
        session++
        holding = false
        inHold = false
        clearTimers()
        destroyRecognizer()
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

    Function("start") { opts: Map<String, Any?>? ->
      val lang = opts?.get("language") as? String
      val id = opts?.get("id")
      main.post { beginHold(id, lang) }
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

  private fun destroyRecognizer() {
    try {
      recognizer?.destroy()
    } catch (_: Exception) {
    }
    recognizer = null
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
    pendingRestart?.let { main.removeCallbacks(it) }
    pendingRestart = null
    stopCap?.let { main.removeCallbacks(it) }
    stopCap = null
  }

  private fun beginHold(id: Any?, lang: String?) {
    // A hold still running is dropped: its `end` goes out under its own id.
    if (inHold) {
      dropSession()
      endHold()
    }
    inHold = true
    holdId = id
    holding = true
    finishing = false
    language = lang
    sessionsThisHold = 0
    failures = 0
    sawSegments = false
    logSetup()
    startSession()
  }

  /** The person let go. */
  private fun stopHold() {
    if (!inHold) return
    holding = false
    if (finishing) return
    finishing = true
    if (pendingRestart != null) {
      // Between two sessions: nothing is listening, so nothing more can come.
      endHold()
      return
    }
    val r = recognizer
    if (r == null) {
      endHold()
      return
    }
    try {
      r.stopListening()
    } catch (_: Exception) {
      endHold()
      return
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
      Log.i(TAG, "hold over: $sessionsThisHold session(s), segmented ${if (sawSegments) "yes" else "no"}")
      emit(mapOf("type" to "end"))
    }
    inHold = false
    holdId = null
    holding = false
    finishing = false
    unmuteSoon()
  }

  private fun fail(code: Int) {
    emit(mapOf("type" to "error", "code" to code, "message" to errorName(code)))
    dropSession()
    endHold()
  }

  /** A session ended. Keep listening while the person holds; otherwise the hold is over. */
  private fun sessionOver(delayMs: Long = 0L, fresh: Boolean = false) {
    if (!holding) {
      endHold()
      return
    }
    // Later sessions in this hold would beep at every start and end.
    mute()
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
    val r = recognizer ?: try {
      SpeechRecognizer.createSpeechRecognizer(context).also { recognizer = it }
    } catch (e: Exception) {
      Log.w(TAG, "no recognizer", e)
      fail(-1)
      return
    }
    r.setRecognitionListener(object : RecognitionListener {
      private fun live() = mySession == session

      override fun onReadyForSpeech(params: Bundle?) {
        if (live()) emit(mapOf("type" to "ready"))
      }

      override fun onBeginningOfSpeech() {}

      override fun onRmsChanged(rmsdB: Float) {
        if (!live()) return
        // About 30 Hz is plenty: the wave smooths the level on the UI thread.
        val now = SystemClock.uptimeMillis()
        if (now - lastLevelAt < LEVEL_EVERY_MS) return
        lastLevelAt = now
        emit(mapOf("type" to "level", "rmsDb" to rmsdB.toDouble()))
      }

      override fun onBufferReceived(buffer: ByteArray?) {}

      override fun onEndOfSpeech() {}

      override fun onError(error: Int) {
        if (!live()) return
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
              endHold()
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
      if (Build.VERSION.SDK_INT >= 33) {
        // One session that lasts at least HOLD_MS (stopListening ends it sooner), results in pieces.
        putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS)
      }
      if (!language.isNullOrBlank()) putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
    }
    if (sessionsThisHold > 1) Log.i(TAG, "session $sessionsThisHold in this hold")
    try {
      r.startListening(intent)
    } catch (e: Exception) {
      Log.w(TAG, "startListening failed", e)
      failures++
      if (sessionsThisHold == 1 || failures > MAX_FAILURES) fail(-1) else sessionOver(RETRY_MS * failures, fresh = true)
    }
  }

  private fun piece(text: String) {
    if (text.isNotEmpty()) failures = 0
    emit(mapOf("type" to "segment", "text" to text))
  }

  private fun logSetup() {
    try {
      val service = Settings.Secure.getString(context.contentResolver, "voice_recognition_service")
      val onDevice = if (Build.VERSION.SDK_INT >= 31) SpeechRecognizer.isOnDeviceRecognitionAvailable(context) else false
      Log.i(TAG, "hold: sdk ${Build.VERSION.SDK_INT}, recognizer $service, on-device available $onDevice")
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
    private const val STOP_CAP_MS = 1500L
    /** Silence and length hints (integers, per RecognizerIntent): 10 minutes, longer than any hold. */
    private const val HOLD_MS = 600_000
    private const val RETRY_MS = 150L
    private const val MAX_FAILURES = 5
    private const val UNMUTE_AFTER_MS = 400L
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
