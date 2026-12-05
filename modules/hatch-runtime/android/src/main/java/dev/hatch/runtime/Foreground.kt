package dev.hatch.runtime

import android.app.Activity
import android.app.Application
import android.os.Bundle
import java.lang.ref.WeakReference

/**
 * Which Hatch activity is on screen, for native dialogs (permission asks,
 * receive prompts, the send sheet) and for the share receiver, which only
 * listens while Hatch is in the foreground. Registered once at process start
 * (HatchRuntimePackage application listener).
 */
object Foreground {
  private var app: Application? = null
  private var resumed: WeakReference<Activity>? = null
  private var started = 0
  private val listeners = mutableListOf<(Boolean) -> Unit>()
  private val resumeListeners = mutableListOf<(Activity) -> Unit>()

  val application: Application? get() = app

  @Synchronized
  fun init(application: Application) {
    if (app != null) return
    app = application
    application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        started += 1
        if (started == 1) notifyChange(true)
      }

      override fun onActivityStopped(activity: Activity) {
        started = (started - 1).coerceAtLeast(0)
        if (started == 0) notifyChange(false)
      }

      override fun onActivityResumed(activity: Activity) {
        resumed = WeakReference(activity)
        val copy = synchronized(resumeListeners) { resumeListeners.toList() }
        copy.forEach { runCatching { it(activity) } }
      }

      override fun onActivityPaused(activity: Activity) {
        if (resumed?.get() === activity) resumed = null
      }

      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
      override fun onActivityDestroyed(activity: Activity) {}
    })
  }

  /** The resumed activity, or null when Hatch is in the background. */
  fun current(): Activity? = resumed?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }

  val inForeground: Boolean get() = started > 0

  fun onChange(fn: (Boolean) -> Unit) {
    synchronized(listeners) { listeners.add(fn) }
  }

  fun onResume(fn: (Activity) -> Unit) {
    synchronized(resumeListeners) { resumeListeners.add(fn) }
  }

  private fun notifyChange(foreground: Boolean) {
    val copy = synchronized(listeners) { listeners.toList() }
    copy.forEach { runCatching { it(foreground) } }
  }
}
