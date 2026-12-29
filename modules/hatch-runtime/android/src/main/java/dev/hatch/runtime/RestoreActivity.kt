package dev.hatch.runtime

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.app.Activity
import android.app.Application
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.CoreComponentFactory
import kotlin.concurrent.thread

/**
 * Carries out a restore, or taking one back, and then opens Hatch (SPEC 13, RestoreStart). Not in
 * Hatch's own start: Android ends one that takes long. Plain Android views in a process of its own:
 * no React, no engine, nothing that reads Hatch's files or needs room on the disk. When it can go
 * neither on nor back it says what is needed, and tries again by itself while it is in front.
 */
class RestoreActivity : Activity() {
  private lateinit var title: TextView
  private lateinit var busy: ProgressBar
  private lateinit var body: TextView
  private lateinit var allow: Button
  private lateinit var retry: Button
  private lateinit var home: Button
  private var asked = false

  private val tick = object : Runnable {
    override fun run() {
      if (front !== this@RestoreActivity) return
      show()
      if (needs == null || RestoreStart.again(needs, HatchPaths.allowed(this@RestoreActivity), filesDir.usableSpace)) attempt(applicationContext)
      main.postDelayed(this, EVERY_MS)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // with the screen off Android may end it halfway
    val dp = resources.displayMetrics.density
    val pad = (24 * dp).toInt()
    val gap = (16 * dp).toInt()
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(pad, pad * 3, pad, pad * 2)
    }
    fun text(size: Float) = TextView(this).apply {
      textSize = size
      setPadding(0, 0, 0, gap)
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      column.addView(this)
    }
    fun button(s: String, tap: () -> Unit) = Button(this).apply {
      text = s
      isAllCaps = false
      minHeight = (48 * dp).toInt()
      setOnClickListener { tap() }
      column.addView(this)
    }
    title = text(24f)
    body = text(16f)
    busy = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
      isIndeterminate = true
      column.addView(this)
    }
    allow = button("Allow files") { allowFiles() } // restoring.allow
    retry = button("Try again") { attempt(applicationContext) } // restoring.retry
    home = button("Choose another home app") { open(Intent(Settings.ACTION_HOME_SETTINGS), Intent(Settings.ACTION_SETTINGS)) } // restoring.home
    setContentView(ScrollView(this).apply {
      isFillViewport = true
      addView(column)
    })
    show()
  }

  override fun onStart() {
    super.onStart()
    front = this
    main.post(tick)
  }

  override fun onStop() {
    if (front === this) front = null
    main.removeCallbacks(tick)
    super.onStop()
  }

  private fun show() {
    val waits = needs
    val closed = !HatchPaths.allowed(this)
    fun View.only(on: Boolean) { visibility = if (on) View.VISIBLE else View.GONE }
    busy.only(waits == null)
    allow.only(waits != null && closed)
    retry.only(waits != null)
    home.only(waits != null)
    retry.isEnabled = !trying
    title.say(if (waits == null) "Putting your apps in place" // restoring.working.title
      else "Hatch isn't done putting your apps in place") // restoring.title
    body.say(if (waits == null) "Hatch opens by itself when it is done. With many files it can take a few minutes." // restoring.working
      else "Some of your apps and their data are in place and some are not yet. Nothing is lost.\n\n" + when { // restoring.body
        closed -> "Hatch needs access to its files to go on. Allow it below." // restoring.access
        waits == RestoreStart.NO_ROOM -> "This phone is full. Delete something, a video for example. Hatch then goes on by itself." // restoring.room
        else -> "Hatch keeps trying while this is open. If it takes long, restart the phone." // restoring.other
      })
  }

  /** Only what is new: a screen reader reads it out again each time. */
  private fun TextView.say(s: String) {
    if (text.toString() != s) text = s
  }

  /** Android 10 asks in a window of its own; when it does not any more, and later, it is in Settings. */
  private fun allowFiles() {
    val app = Uri.parse("package:$packageName")
    if (Build.VERSION.SDK_INT < 30 && !asked) {
      asked = true
      return requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
    }
    open(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, app), Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app))
  }

  private fun open(first: Intent, other: Intent) {
    for (i in listOf(first, other)) if (runCatching { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
  }

  // The work belongs to the process: turning the phone, or another app in front, starts it no second time.
  companion object {
    private const val EVERY_MS = 5_000L
    private val main = Handler(Looper.getMainLooper())
    private var front: RestoreActivity? = null
    private var trying = false
    /** What it waits for; null while the first go is at work. */
    private var needs: String? = null

    private fun attempt(context: Context) {
      if (trying) return
      trying = true
      front?.show()
      thread {
        val now = try {
          Backup.carryOut(context)
        } catch (e: Throwable) {
          Log.w("HatchBackup", "the restore could not go on", e)
          null
        }
        main.post { done(context, now) }
      }
    }

    private fun done(context: Context, now: RestoreStart.Now?) {
      trying = false
      if (now != null && Backup.carriedOut(context, now)) {
        val here = front ?: return Runtime.getRuntime().exit(0) // the person is somewhere else: Hatch opens when they come back
        Backup.open(context)
        here.finishAndRemoveTask()
        main.postDelayed({ Runtime.getRuntime().exit(0) }, 1000)
        return
      }
      needs = now?.needs ?: RestoreStart.STUCK
      front?.show()
    }

    /** Whether this is its process: MainApplication starts nothing there (app/plugins/withRestoreScreen.js). */
    @JvmStatic
    fun here() = Application.getProcessName().endsWith(":restore")

    fun intent(context: Context): Intent = Intent(context, RestoreActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }
}

/** Stands in for any of Hatch's screens, home too, and shows RestoreActivity. */
class RestoreGate : Activity() {
  override fun onResume() {
    super.onResume()
    startActivity(RestoreActivity.intent(this))
  }
}

/**
 * Makes every activity, service and receiver of Hatch (android:appComponentFactory, app/plugins/
 * withRestoreScreen.js). While a restore is to be carried out none of Hatch's own is made: each could
 * read or write what is still to move. The self-update goes on, it may bring the way out.
 */
class HatchComponents : CoreComponentFactory() {
  private fun closed(name: String) = Backup.stuck && name.startsWith("dev.hatch.") && name != "dev.hatch.engine.UpdateInstallReceiver"

  override fun instantiateActivity(cl: ClassLoader, className: String, intent: Intent?): Activity =
    if (Backup.stuck) RestoreGate() else super.instantiateActivity(cl, className, intent)

  override fun instantiateReceiver(cl: ClassLoader, className: String, intent: Intent?): BroadcastReceiver =
    if (closed(className)) NoReceiver() else super.instantiateReceiver(cl, className, intent)

  override fun instantiateService(cl: ClassLoader, className: String, intent: Intent?): Service =
    if (closed(className)) standIn(className) else super.instantiateService(cl, className, intent)

  private fun standIn(name: String): Service = when {
    name.endsWith(".HatchNotificationListener") -> NoListener()
    name.endsWith("AccessibilityService") -> NoAccessibility()
    else -> NoService()
  }

  private class NoReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {}
  }

  // These two hear nothing. Not NoService: Android lets go of a service it bound that gives it nothing,
  // until the phone restarts. These it binds again by itself when Hatch's process is new.
  private class NoListener : NotificationListenerService()

  private class NoAccessibility : AccessibilityService() {
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
  }

  private class NoService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
      stopSelf()
      return START_NOT_STICKY
    }
  }
}
