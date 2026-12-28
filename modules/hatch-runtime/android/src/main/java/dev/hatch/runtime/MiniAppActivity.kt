package dev.hatch.runtime

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactHost
import com.facebook.react.defaults.DefaultReactActivityDelegate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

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

  /** Whose things this screen may use, when it is an app from someone else (AppStores). */
  internal val receivedId: String? get() = if (received) appId else null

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
    holdFirstDraw()
    // The Recents name until applyTaskDescription has read app.json (off the main thread).
    title = intent?.getStringExtra(EXTRA_NAME) ?: appId
    applyTaskDescription()
    if (received) offerKeep()
    // Background mode (SPEC 8): keep this app running with the screen off.
    if (BackgroundService.wantsBackground(appId)) BackgroundService.add(this, appId, title?.toString() ?: appId)
  }

  /**
   * An app only being tried (design/SHARING.md): "Trying Chores" and Keep, in a row of Hatch's own
   * under the app. The app gets the space above it, so nothing of the app is covered and the app
   * cannot cover it either. While the keyboard is up the row is away and the app has the whole window.
   */
  private fun offerKeep() {
    if (ReceivedApps.trial(this, appId) == null) return
    val content = findViewById<ViewGroup>(android.R.id.content)
    val d = resources.displayMetrics.density
    fun dp(n: Int) = (n * d).toInt()
    val dark = AppIcon.isDark(this)
    val paper = if (dark) 0xFF2B2F2D.toInt() else 0xFFE9EFEC.toInt()
    val ink = if (dark) 0xFFF1F3F2.toInt() else 0xFF171D1B.toInt()
    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(paper)
    }
    fun leaveRoom(px: Int) {
      for (i in 0 until content.childCount) {
        val v = content.getChildAt(i)
        val lp = v.layoutParams as? ViewGroup.MarginLayoutParams ?: continue
        if (v === row || lp.bottomMargin == px) continue
        lp.bottomMargin = px
        v.layoutParams = lp
      }
    }
    row.addView(TextView(this).apply {
      text = Copy.trying(ReceivedApps.displayName(this@MiniAppActivity, appId))
      setTextColor(ink)
      textSize = 15f
      maxLines = 3
      ellipsize = TextUtils.TruncateAt.END
    }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(12) })
    row.addView(Button(this).apply {
      text = Copy.TRYING_KEEP
      isAllCaps = false
      textSize = 15f
      minHeight = dp(48)
      setTextColor(paper)
      background = GradientDrawable().apply {
        setColor(ink)
        cornerRadius = dp(24).toFloat()
      }
      setPadding(dp(20), 0, dp(20), 0)
      setOnClickListener {
        content.removeView(row)
        leaveRoom(0)
        Dialogs.toast(this@MiniAppActivity, Copy.receiveAdded(ReceivedApps.displayName(this@MiniAppActivity, appId)))
        keeper.launch { runCatching { SharedApps.keep(applicationContext, appId) }.onFailure { Log.w(OPEN_TAG, "keep $appId: ${it.message}") } }
      }
    })
    ViewCompat.setOnApplyWindowInsetsListener(row) { _, insets ->
      row.setPadding(dp(20), dp(6), dp(12), dp(6) + insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom)
      val typing = insets.isVisible(WindowInsetsCompat.Type.ime())
      row.visibility = if (typing) View.GONE else View.VISIBLE
      if (typing) leaveRoom(0) else leaveRoom(row.height)
      insets
    }
    // Its height follows the text size and the length of the name. Not inside the layout pass itself.
    row.addOnLayoutChangeListener { _, _, top, _, bottom, _, _, _, _ ->
      row.post { if (row.parent != null && row.visibility == View.VISIBLE) leaveRoom(bottom - top) }
    }
    content.addView(row, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    ViewCompat.requestApplyInsets(row)
  }

  // ---- open without jank -------------------------------------------------
  //
  // Opening an app, the system grows its window out of the icon (clip reveal,
  // HatchLauncherModule) while Fabric builds the app's views on this thread.
  // Drawing each step of that (an empty surface with the bar, then the app a
  // few frames later) put 5-9 late frames into every open on the S23. Instead
  // the window keeps its starting window (the app's surface colour, drawn by
  // the system) until MiniAppHost says the first screen is committed
  // (contentReady), then draws once, the same way androidx SplashScreen's
  // setKeepOnScreenCondition holds a window. HOLD_CAP_MS bounds the wait when
  // JS is slow (a cold received-app instance) or never answers; when the cap
  // releases, the open behaves as before (empty surface first). Each hold
  // logs "HatchOpen <id> held <ms> ms (content|cap)" for measuring on the phone, and
  // "<id> ready <ms> ms" when the app's first screen is there, also past the cap
  // (scripts/perf/instances.mjs).

  private var drawHeld = false
  private var readyLogged = false
  private var heldAt = 0L
  private val main = Handler(Looper.getMainLooper())
  private val releaseOnCap = Runnable { releaseFirstDraw("cap") }
  private val holdDraw = ViewTreeObserver.OnPreDrawListener { !drawHeld }

  private fun holdFirstDraw() {
    drawHeld = true
    heldAt = SystemClock.uptimeMillis()
    window.decorView.viewTreeObserver.addOnPreDrawListener(holdDraw)
    main.postDelayed(releaseOnCap, HOLD_CAP_MS)
  }

  /** MiniAppHost's first screen (the app, a crash or Getting fixed) is committed. Main thread. */
  fun contentReady() {
    isPutAway = false
    if (!readyLogged) Log.i(OPEN_TAG, "$appId ready ${SystemClock.uptimeMillis() - heldAt} ms")
    readyLogged = true
    releaseFirstDraw("content")
  }

  private fun releaseFirstDraw(why: String) {
    if (!drawHeld) return
    drawHeld = false
    main.removeCallbacks(releaseOnCap)
    val decor: View = window.decorView
    decor.viewTreeObserver.let { if (it.isAlive) it.removeOnPreDrawListener(holdDraw) }
    decor.invalidate()
    Log.i(OPEN_TAG, "$appId held ${SystemClock.uptimeMillis() - heldAt} ms ($why)")
  }

  /** The app's screen was given back while hidden: the next start waits for it, as an open does. */
  private var isPutAway = false

  fun putAway() {
    isPutAway = true
  }

  override fun onStart() {
    super.onStart()
    if (!isPutAway) return
    isPutAway = false
    // Until it draws, the system keeps its own picture of this window up.
    readyLogged = false
    if (!drawHeld) holdFirstDraw()
  }

  /** Run when this screen is gone (its old React instance can go then). */
  private var onGone: (() -> Unit)? = null

  /** The same app again, in the React instance it should have now (Instances.allowChanged). */
  fun restart(gone: () -> Unit) {
    onGone = gone
    recreate()
  }

  override fun onDestroy() {
    main.removeCallbacks(releaseOnCap)
    if (running[appId]?.get() === this) running.remove(appId)
    super.onDestroy()
    onGone?.invoke()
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
  /**
   * Reading app.json, glyph.json and icon.svg (shared storage) and drawing the
   * icon happen on [describer], not the main thread: on the main thread they ran
   * inside every open's performCreate and performResume. The result is applied
   * on the main thread if this activity is still alive and nothing newer came.
   */
  private fun applyTaskDescription() {
    val name = intent?.getStringExtra(EXTRA_NAME)
    val color = intent?.getStringExtra(EXTRA_COLOR)
    val dark = AppIcon.isDark(this)
    val size = (resources.displayMetrics.density * 48).toInt().coerceAtLeast(96)
    describer.execute {
      val spec = AppIcon.spec(appId, name, color)
      val key = "${spec.stamp}|$dark"
      // Same picture as last time (every onResume asks): nothing to draw or send.
      if (key == describedKey) return@execute
      describedKey = key
      // Each open is a new activity: reuse the picture from an earlier open of this app
      // (recipe 2 blurs the mark's shadow, a software pass on every open before).
      val iconKey = "$key|$size"
      val icon = rendered.get(iconKey) ?: AppIcon.render(applicationContext, spec, size, dark).also { rendered.put(iconKey, it) }
      val primary = AppIcon.colors(spec, dark).first
      val desc = if (android.os.Build.VERSION.SDK_INT >= 37) builderWithIcon(spec.name, icon, primary) else null
      main.post {
        if (isDestroyed) return@post
        title = spec.name
        @Suppress("DEPRECATION")
        setTaskDescription(desc ?: ActivityManager.TaskDescription(spec.name, icon, primary))
      }
    }
  }

  /** Only read and written on [describer]. Results reach the main thread in order, so the newest wins. */
  private var describedKey: String? = null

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
    /** Keep goes on when the app is closed right after the tap. */
    private val keeper = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    /** Apps whose window is in front now (resumed). A window left in the background is not. */
    val inFront: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    private const val OPEN_TAG = "HatchOpen"
    /** Upper bound on holding the first draw. A safety cap, not a measured target. */
    private const val HOLD_CAP_MS = 1000L
    /** One background thread for Recents names and icons (app.json, glyph, bitmap). */
    private val describer = Executors.newSingleThreadExecutor { r -> Thread(r, "HatchTaskDesc").apply { isDaemon = true } }
    /** Recents icons already drawn, by spec stamp, mode and size. Only used on [describer]. */
    private val rendered = android.util.LruCache<String, Bitmap>(16)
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
