package dev.hatch.launcher

import android.annotation.SuppressLint
import android.app.AppOpsManager
import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.PixelFormat
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.telecom.TelecomManager
import android.util.Log
import android.view.Gravity
import android.view.WindowInsets
import android.view.WindowManager
import java.util.concurrent.Executors

/**
 * The Hatch bubble (design/COPY_UX_AUDIT.md, gap 1 and "The Hatch bubble"):
 * Hatch's own small "Ask Hatch" bubble over the Android app on screen, in place
 * of code injected into copies. Tap opens the real Hatch bar for that app as a
 * sheet over it (BubbleSheetActivity); long-press offers to hide it for this
 * app or turn it off; drag moves it (snaps to an edge, kept per app).
 *
 * Off until the person turns it on in Hatch's settings, and it needs both special
 * permissions they grant in Android Settings: "Display over other apps" (the
 * window) and "Usage access" (which app is in front). Without Usage access it
 * stays off: it could not tell a banking app or Hatch's own home from any other
 * app, nor which app a change is for.
 *
 * The window (TYPE_APPLICATION_OVERLAY, not focusable, not touch modal) is the
 * size of the bubble only, so every touch elsewhere goes straight to the app
 * and Android 12's untrusted-touch rule never applies. When only the app's own
 * state hides it (full screen, its keyboard), the window stays, fully
 * transparent and untouchable (allowed through), to hear its insets change.
 *
 * Which app is in front: UsageStatsManager events, read every [POLL_MS] on a
 * background thread while the screen is on and unlocked and the bubble is on;
 * each read asks only for events since the last one. Hatch's own windows say
 * so at once (HomeActivity, BubbleSheetActivity), without waiting for a read.
 * Each read is timed; "HatchBubble poll" lines in logcat give the average and
 * worst cost (battery cost needs measuring on the S23).
 *
 * Calls: AudioManager's mode (phone and VoIP calls), and the dialer or in-call
 * screen in front. Full screen and the keyboard: the window's insets (status
 * bar hidden, IME shown). Whether an overlay window hears another app's
 * keyboard and status bar needs checking on the S23.
 *
 * What a change is doing comes from JS (bubble.ts in the home instance):
 * working (the ring), needs you, error, done (Done and Undo for 10 s).
 */
@SuppressLint("StaticFieldLeak")
internal object Bubble {
  private const val TAG = "HatchBubble"
  private const val PREFS = "hatch_bubble"
  private const val KEY_ON = "on"
  private const val KEY_EXPLAINED = "explained"
  private const val KEY_HIDDEN = "hidden"
  private const val SPOT = "spot:"
  private const val REFUSAL = "refusal:"
  const val POLL_MS = 1_000L
  /** Undo stays in the Done pill this long (tokens.bar.undoChipFor). */
  const val UNDO_MS = 10_000L
  /** A Done older than this is not shown when its app comes to the front later. */
  private const val DONE_FRESH_MS = 120_000L
  private const val COST_EVERY = 300

  private lateinit var app: Context
  private var started = false
  private val main = Handler(Looper.getMainLooper())
  private var thread: HandlerThread? = null
  private var worker: Handler? = null
  /** Refusal checks read whole APKs (CopyGuard): never on the poll thread. */
  private val checker = Executors.newSingleThreadExecutor { r -> Thread(r, "hatch-bubble-check").apply { isDaemon = true } }

  // ---- state (main thread) ----------------------------------------------------

  /** The app in front, as the bubble needs it. */
  private data class Front(val pkg: String, val original: String, val isCopy: Boolean, val name: String)

  private var front: Front? = null
  private var screenOn = true
  private var locked = false
  private var inCall = false
  private var immersive = false
  private var keyboard = false
  private var canDraw = false
  private var usage = false
  private var homeApps: Set<String> = emptySet()
  private var callApps: Set<String> = emptySet()
  private var lastWhy: BubbleRules.Why? = null
  /** The original whose app JS was last told is on screen (engine.appVisible). */
  private var told: String? = null

  /** What a change to an app is doing, by original package (from JS). */
  private data class Turn(val phase: BubbleView.Phase, val requestId: String?, val undo: Boolean, val at: Long)
  private val turns = HashMap<String, Turn>()

  private var view: BubbleView? = null
  private var params: WindowManager.LayoutParams? = null
  private var shownOn: String? = null
  private var look = BubbleView.Look()

