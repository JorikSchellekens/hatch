package dev.hatch.runtime

import android.app.Activity
import android.app.Application
import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.InputDevice
import android.view.MotionEvent
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.common.LifecycleState
import com.facebook.react.interfaces.fabric.ReactSurface
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Self-test (SPEC 4.4): Claude sees and tries an app without the owner.
 *
 * A private VirtualDisplay at the phone's real size and density, backed by an
 * ImageReader, shows a Presentation holding a React surface of the shared
 * instance ("HatchMiniApp" with selfTest "1"). Nothing appears on the screen;
 * an app may always use its own private display, so no permission is needed.
 * The JS side (MiniAppHost, runtime/selfTest.ts) runs the app on a scratch
 * copy of its data with side effects off and reports when it is ready, with the
 * elements a test may tap.
 *
 * Steps: picture of the start; then for each target (at most `taps`): tap its
 * centre with a real MotionEvent, wait, picture, reset (fresh mount). Pictures
 * are JPEG at half size in `dir` (shot-0.jpg, shot-1.jpg, ...), plus
 * report.json. One test at a time.
 *
 * Not verified on a device yet (2026-12-06): that the shared host renders into
 * a Presentation while no activity is resumed, and that JS timers run then.
 * If the host is not resumed this resumes it for the test (onHostResume(null))
 * and pauses it again afterwards, or as soon as one of its own screens comes back.
 *
 * Theme: the Presentation gets the mini-app window's theme (Theme.Hatch.MiniApp,
 * an AppCompat theme), the same as MiniAppActivity. Fabric creates every view of
 * this surface from the Presentation's context, and the native controls are
 * AppCompat views (Switch is a SwitchCompat, the kit Slider an AppCompatSeekBar)
 * whose thumb and track drawables come from AppCompat theme attributes. With no
 * theme given, a Presentation built on the Application context gets the platform
 * presentation theme, those drawables are null, and the first Switch or Slider
 * with a colour kills the whole process, home included (APK 219, S22 Ultra,
 * 2026-12-07). The test does not start if the theme still lacks them.
 */
object SelfTest {
  private const val TAG = "HatchSelfTest"
  private const val READY_MS = 8000L
  private const val AFTER_TAP_MS = 900L
  private const val SCALE = 0.5f
  private const val QUALITY = 80

  private val main = Handler(Looper.getMainLooper())
  @Volatile private var running: Run? = null

  private class Run(
    val appId: String,
    val testId: String,
    val dir: File,
    val maxTaps: Int,
    val deadline: Long,
    val done: (String) -> Unit,
  ) {
    var vd: VirtualDisplay? = null
    var reader: ImageReader? = null
    var thread: HandlerThread? = null
    var presentation: Presentation? = null
    var surface: ReactSurface? = null
    var host: ReactHost? = null
    var resumedByUs = false
    @Volatile var latest: Image? = null
    var onReady: ((JSONObject) -> Unit)? = null
    val events = JSONArray()
    val shots = JSONArray()
    val taps = JSONArray()
    var width = 0
    var height = 0
    var density = 1f
    var targets = JSONArray()
    var tags = JSONArray()
    var finished = false
  }

  private fun hostOf(activity: Activity) = (activity as? ReactActivity)?.reactActivityDelegate?.reactHost

  init {
    // The person comes back during a test. React Native ignores a resume while it is resumed, so the
    // screen would stay without its activity (no Modal opens, nothing it asks Android for works).
    // Paused here, just before the screen's own resume, it gets it; the test goes on with that.
    Foreground.onResume { activity ->
      val r = running
      if (r != null && r.resumedByUs && hostOf(activity) === r.host) {
        r.resumedByUs = false
        r.host?.onHostPause()
      }
    }
  }

  /** Starts a test; `done` gets the report JSON (also written to dir/report.json). Main thread or not. */
  fun run(context: Context, appId: String, dir: File, taps: Int, timeoutMs: Long, done: (String) -> Unit) {
    main.post { start(context.applicationContext as Application, appId, dir, taps, timeoutMs, done) }
  }

  /** From JS (MiniAppHost): the build settled or failed. */
  fun onReady(testId: String, json: String) {
    main.post {
      val r = running ?: return@post
      if (r.testId != testId) return@post
      val cb = r.onReady ?: return@post
      r.onReady = null
      cb(try { JSONObject(json) } catch (_: Exception) { JSONObject().put("ok", false).put("error", "bad ready report") })
    }
  }

  /** From JS: an error after the app was ready (usually a tap). */
  fun onEvent(testId: String, json: String) {
    main.post {
      val r = running ?: return@post
      if (r.testId != testId) return@post
      try {
        r.events.put(JSONObject(json).put("afterTap", r.taps.length()))
      } catch (_: Exception) {
      }
    }
  }

