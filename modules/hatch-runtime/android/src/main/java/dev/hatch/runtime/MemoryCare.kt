package dev.hatch.runtime

import android.app.ActivityManager
import android.app.Application
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.drawee.backends.pipeline.Fresco

/**
 * What Hatch gives back, and when. Android says so in two ways: onTrimMemory while
 * Hatch is hidden, and ActivityManager's lowMemory, which is asked each time a Hatch
 * window comes to the front (from Android 14 nothing is told to an app on screen).
 *
 * - Hidden for [HIDDEN_MS]: every React instance collects its garbage and the image
 *   libraries let go of what is not shown. Home's pictures stay, so coming home draws at once.
 * - Memory is short: the host puts away hidden apps (app/src/runtime/putAway.ts).
 * - Android is about to end Hatch: pictures go too, and the last app left may be put away.
 *
 * The warm spare instance is Instances.watchSpare's.
 */
object MemoryCare {
  private const val TAG = "HatchMemory"
  /** Long enough that a look at another app and back costs nothing. */
  private const val HIDDEN_MS = 30_000L
  /** After an app came to the front: its own start should not count as the shortage, and is not slowed down. */
  private const val LOOK_MS = 5_000L
  private val main = Handler(Looper.getMainLooper())
  private lateinit var app: Application
  /** This object's own trim of everything in the process, not Android's. */
  private var own = false

  private val hidden = Runnable { if (!Foreground.inForeground) trim("hidden") }
  private val look = Runnable {
    if (Foreground.inForeground && lowMemory()) short(false, "low memory")
  }

  fun watch(application: Application) {
    app = application
    Foreground.onChange { visible ->
      main.removeCallbacks(hidden)
      if (!visible) {
        main.removeCallbacks(look)
        main.postDelayed(hidden, HIDDEN_MS)
      }
    }
    Foreground.onResume {
      main.removeCallbacks(look)
      main.postDelayed(look, LOOK_MS)
    }
    application.registerComponentCallbacks(object : ComponentCallbacks2 {
      @Suppress("DEPRECATION")
      override fun onTrimMemory(level: Int) {
        if (own) return
        // Before Android 14 an app on screen is told too (10, 15): it is short, but Hatch is in use.
        if (level in ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW until ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) short(false, "trim $level")
        else if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
          short(true, "trim $level")
          dropPictures()
        }
      }

      override fun onConfigurationChanged(newConfig: Configuration) {}

      @Deprecated("Deprecated in Java")
      override fun onLowMemory() {
        short(true, "onLowMemory")
        dropPictures()
      }
    })
  }

  private fun lowMemory(): Boolean {
    val info = ActivityManager.MemoryInfo()
    (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(info)
    return info.lowMemory
  }

  private fun short(all: Boolean, why: String) {
    Log.i(TAG, "short of memory: $why")
    HatchRuntimeModule.emitMemoryShort(all)
  }

  /** React Native only collects garbage from this level on; nobody sends it to a process that is merely hidden. */
  private fun trim(why: String) {
    own = true
    try {
      app.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_BACKGROUND)
    } finally {
      own = false
    }
    Log.i(TAG, "trimmed: $why")
  }

  private fun dropPictures() {
    runCatching { if (Fresco.hasBeenInitialized()) Fresco.getImagePipeline().clearMemoryCaches() }
  }
}