  // ---- set up -----------------------------------------------------------------

  /** From Launcher.init. Cheap when the bubble is off: two receivers, nothing polled. */
  fun start(ctx: Context) {
    if (started) return
    started = true
    app = ctx.applicationContext
    val screen = object : BroadcastReceiver() {
      override fun onReceive(c: Context, i: Intent) {
        when (i.action) {
          Intent.ACTION_SCREEN_OFF -> { screenOn = false; locked = true }
          Intent.ACTION_SCREEN_ON -> { screenOn = true; locked = keyguardLocked() }
          Intent.ACTION_USER_PRESENT -> { screenOn = true; locked = false }
        }
        refreshPermissions()
      }
    }
    val f = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_USER_PRESENT)
    }
    if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(screen, f, Context.RECEIVER_NOT_EXPORTED) else app.registerReceiver(screen, f)
    if (Build.VERSION.SDK_INT >= 31) {
      runCatching {
        app.getSystemService(AudioManager::class.java)?.addOnModeChangedListener(app.mainExecutor) { mode ->
          inCall = isCallMode(mode)
          evaluate()
        }
      }
    }
    inCall = isCallMode(app.getSystemService(AudioManager::class.java)?.mode ?: AudioManager.MODE_NORMAL)
    locked = keyguardLocked()
    refreshPermissions()
  }

  private fun prefs() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun isOn() = started && prefs().getBoolean(KEY_ON, false)

  private fun keyguardLocked() = runCatching { app.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true }.getOrDefault(false)

  private fun isCallMode(mode: Int) =
    mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE ||
      (Build.VERSION.SDK_INT >= 30 && mode == AudioManager.MODE_CALL_SCREENING)

  fun hasUsageAccess(ctx: Context): Boolean {
    val ops = ctx.getSystemService(AppOpsManager::class.java) ?: return false
    return ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName) == AppOpsManager.MODE_ALLOWED
  }

  /** Back from Android Settings, the screen came on, Hatch home showed: the grants may have changed. */
  fun refreshPermissions() {
    if (!started) return
    main.post {
      canDraw = Settings.canDrawOverlays(app)
      usage = hasUsageAccess(app)
      if (isOn() && homeApps.isEmpty()) loadSystemApps()
      syncPolling()
      evaluate()
    }
  }

  /** Other home screens (and Recents, which is the home app on most phones), the dialer and in-call screens. */
  private fun loadSystemApps() {
    val pm = app.packageManager
    homeApps = runCatching {
      pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_ALL)
        .map { it.activityInfo.packageName }.filter { it != app.packageName }.toSet()
    }.getOrDefault(emptySet())
    val telecom = app.getSystemService(TelecomManager::class.java)
    callApps = (IN_CALL_SCREENS + listOfNotNull(
      runCatching { telecom?.defaultDialerPackage }.getOrNull(),
      runCatching { telecom?.systemDialerPackage }.getOrNull(),
    )).toSet()
  }

  private val IN_CALL_SCREENS = listOf("com.android.server.telecom", "com.android.incallui", "com.samsung.android.incallui", "com.google.android.dialer")

  // ---- what JS asks (Hatch's settings, the sheet, bubble.ts) ------------------------

  fun status(): Map<String, Any?> {
    if (started) {
      canDraw = Settings.canDrawOverlays(app)
      usage = hasUsageAccess(app)
    }
    val p = prefs()
    return mapOf(
      "on" to p.getBoolean(KEY_ON, false),
      "explained" to p.getBoolean(KEY_EXPLAINED, false),
      "canDraw" to canDraw,
      "usage" to usage,
      "hidden" to p.getStringSet(KEY_HIDDEN, emptySet())!!.sorted(),
      "why" to (lastWhy?.name?.lowercase()),
    )
  }

  /** Turning it on also marks the one-time explanation as read: it is shown before the switch works. */
  fun setOn(on: Boolean) {
    val edit = prefs().edit().putBoolean(KEY_ON, on)
    if (on) edit.putBoolean(KEY_EXPLAINED, true)
    edit.apply()
    Log.i(TAG, "bubble ${if (on) "on" else "off"}")
    refreshPermissions()
  }

  fun setHidden(pkg: String, hidden: Boolean) {
    if (!ApkCopies.packageName.matches(pkg)) return
    val now = prefs().getStringSet(KEY_HIDDEN, emptySet())!!.toMutableSet()
    if (hidden) now.add(pkg) else now.remove(pkg)
    prefs().edit().putStringSet(KEY_HIDDEN, now).apply()
    main.post { evaluate() }
  }

  fun showEverywhere() {
    prefs().edit().remove(KEY_HIDDEN).apply()
    main.post { evaluate() }
  }

  fun openOverlaySettings(ctx: Context): Boolean =
    open(ctx, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}"))) ||
      open(ctx, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))

  private fun open(ctx: Context, i: Intent) = try {
    ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (e: Exception) {
    false
  }

  /** The colours and words, from JS (theme and COPY.md), so the bubble follows the look. */
  fun setLook(m: Map<String, Any?>) {
    fun c(k: String, fallback: Int) = (m[k] as? String)?.let { runCatching { Color.parseColor(it) }.getOrNull() } ?: fallback
    fun s(k: String, fallback: String) = (m[k] as? String)?.takeIf { it.isNotBlank() }?.take(40) ?: fallback
    val d = BubbleView.Look()
    val l = BubbleView.Look(
      surface = c("surface", d.surface), onSurface = c("onSurface", d.onSurface), outline = c("outline", d.outline),
      primary = c("primary", d.primary), secondary = c("secondary", d.secondary), tertiary = c("tertiary", d.tertiary),
      attention = c("attention", d.attention), error = c("error", d.error),
      label = s("label", d.label), done = s("done", d.done), undo = s("undo", d.undo), working = s("working", d.working), needs = s("needs", d.needs),
    )
    main.post {
      look = l
      view?.look = l
    }
  }

  /** What a change to [original] is doing: "idle", "working", "needs", "error" or "done". */
  fun setTurn(original: String, phase: String, requestId: String?, undo: Boolean) {
    val p = when (phase) {
      "working" -> BubbleView.Phase.WORKING
      "needs" -> BubbleView.Phase.NEEDS
      "error" -> BubbleView.Phase.ERROR
      "done" -> BubbleView.Phase.DONE
      else -> BubbleView.Phase.IDLE
    }
    main.post {
      val was = turns[original]
      // The same Done again (JS re-sends its state): keep its time, so Undo's 10 s do not restart.
      if (was != null && was.phase == p && was.requestId == requestId) return@post
      if (p == BubbleView.Phase.IDLE) turns.remove(original) else turns[original] = Turn(p, requestId, undo, SystemClock.uptimeMillis())
      paint()
    }
  }

  /** One of Hatch's own windows is in front (home, the bar's sheet): the bubble goes at once. */
  fun hatchInFront() {
    if (!started) return
    main.post {
      if (front?.pkg != app.packageName) {
        front = Front(app.packageName, app.packageName, false, "Hatch")
        evaluate()
      }
    }
  }

  /** Apps were added, removed or changed (a copy installed): read the app in front again. */
  fun appsChanged() {
    if (!started) return
    val pkg = front?.pkg ?: return
    worker?.post {
      val f = resolve(pkg).also { resolved = it }
      main.post {
        front = f
        evaluate()
      }
    }
  }

  // ---- which app is in front ------------------------------------------------------

  private var since = 0L
  /** The last app read and resolved (poll thread), so an app that stays in front is not resolved again. */
  @Volatile private var resolved: Front? = null
  private var polls = 0
  private var pollNanos = 0L
  private var pollWorst = 0L

  private fun syncPolling() {
    val want = isOn() && canDraw && usage && screenOn && !locked
    if (want && thread == null) {
      val t = HandlerThread("hatch-bubble").also { it.start() }
      thread = t
      worker = Handler(t.looper).also { h ->
        h.post {
          // What is in front now: the last few minutes of events (nothing older is kept per read).
          since = System.currentTimeMillis() - 5 * 60_000L
          resolved = null
          tick.run()
        }
      }
      Log.i(TAG, "watching the app in front")
    } else if (!want && thread != null) {
      worker?.removeCallbacksAndMessages(null)
      thread?.quitSafely()
      thread = null
      worker = null
      Log.i(TAG, "stopped watching the app in front")
    }
  }

  private val tick: Runnable = object : Runnable {
    override fun run() {
      val h = worker ?: return
      val t0 = SystemClock.elapsedRealtimeNanos()
      val pkg = readFront()
      val spent = SystemClock.elapsedRealtimeNanos() - t0
      cost(spent)
      if (pkg != null) {
        val f = resolved?.takeIf { it.pkg == pkg } ?: resolve(pkg).also { resolved = it }
        // Compared on the main thread: Hatch's own windows may have changed `front` in between.
        main.post {
          if (front != f) {
            front = f
            evaluate()
          }
        }
      }
      // Below Android 12 there is no mode listener: read the call state with each poll.
      if (Build.VERSION.SDK_INT < 31) {
        val call = isCallMode(app.getSystemService(AudioManager::class.java)?.mode ?: AudioManager.MODE_NORMAL)
        if (call != inCall) main.post { inCall = call; evaluate() }
      }
      h.postDelayed(this, POLL_MS)
    }
  }

  /** The package of the last activity that came to the front since the last read, or null when nothing changed. */
  private fun readFront(): String? {
    val usm = app.getSystemService(UsageStatsManager::class.java) ?: return null
    val now = System.currentTimeMillis()
    val events = try {
      usm.queryEvents(since, now)
    } catch (e: Exception) {
      Log.w(TAG, "usage events failed", e)
      return null
    } ?: return null
    val e = UsageEvents.Event()
    var last: String? = null
    var newest = since
    while (events.hasNextEvent()) {
      if (!events.getNextEvent(e)) break
      newest = maxOf(newest, e.timeStamp)
      if (e.eventType == UsageEvents.Event.ACTIVITY_RESUMED) last = e.packageName
    }
    // The next read starts after the newest event seen (and never further back than two polls).
    since = maxOf(newest + 1, now - 2 * POLL_MS)
    return last
  }

  private fun cost(nanos: Long) {
    polls++
    pollNanos += nanos
    if (nanos > pollWorst) pollWorst = nanos
    if (polls >= COST_EVERY) {
      Log.i(TAG, "HatchBubble poll: $polls reads, avg ${pollNanos / polls / 1000} us, worst ${pollWorst / 1000} us")
      polls = 0
      pollNanos = 0
      pollWorst = 0
    }
  }

  /** On the poll thread: original, copy or not, the name. Hatch may change it: checked apart ([changeable]). */
  private fun resolve(pkg: String): Front {
    if (pkg == app.packageName) return Front(pkg, pkg, false, "Hatch")
    val copyOf = if (ApkCopies.copyName.matches(pkg)) runCatching { ApkCopies.originalOf(app, pkg) }.getOrNull() else null
    val original = copyOf ?: pkg
    val pm = app.packageManager
    val name = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(original, 0)).toString() }.getOrNull()
      ?: runCatching { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() }.getOrDefault(pkg)
    return Front(pkg, original, copyOf != null, name)
  }

  /**
   * May Hatch change this original? From a cache kept per package and version (a
   * check reads every dex of the app, which can take seconds the first time), or
   * null while a check runs; [evaluate] runs again when it is done.
   */
  private fun changeable(original: String): Boolean? {
    val updated = runCatching { app.packageManager.getPackageInfo(original, 0).lastUpdateTime }.getOrNull() ?: return false
    val kept = prefs().getString(REFUSAL + original, null)
    if (kept != null) {
      val at = kept.substringBefore('|').toLongOrNull()
      if (at == updated) return kept.substringAfter('|').isEmpty()
    }
    if (checking.add(original)) checker.execute {
      val why = runCatching { ApkCopies.refusal(app, original) }.getOrElse { it.message ?: "?" }
      prefs().edit().putString(REFUSAL + original, "$updated|${why.orEmpty()}").apply()
      main.post {
        checking.remove(original)
        evaluate()
      }
    }
    return null
  }

  private val checking = HashSet<String>()

  // ---- show or hide (main thread) ------------------------------------------------

  private fun evaluate() {
    if (!started) return
    val f = front
    val on = isOn()
    val hidden = prefs().getStringSet(KEY_HIDDEN, emptySet())!!
    val pre = BubbleRules.Input(
      on = on, canDraw = canDraw, usage = usage, screenOn = screenOn, locked = locked,
      front = f?.pkg, hatch = app.packageName, homeApps = homeApps, callApps = callApps, inCall = inCall,
      isCopy = f?.isCopy == true, changeable = true,
      hiddenHere = f != null && (f.original in hidden || f.pkg in hidden),
      immersive = immersive, keyboard = keyboard,
    )
    // Ask whether Hatch may change it only when nothing else already hides the bubble.
    val first = BubbleRules.decide(pre)
    val why = if (f != null && !f.isCopy && BubbleRules.keepsWindow(first)) BubbleRules.decide(pre.copy(changeable = changeable(f.original))) else first
    if (why != lastWhy) Log.i(TAG, "bubble: ${why.name.lowercase()} (${f?.pkg})")
    lastWhy = why
    if (BubbleRules.keepsWindow(why) && f != null) {
      attach(f)
      setShown(why == BubbleRules.Why.SHOW)
    } else {
      detach()
    }
    tellFront(if (BubbleRules.keepsWindow(why)) f?.original else null)
  }

  /** JS hears which changeable app is on screen (engine.appVisible: its ready line goes, Done is seen). */
  private fun tellFront(original: String?) {
    if (original == told) return
    told = original
    Launcher.emit("onBubbleFront", mapOf("pkg" to original))
  }

  private fun wm() = app.getSystemService(WindowManager::class.java)

  private fun attach(f: Front) {
    val v = view
    if (v != null && shownOn == f.original) return paint()
    detach()
    val created = BubbleView(app, Gestures).also { it.look = look }
    created.setOnApplyWindowInsetsListener { _, insets -> onInsets(insets); insets }
    val lp = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
      PixelFormat.TRANSLUCENT,
    ).apply {
      title = "Hatch bubble"
      if (Build.VERSION.SDK_INT >= 30) fitInsetsTypes = 0
    }
    place(lp, spotFor(f.original), created.sizePx)
    try {
      wm().addView(created, lp)
    } catch (e: Exception) {
      Log.w(TAG, "could not show the bubble", e)
      return
    }
    view = created
    params = lp
    shownOn = f.original
    paint()
  }

  private fun detach() {
    val v = view ?: return
    collapse.let { main.removeCallbacks(it) }
    runCatching { wm().removeView(v) }
    view = null
    params = null
    shownOn = null
    immersive = false
    keyboard = false
  }

  /** Shown, or kept as a fully transparent window that takes no touches (it still hears insets). */
  private fun setShown(shown: Boolean) {
    val v = view ?: return
    val lp = params ?: return
    v.live = shown
    val alpha = if (shown) 1f else 0f
    val flags = if (shown) lp.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
    else lp.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
    if (lp.alpha == alpha && lp.flags == flags) return
    lp.alpha = alpha
    lp.flags = flags
    v.importantForAccessibility = if (shown) android.view.View.IMPORTANT_FOR_ACCESSIBILITY_YES else android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    runCatching { wm().updateViewLayout(v, lp) }
  }

  @Suppress("DEPRECATION")
  private fun onInsets(insets: WindowInsets) {
    if (Build.VERSION.SDK_INT < 30) return
    val full = !insets.isVisible(WindowInsets.Type.statusBars())
    val keys = insets.isVisible(WindowInsets.Type.ime())
    if (full == immersive && keys == keyboard) return
    immersive = full
    keyboard = keys
    main.post { evaluate() }
  }

  /** The change's state on the view; Done collapses after Undo's time. */
  private val collapse = Runnable { paint() }

  private fun paint() {
    val v = view ?: return
    val original = shownOn ?: return
    val t = turns[original]
    val now = SystemClock.uptimeMillis()
    main.removeCallbacks(collapse)
    when {
      t == null -> v.setPhase(BubbleView.Phase.IDLE)
      t.phase == BubbleView.Phase.DONE -> {
        val left = if (v.phase == BubbleView.Phase.DONE) v.doneLeft() else if (now - t.at < DONE_FRESH_MS) UNDO_MS else 0L
        if (left > 0) {
          if (v.phase != BubbleView.Phase.DONE) v.setPhase(BubbleView.Phase.DONE, t.undo, UNDO_MS)
          main.postDelayed(collapse, left + 16)
        } else {
          turns.remove(original)
          v.setPhase(BubbleView.Phase.IDLE)
        }
      }
      else -> v.setPhase(t.phase)
    }
    // Wider for Done: keep the edge it sits on.
    params?.let { lp -> runCatching { wm().updateViewLayout(v, lp) } }
  }

  // ---- where it sits -------------------------------------------------------------

  private fun spotFor(original: String): BubbleRules.Spot =
    BubbleRules.parseSpot(prefs().getString(SPOT + original, null)) ?: BubbleRules.DEFAULT_SPOT

  private data class Screen(val w: Int, val h: Int, val minTop: Int, val maxTop: Int, val margin: Int)

  private fun screen(size: Int): Screen {
    val d = app.resources.displayMetrics.density
    var w = app.resources.displayMetrics.widthPixels
    var h = app.resources.displayMetrics.heightPixels
    var top = (32 * d).toInt()
    var bottom = (48 * d).toInt()
    if (Build.VERSION.SDK_INT >= 30) {
      val m = wm().currentWindowMetrics
      w = m.bounds.width()
      h = m.bounds.height()
      val bars = m.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      top = bars.top
      bottom = bars.bottom
    }
    // Clear of the status bar, and 16 dp above the gesture handle (the resting line's spot).
    return Screen(w, h, top + (8 * d).toInt(), h - bottom - (16 * d).toInt() - size, (4 * d).toInt())
  }

  private fun place(lp: WindowManager.LayoutParams, spot: BubbleRules.Spot, size: Int) {
    val s = screen(size)
    lp.gravity = Gravity.TOP or (if (spot.right) Gravity.RIGHT else Gravity.LEFT)
    lp.x = s.margin
    lp.y = BubbleRules.topPx(spot, s.h, s.minTop, s.maxTop)
  }

  private var dragFrom = IntArray(2)

  private object Gestures : BubbleView.Listener {
    override fun onTap() = Bubble.tap()
    override fun onUndo() = Bubble.undo()
    override fun onLongPress() = Bubble.openSheet("menu")
    override fun onDragStart() = Bubble.dragStart()
    override fun onDrag(dx: Float, dy: Float) = Bubble.drag(dx, dy)
    override fun onDragEnd() = Bubble.dragEnd()
  }

  private fun dragStart() {
    val v = view ?: return
    val lp = params ?: return
    val loc = IntArray(2)
    v.getLocationOnScreen(loc)
    // Drag in absolute left and top terms, whichever edge it was on.
    lp.gravity = Gravity.TOP or Gravity.LEFT
    lp.x = loc[0]
    dragFrom = intArrayOf(loc[0], lp.y)
    runCatching { wm().updateViewLayout(v, lp) }
  }

  private fun drag(dx: Float, dy: Float) {
    val v = view ?: return
    val lp = params ?: return
    lp.x = (dragFrom[0] + dx).toInt()
    lp.y = (dragFrom[1] + dy).toInt()
    runCatching { wm().updateViewLayout(v, lp) }
  }

  /** Snaps to the nearer edge and remembers the spot for this app (its copy shares it). */
  private fun dragEnd() {
    val v = view ?: return
    val lp = params ?: return
    val original = shownOn ?: return
    val s = screen(v.sizePx)
    val spot = BubbleRules.snap(lp.x + v.width / 2f, lp.y.toFloat(), s.w, s.h, s.minTop, s.maxTop)
    prefs().edit().putString(SPOT + original, spot.encode()).apply()
    place(lp, spot, v.sizePx)
    runCatching { wm().updateViewLayout(v, lp) }
  }

  // ---- taps --------------------------------------------------------------------

  private fun tap() {
    val original = shownOn ?: return
    val t = turns[original]
    val mode = when (t?.phase) {
      // Working: the live turn with Stop; a question: the bar asks it.
      BubbleView.Phase.WORKING -> "chat"
      BubbleView.Phase.NEEDS -> "bar"
      BubbleView.Phase.DONE -> "chat"
      else -> "type"
    }
    if (t?.phase == BubbleView.Phase.ERROR || t?.phase == BubbleView.Phase.DONE) {
      turns.remove(original)
      paint()
    }
    openSheet(mode)
  }

  private fun undo() {
    val original = shownOn ?: return
    val t = turns[original] ?: return
    if (t.phase != BubbleView.Phase.DONE || t.requestId == null) return
    turns.remove(original)
    paint()
    Launcher.emit("onBubbleUndo", mapOf("requestId" to t.requestId, "pkg" to original))
  }

  private fun openSheet(mode: String) {
    val f = front ?: return
    if (f.pkg == app.packageName) return
    BubbleSheetActivity.open(app, f.original, f.name, mode)
  }
}