  private fun start(app: Application, appId: String, dir: File, maxTaps: Int, timeoutMs: Long, done: (String) -> Unit) {
    if (running != null) return done(JSONObject().put("ok", false).put("error", "another test is running").toString())
    if (!HatchPaths.isValidId(appId)) return done(JSONObject().put("ok", false).put("error", "bad app id").toString())
    if (appId in MiniAppActivity.inFront) {
      // On screen: the window's own render report covers it. A window left in the
      // background does not count (it stayed alive after going home, and every test
      // was skipped, device test build 75): the test renders its own scratch copy.
      Log.i(TAG, "test run $appId skipped: the app is on screen")
      return done(JSONObject().put("ok", false).put("skipped", "the app is on screen").toString())
    }
    val r = Run(appId, "$appId.selftest", dir, maxTaps, SystemClock.uptimeMillis() + timeoutMs, done)
    running = r
    try {
      dir.mkdirs()
      dir.listFiles()?.forEach { it.delete() }
      val host = (app as? ReactApplication)?.reactHost ?: throw IllegalStateException("no shared React host")
      r.host = host
      if (host.lifecycleState != LifecycleState.RESUMED) {
        val screen = Foreground.current()?.takeIf { hostOf(it) === host }
        host.onHostResume(screen)
        r.resumedByUs = screen == null
      }
      val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val bounds = if (android.os.Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.bounds else null
      val dm = app.resources.displayMetrics
      r.width = bounds?.width() ?: dm.widthPixels
      r.height = bounds?.height() ?: dm.heightPixels
      r.density = dm.density
      val thread = HandlerThread("hatch-selftest").also { it.start() }
      r.thread = thread
      val reader = ImageReader.newInstance(r.width, r.height, PixelFormat.RGBA_8888, 3)
      r.reader = reader
      // Keep only the newest frame; close the one before it.
      reader.setOnImageAvailableListener({ rd ->
        val img = try { rd.acquireLatestImage() } catch (_: Exception) { null } ?: return@setOnImageAvailableListener
        synchronized(r) {
          r.latest?.close()
          r.latest = img
        }
      }, Handler(thread.looper))
      val displays = app.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
      val vd = displays.createVirtualDisplay(
        "hatch-selftest", r.width, r.height, dm.densityDpi, reader.surface,
        DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY,
      ) ?: throw IllegalStateException("no virtual display")
      r.vd = vd
      val p = Presentation(app, vd.display, miniAppTheme(app))
      r.presentation = p
      missingControlStyle(p.context)?.let { throw IllegalStateException("the hidden screen has no theme for native controls ($it)") }
      Log.i(TAG, "test run $appId starting")
      val surface = host.createSurface(p.context, "HatchMiniApp", Bundle().apply {
        putString("appId", appId)
        putString("origin", "local")
        putString("selfTest", "1")
      })
      r.surface = surface
      p.setContentView(surface.view!!)
      p.show()
      r.onReady = { ready -> onFirstReady(r, ready) }
      surface.start()
      main.postDelayed({ if (running === r && r.onReady != null) finish(r, "the app did not open within ${READY_MS / 1000} s") }, READY_MS)
    } catch (e: Throwable) {
      Log.w(TAG, "self-test could not start", e)
      finish(r, "could not start: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  /** Theme.Hatch.MiniApp (app/plugins/withHatch.js), else the application's theme (AppTheme). */
  private fun miniAppTheme(app: Application): Int {
    val id = app.resources.getIdentifier("Theme.Hatch.MiniApp", "style", app.packageName)
      .takeIf { it != 0 } ?: app.resources.getIdentifier("Theme_Hatch_MiniApp", "style", app.packageName)
    return if (id != 0) id else app.applicationInfo.theme
  }

  /** The first AppCompat control style the context's theme does not resolve, or null when all do. */
  private fun missingControlStyle(ctx: Context): String? {
    val tv = TypedValue()
    for (name in listOf("switchStyle", "seekBarStyle")) {
      val attr = ctx.resources.getIdentifier(name, "attr", ctx.packageName)
      if (attr == 0 || !ctx.theme.resolveAttribute(attr, tv, true)) return name
    }
    return null
  }

  private fun onFirstReady(r: Run, ready: JSONObject) {
    if (!ready.optBoolean("ok", false)) {
      r.events.put(JSONObject().put("error", ready.optString("error", "the app failed to open")).put("afterTap", 0).put("opening", true).put("blocked", ready.optBoolean("blocked", false)))
      main.postDelayed({ shoot(r, "start"); finish(r, null) }, 300)
      return
    }
    r.targets = ready.optJSONArray("targets") ?: JSONArray()
    r.tags = ready.optJSONArray("tags") ?: JSONArray()
    main.postDelayed({
      shoot(r, "start")
      tapNext(r, 0)
    }, 400)
  }

  private fun tapNext(r: Run, i: Int) {
    if (running !== r) return
    if (i >= minOf(r.maxTaps, r.targets.length()) || SystemClock.uptimeMillis() > r.deadline) return finish(r, null)
    val t = r.targets.getJSONObject(i)
    val x = ((t.optDouble("x") + t.optDouble("w") / 2) * r.density).toFloat()
    val y = ((t.optDouble("y") + t.optDouble("h") / 2) * r.density).toFloat()
    r.taps.put(JSONObject().put("label", t.optString("label")).put("kind", t.optString("kind")).put("source", t.opt("source") ?: JSONObject.NULL).put("x", x).put("y", y))
    tap(r, x, y)
    main.postDelayed({
      if (running !== r) return@postDelayed
      shoot(r, "after tapping ${t.optString("label")}")
      if (i + 1 >= minOf(r.maxTaps, r.targets.length())) return@postDelayed finish(r, null)
      // Fresh mount from fresh scratch data before the next tap.
      r.onReady = { ready -> if (ready.optBoolean("ok", false)) main.postDelayed({ tapNext(r, i + 1) }, 300) else finish(r, null) }
      HatchRuntimeModule.emitSelfTest(r.testId, "reset")
      main.postDelayed({ if (running === r && r.onReady != null) finish(r, "the app did not reopen after a tap") }, READY_MS)
    }, AFTER_TAP_MS)
  }

  private fun tap(r: Run, x: Float, y: Float) {
    val view = r.presentation?.window?.decorView ?: return
    val down = SystemClock.uptimeMillis()
    fun send(action: Int, at: Long) {
      val ev = MotionEvent.obtain(down, at, action, x, y, 0)
      ev.source = InputDevice.SOURCE_TOUCHSCREEN
      try {
        view.dispatchTouchEvent(ev)
      } finally {
        ev.recycle()
      }
    }
    send(MotionEvent.ACTION_DOWN, down)
    main.postDelayed({ send(MotionEvent.ACTION_UP, down + 60) }, 60)
  }

  /** Writes the newest frame as shot-<n>.jpg (half size). */
  private fun shoot(r: Run, what: String) {
    val n = r.shots.length()
    val file = File(r.dir, "shot-$n.jpg")
    val bmp = synchronized(r) { r.latest?.let { toBitmap(it, r.width, r.height) } }
    if (bmp == null) {
      Log.w(TAG, "no frame for picture $n ($what)")
      r.shots.put(JSONObject().put("file", JSONObject.NULL).put("what", what).put("missing", true).put("error", "no frame from the hidden screen"))
      return
    }
    try {
      val small = Bitmap.createScaledBitmap(bmp, (r.width * SCALE).toInt().coerceAtLeast(1), (r.height * SCALE).toInt().coerceAtLeast(1), true)
      FileOutputStream(file).use { small.compress(Bitmap.CompressFormat.JPEG, QUALITY, it) }
      if (small !== bmp) small.recycle()
      r.shots.put(JSONObject().put("file", file.absolutePath).put("what", what).put("bytes", file.length()))
    } catch (e: Exception) {
      Log.w(TAG, "picture $n not written to ${file.path}", e)
      r.shots.put(JSONObject().put("file", JSONObject.NULL).put("what", what).put("error", e.message))
    } finally {
      bmp.recycle()
    }
  }

  private fun toBitmap(img: Image, w: Int, h: Int): Bitmap? = try {
    val plane = img.planes[0]
    val rowPixels = plane.rowStride / plane.pixelStride
    val full = Bitmap.createBitmap(rowPixels, h, Bitmap.Config.ARGB_8888)
    plane.buffer.rewind()
    full.copyPixelsFromBuffer(plane.buffer)
    if (rowPixels == w) full else Bitmap.createBitmap(full, 0, 0, w, h).also { full.recycle() }
  } catch (e: Exception) {
    Log.w(TAG, "frame copy failed", e)
    null
  }

  private fun finish(r: Run, error: String?) {
    if (r.finished) return
    r.finished = true
    val report = JSONObject()
      .put("ok", error == null && r.events.length() == 0)
      .put("appId", r.appId)
      .put("width", r.width)
      .put("height", r.height)
      .put("shots", r.shots)
      .put("taps", r.taps)
      .put("errors", r.events)
      .put("targets", r.targets.length())
      .put("tags", r.tags)
      .put("density", r.density.toDouble())
    if (error != null) report.put("error", error)
    try {
      r.dir.mkdirs()
      File(r.dir, "report.json").writeText(report.toString(2))
    } catch (e: Exception) {
      Log.w(TAG, "report.json not written in ${r.dir}", e)
    }
    Log.i(TAG, "test run ${r.appId}: ${r.shots.length()} pictures, ${r.taps.length()} taps, ${r.events.length()} errors${if (error != null) "; $error" else ""}")
    try { r.surface?.stop() } catch (_: Throwable) {}
    try { r.surface?.clear() } catch (_: Throwable) {}
    try { r.presentation?.dismiss() } catch (_: Throwable) {}
    try { r.vd?.release() } catch (_: Throwable) {}
    synchronized(r) {
      r.latest?.close()
      r.latest = null
    }
    try { r.reader?.close() } catch (_: Throwable) {}
    r.thread?.quitSafely()
    if (r.resumedByUs) {
      try { r.host?.onHostPause() } catch (_: Throwable) {}
    }
    running = null
    r.done(report.toString())
  }
}
