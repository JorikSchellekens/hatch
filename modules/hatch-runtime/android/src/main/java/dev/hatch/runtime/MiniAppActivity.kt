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

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName) {
      override fun getLaunchOptions(): Bundle = Bundle().apply { putString("appId", appId) }
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    // RN restores nothing useful from saved state; a fresh surface is simpler and safer.
    super.onCreate(null)
    running[appId] = WeakReference(this)
    applyTaskDescription()
  }

  override fun onDestroy() {
    if (running[appId]?.get() === this) running.remove(appId)
    super.onDestroy()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    applyTaskDescription()
  }

  override fun onResume() {
    super.onResume()
    // app.json may have changed (new name, icon or colour) since the task was made.
    applyTaskDescription()
  }

  /**
   * Name, icon and colour of this app's card in Recents. The icon is the same
   * generated icon the home grid shows (AppIcon). TaskDescription.Builder only
   * takes a bitmap Icon from API 37 (setIcon(Icon) is absent from the API
   * 33-36 SDKs); below that the bitmap constructor is the only way.
   */
  private fun applyTaskDescription() {
    val spec = AppIcon.spec(appId, intent?.getStringExtra(EXTRA_NAME), intent?.getStringExtra(EXTRA_COLOR))
    val key = "${spec.name}|${spec.icon}|${spec.color}|${AppIcon.isDark(this)}"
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
    const val EXTRA_NAME = "dev.hatch.extra.NAME"
    const val EXTRA_COLOR = "dev.hatch.extra.COLOR"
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
