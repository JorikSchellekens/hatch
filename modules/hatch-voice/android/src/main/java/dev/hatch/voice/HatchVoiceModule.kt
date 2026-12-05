package dev.hatch.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
 * (EXTRA_PREFER_OFFLINE), with partial results. Everything goes out on one
 * event channel, `onSpeech`, as {type: ready | partial | final | level | error | end}.
 * The recognizer lives on the main thread and is destroyed after every utterance.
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
  /** Bumped on every start and cancel, so callbacks of an old recognizer are dropped. */
  private var session = 0
  private var lastLevelAt = 0L

  override fun definition() = ModuleDefinition {
    Name("HatchVoice")

    Events("onSpeech")

    OnDestroy { main.post { destroyRecognizer() } }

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
      val language = opts?.get("language") as? String
      main.post { startListening(language) }
    }

    /** Stops listening and delivers what was heard as `final` (then `end`). */
    Function("stop") {
      main.post {
        try {
          recognizer?.stopListening()
        } catch (_: Exception) {
        }
      }
    }

    /** Drops this utterance: no `final`, just `end`. */
    Function("cancel") {
      main.post {
        if (recognizer != null) {
          session++
          try {
            recognizer?.cancel()
          } catch (_: Exception) {
          }
          destroyRecognizer()
          emit(mapOf("type" to "end"))
        }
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

  private fun emit(body: Map<String, Any?>) = sendEvent("onSpeech", body)

  private fun destroyRecognizer() {
    try {
      recognizer?.destroy()
    } catch (_: Exception) {
    }
    recognizer = null
  }

  private fun startListening(language: String?) {
    destroyRecognizer()
    val mySession = ++session
    val r = try {
      SpeechRecognizer.createSpeechRecognizer(context)
    } catch (e: Exception) {
      Log.w(TAG, "no recognizer", e)
      emit(mapOf("type" to "error", "code" to -1, "message" to "unavailable"))
      emit(mapOf("type" to "end"))
      return
    }
    recognizer = r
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
        emit(mapOf("type" to "error", "code" to error, "message" to errorName(error)))
        emit(mapOf("type" to "end"))
        destroyRecognizer()
      }

      override fun onResults(results: Bundle?) {
        if (!live()) return
        emit(mapOf("type" to "final", "text" to best(results)))
        emit(mapOf("type" to "end"))
        destroyRecognizer()
      }

      override fun onPartialResults(partialResults: Bundle?) {
        if (!live()) return
        val text = best(partialResults)
        if (text.isNotEmpty()) emit(mapOf("type" to "partial", "text" to text))
      }

      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
      if (!language.isNullOrBlank()) putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
    }
    try {
      r.startListening(intent)
    } catch (e: Exception) {
      Log.w(TAG, "startListening failed", e)
      emit(mapOf("type" to "error", "code" to -1, "message" to "unavailable"))
      emit(mapOf("type" to "end"))
      destroyRecognizer()
    }
  }

  private fun best(b: Bundle?): String =
    b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: ""

  companion object {
    private const val TAG = "HatchVoice"
    private const val LEVEL_EVERY_MS = 33L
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
