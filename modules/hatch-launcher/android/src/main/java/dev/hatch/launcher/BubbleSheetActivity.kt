package dev.hatch.launcher

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactHost
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference

/**
 * The real Hatch bar for an Android app, as a sheet over it ("HatchBubbleSheet",
 * app/src/bubble/BubbleSheet.tsx). Opened by the bubble (Bubble.kt) and by
 * Android's assistant gesture (ACTION_ASSIST, when the person chose Hatch as
 * their digital assistant). It runs in the home screen's React instance
 * (HomeHost), where changes to Android apps run as turns (androidTurn.ts), so
 * a change goes on after the sheet closes.
 *
 * Its own task, never in Recents, translucent (the app stays visible above
 * the sheet). Manifest entry and theme: app/plugins/withHatchLauncher.js.
 * The activity itself is Hatch's alone (not exported). ACTION_ASSIST comes through
 * an exported alias, which any app can start, so from there nothing but the
 * package is taken, it only opens the bar for the person to type into, and it
 * never swaps the app under a sheet that is already up. Other apps' windows
 * cannot lie over the sheet, or their touches do not count (onCreate).
 */
class BubbleSheetActivity : ReactActivity() {
  /** {pkg (the original), name, mode}; null: nothing to open it for. */
  private var target: Bundle? = null
  private var shown = false

  /** Started by Hatch: by the activity's own name, which is not exported. The alias has another name. */
  private fun ours(intent: Intent) = intent.component?.className == BubbleSheetActivity::class.java.name

  override fun getMainComponentName(): String = "HatchBubbleSheet"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName) {
      override fun getLaunchOptions(): Bundle = Bundle(target ?: Bundle())
      override fun getReactHost(): ReactHost? = HomeHost.get(application) ?: super.getReactHost()
    }

  private fun targetOf(intent: Intent?): Bundle? {
    if (intent == null) return null
    if (!ours(intent)) {
      if (intent.action != Intent.ACTION_ASSIST) return null
      val pkg = intent.getStringExtra(Intent.EXTRA_ASSIST_PACKAGE) ?: return null
      val t = runCatching { ApkCopies.assistTarget(this, pkg, intent.getIntExtra(Intent.EXTRA_ASSIST_UID, -1)) }.getOrNull() ?: return null
      return Bundle().apply {
        putString("pkg", t["pkg"] as? String)
        putString("name", t["name"] as? String)
        putString("mode", "type")
      }
    }
    val pkg = intent.getStringExtra(EXTRA_PKG)?.takeIf { ApkCopies.packageName.matches(it) } ?: return null
    return Bundle().apply {
      putString("pkg", pkg)
      putString("name", intent.getStringExtra(EXTRA_NAME) ?: pkg)
      putString("mode", intent.getStringExtra(EXTRA_MODE)?.takeIf { it in MODES } ?: "type")
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    target = targetOf(intent)
    super.onCreate(null)
    // "Allow and change" is answered here: no other app's window over it, and before
    // Android 12 no touch through one.
    if (Build.VERSION.SDK_INT >= 31) window.setHideOverlayWindows(true)
    window.decorView.filterTouchesWhenObscured = true
    Launcher.init(applicationContext)
    if (target == null) {
      // The assistant on Hatch home (it has its own bar) or with assist context off.
      Toast.makeText(this, getString(R.string.hatch_assist_no_app), Toast.LENGTH_SHORT).show()
      finish()
      return
    }
    current = WeakReference(this)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (!ours(intent) && shown) return
    val next = targetOf(intent) ?: return
    setIntent(intent)
    // Another app, or another way in: a fresh surface with the new props.
    if (next.getString("pkg") != target?.getString("pkg") || next.getString("mode") != target?.getString("mode")) recreate()
  }

  override fun onStart() {
    super.onStart()
    shown = true
  }

  override fun onStop() {
    shown = false
    super.onStop()
  }

  override fun onResume() {
    super.onResume()
    current = WeakReference(this)
    Bubble.hatchInFront()
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  override fun finish() {
    super.finish()
    // The sheet fades itself (JS); no window animation on top of it.
    @Suppress("DEPRECATION")
    overridePendingTransition(0, 0)
  }

  companion object {
    private const val EXTRA_PKG = "dev.hatch.bubble.PKG"
    private const val EXTRA_NAME = "dev.hatch.bubble.NAME"
    private const val EXTRA_MODE = "dev.hatch.bubble.MODE"
    /** type: the bar, typing. chat: the conversation (a change running, with Stop). bar: the bar as it is (a question). menu: hide or turn off. */
    private val MODES = setOf("type", "chat", "bar", "menu")
    private var current: WeakReference<BubbleSheetActivity>? = null

    fun open(ctx: Context, original: String, name: String, mode: String) {
      val i = Intent(ctx, BubbleSheetActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        .putExtra(EXTRA_PKG, original)
        .putExtra(EXTRA_NAME, name)
        .putExtra(EXTRA_MODE, mode)
      try {
        ctx.startActivity(i)
      } catch (e: Exception) {
        android.util.Log.w("HatchBubble", "could not open the sheet", e)
      }
    }

    /** The sheet is done (JS: the bar has nothing more to show). */
    fun close() {
      current?.get()?.let { a -> a.runOnUiThread { a.finish() } }
    }
  }
}
