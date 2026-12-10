package dev.hatch.launcher

import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactHost
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicReference

/**
 * The HOME activity (SPEC 3, 9). It shows the "HatchHome" surface, which runs
 * in the home screen's own React instance (HomeHost) and loads the `home`
 * mini-app. Manifest entry and theme (windowShowWallpaper, transparent
 * background) come from app/plugins/withHatchLauncher.js.
 *
 * - Home pressed while here: emits `home:pressed` (onHomePressed).
 * - Back never leaves home: JS handles it first (BackHandler); anything left
 *   over emits onHomeBack and is swallowed.
 * - Config changes (uiMode, palette, orientation, density) are declared in the
 *   manifest, so the activity is never recreated; they go to JS as
 *   onColorsChanged.
 */
class HomeActivity : ReactActivity() {
  private val pendingAssist = AtomicReference<Map<String, Any?>?>()

  fun takeAppCopyAssist(): Map<String, Any?>? = pendingAssist.getAndSet(null)

  /**
   * Two ways in, both exported (withHatchLauncher.js):
   * - ACTION_ASSIST: Hatch as the phone's digital assistant, over any app.
   *   Android may omit the package if assist context is off.
   * - dev.hatch.action.EDIT_COPY: the "Ask Hatch" tab inside a copy
   *   (ApkCopyHook), with the copy's package.
   * Any app can start either one, so both only open the edit screen for the
   * person to review and type into; nothing is changed until they ask.
   */
  private fun appCopyAssist(intent: Intent?) {
    val action = intent?.action
    if (action != Intent.ACTION_ASSIST && action != ApkCopyHook.ACTION) return
    val target = runCatching {
      if (action == ApkCopyHook.ACTION) {
        val pkg = intent.getStringExtra(ApkCopyHook.EXTRA_PACKAGE) ?: return@runCatching null
        if (!ApkCopies.copyName.matches(pkg)) return@runCatching null
        ApkCopies.assistTarget(this, pkg, -1)
      } else {
        val pkg = intent.getStringExtra(Intent.EXTRA_ASSIST_PACKAGE) ?: return@runCatching null
        ApkCopies.assistTarget(this, pkg, intent.getIntExtra(Intent.EXTRA_ASSIST_UID, -1))
      }
    }.getOrNull()
    pendingAssist.set(target ?: emptyMap())
    Launcher.emit("onAppCopyAssist", emptyMap())
  }

  override fun getMainComponentName(): String = "HatchHome"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName) {
      override fun getReactHost(): ReactHost? = HomeHost.get(application) ?: super.getReactHost()
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Nothing worth restoring: the home surface rebuilds itself from layout.json.
    super.onCreate(null)
    current = WeakReference(this)
    Launcher.init(applicationContext)
    appCopyAssist(intent)
  }

  override fun onStart() {
    super.onStart()
    Widgets.startListening(this)
  }

  override fun onStop() {
    Widgets.stopListening()
    super.onStop()
  }

  override fun onResume() {
    super.onResume()
    inFront = true
    current = WeakReference(this)
    Launcher.emit("onHomeShown", mapOf("t" to System.currentTimeMillis()))
  }

  override fun onPause() {
    // Home left the front (an app opened over it, or another app): the engine's
    // "working away" notifications use this (hatchd appStatus.mjs).
    inFront = false
    Launcher.emit("onHomeHidden", mapOf("t" to System.currentTimeMillis()))
    super.onPause()
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  override fun onNewIntent(intent: Intent) {
    // Launcher3's test: focused and not just brought to front means "already on home".
    val alreadyOnHome = hasWindowFocus() && (intent.flags and Intent.FLAG_ACTIVITY_BROUGHT_TO_FRONT) == 0
    super.onNewIntent(intent)
    setIntent(intent)
    appCopyAssist(intent)
    if (Intent.ACTION_MAIN == intent.action && intent.hasCategory(Intent.CATEGORY_HOME)) {
      Launcher.emit("onHomePressed", mapOf("alreadyOnHome" to alreadyOnHome))
    }
  }

  /** Reached only when JS did not handle Back. Home never finishes. */
  override fun invokeDefaultOnBackPressed() {
    Launcher.emit("onHomeBack", mapOf("t" to System.currentTimeMillis()))
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    Launcher.emitColors(this)
    Widgets.onConfigurationChanged()
  }

  companion object {
    var current: WeakReference<HomeActivity>? = null
    /** Resumed: an app copy's installer screen may open over it (ApkCopyInstallReceiver). */
    @Volatile var inFront = false
  }
}
