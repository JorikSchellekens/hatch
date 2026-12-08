package dev.hatch.runtime

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactHost
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference

/**
 * One mini-app on screen. Every MiniAppActivity attaches a new surface
 * ("HatchMiniApp", initialProps {appId}) to the app's single shared ReactHost,
 * so all local mini-apps run in one React instance. documentLaunchMode
 * "intoExisting" plus a per-app data URI gives each app its own task in Recents.
 */
class MiniAppActivity : ReactActivity() {
  private val appId: String get() = intent?.data?.lastPathSegment ?: ""

  override fun getMainComponentName(): String = "HatchMiniApp"

  /** Apps from other people run in their own React instance (SPEC 6.4, 13). Decided once per activity. */
  private val received: Boolean by lazy { HatchPaths.isValidId(appId) && ReceivedApps.isReceived(this, appId) }

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName) {
      override fun getLaunchOptions(): Bundle = Bundle().apply {
        putString("appId", appId)
        putString("origin", if (received) "received" else "local")
        // "Change it": open with the Hatch bar already in typing mode.
        takeBarRequest(intent)?.let { putString("bar", it) }
        // Opened for something: an invite joined, a notification tap, a share (SPEC 6.6).
        takeOpen(intent)?.let { putString("open", it) }
      }

      override fun getReactHost(): ReactHost? =
        if (received) Instances.hostFor(application, appId) else super.getReactHost()
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    // RN restores nothing useful from saved state; a fresh surface is simpler and safer.
    super.onCreate(null)
    running[appId] = WeakReference(this)
    applyTaskDescription()
    // Background mode (SPEC 8): keep this app running with the screen off.
    if (BackgroundService.wantsBackground(appId)) BackgroundService.add(this, appId, title?.toString() ?: appId)
  }

  override fun onDestroy() {
    if (running[appId]?.get() === this) running.remove(appId)
    super.onDestroy()
    if (isFinishing) {
      BackgroundService.stop(this, appId)
      // "Allow once" for personal data ends with this run of the app (local apps too).
      Grants.endAppSession(appId)
      if (received) {
        Grants.endSession(Instances.RECEIVED_PREFIX + appId)
        Instances.release(appId)
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    applyTaskDescription()
    // Already open (same task): tell its Hatch bar to open for typing.
    if (!received) takeBarRequest(intent)?.let { HatchRuntimeModule.emitBarRequest(appId, it) }
    // Already open and opened for something: the app's useOpenTarget gets it.
    takeOpen(intent)?.let { HatchRuntimeModule.emitOpenTarget(appId, it) }
  }

  override fun onResume() {
    super.onResume()
    // app.json may have changed (new name, icon or colour) since the task was made.
    applyTaskDescription()
    // A usage session starts (SPEC 4.4). AppState cannot tell: all local apps and home
    // share one process, so it stays "active" when the person goes home.
    inFront.add(appId)
    if (!received) HatchRuntimeModule.emitAppVisible(appId, true)
  }

  override fun onPause() {
    inFront.remove(appId)
    if (!received) HatchRuntimeModule.emitAppVisible(appId, false)
    super.onPause()
  }

  /**
   * Name, icon and colour of this app's card in Recents. The icon is the same
   * generated icon the home grid shows (AppIcon). TaskDescription.Builder only
   * takes a bitmap Icon from API 37 (setIcon(Icon) is absent from the API
   * 33-36 SDKs); below that the bitmap constructor is the only way.
   *
   * Stock Recents (Launcher3 quickstep, Pixel) draws this icon. Samsung's
   * Recents (One UI Home) does not: it reads only the label and colours from a
   * TaskDescription and takes the icon from the task's component, so every
   * mini-app card shows Hatch's icon there. No API in one package changes
   * that; see PROGRESS.md "Recents icon on One UI".
   */
  private fun applyTaskDescription() {
    val spec = AppIcon.spec(appId, intent?.getStringExtra(EXTRA_NAME), intent?.getStringExtra(EXTRA_COLOR))
    val key = "${spec.stamp}|${AppIcon.isDark(this)}"
    if (key == appliedKey) return
    appliedKey = key
    title = spec.name
    val size = (resources.displayMetrics.density * 48).toInt().coerceAtLeast(96)
    val icon = AppIcon.render(this, spec, size)
    val primary = AppIcon.colors(spec, AppIcon.isDark(this)).first
    val desc = if (android.os.Build.VERSION.SDK_INT >= 37) builderWithIcon(spec.name, icon, primary) else null
    @Suppress("DEPRECATION")
    setTaskDescription(desc ?: ActivityManager.TaskDescription(spec.name, icon, primary))
  }

  private var appliedKey: String? = null

  /** API 37+: Builder.setIcon(Icon), by reflection so the module compiles against older SDKs. */
  private fun builderWithIcon(label: String, icon: Bitmap, primary: Int): ActivityManager.TaskDescription? = try {
    val b = ActivityManager.TaskDescription.Builder().setLabel(label).setPrimaryColor(primary)
    ActivityManager.TaskDescription.Builder::class.java
      .getMethod("setIcon", android.graphics.drawable.Icon::class.java)
      .invoke(b, android.graphics.drawable.Icon.createWithBitmap(icon))
    b.build()
  } catch (_: Exception) {
    null
  }

  companion object {
    /** Apps whose window is in front now (resumed). A window left in the background is not. */
    val inFront: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    const val EXTRA_NAME = "dev.hatch.extra.NAME"
    const val EXTRA_COLOR = "dev.hatch.extra.COLOR"
    /** "typing": open the app's Hatch bar for typing ("Change it" from the home menu). */
    const val EXTRA_BAR = "dev.hatch.extra.BAR"
    /** When the bar request was made; older than BAR_FRESH_MS means a Recents replay, ignored. */
    const val EXTRA_BAR_AT = "dev.hatch.extra.BAR_AT"
    private const val BAR_FRESH_MS = 10_000L
    /** An open target as JSON ({group?, collection?, id?, share?}): SPEC 6.6. Taken once, like the bar request. */
    const val EXTRA_OPEN = "dev.hatch.extra.OPEN"
    const val EXTRA_OPEN_AT = "dev.hatch.extra.OPEN_AT"

    fun putOpen(intent: Intent, json: String) {
      intent.putExtra(EXTRA_OPEN, json)
      intent.putExtra(EXTRA_OPEN_AT, System.currentTimeMillis())
    }

    /** The open target in [intent], once (a Recents replay later is ignored). */
    fun takeOpen(intent: Intent?): String? {
      val json = intent?.getStringExtra(EXTRA_OPEN) ?: return null
      val at = intent.getLongExtra(EXTRA_OPEN_AT, 0L)
      intent.removeExtra(EXTRA_OPEN)
      intent.removeExtra(EXTRA_OPEN_AT)
      return if (at == 0L || System.currentTimeMillis() - at in 0..BAR_FRESH_MS) json else null
    }

    /** The bar mode asked for by [intent], once: the extra is removed so it is not replayed. */
    fun takeBarRequest(intent: Intent?): String? {
      val mode = intent?.getStringExtra(EXTRA_BAR) ?: return null
      val at = intent.getLongExtra(EXTRA_BAR_AT, 0L)
      intent.removeExtra(EXTRA_BAR)
      intent.removeExtra(EXTRA_BAR_AT)
      return if (at == 0L || System.currentTimeMillis() - at in 0..BAR_FRESH_MS) mode else null
    }

    fun intentFor(context: Context, id: String, name: String?, color: String?, bar: String?): Intent =
      intentFor(context, id, name, color).apply {
        if (bar != null) {
          putExtra(EXTRA_BAR, bar)
          putExtra(EXTRA_BAR_AT, System.currentTimeMillis())
        }
      }
    val running = HashMap<String, WeakReference<MiniAppActivity>>()

    fun intentFor(context: Context, id: String, name: String?, color: String?): Intent =
      Intent(context, MiniAppActivity::class.java).apply {
        // The data URI makes each app a distinct document, so it gets its own task.
        data = Uri.parse("hatch://app/$id")
        action = Intent.ACTION_VIEW
        putExtra(EXTRA_NAME, name ?: id)
        putExtra(EXTRA_COLOR, color)
        addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
      }

    fun parseColor(hex: String?): Int = try {
      if (hex.isNullOrBlank()) Color.parseColor("#6750A4") else Color.parseColor(hex)
    } catch (_: IllegalArgumentException) {
      Color.parseColor("#6750A4")
    }
  }
}
