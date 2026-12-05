package dev.hatch.runtime

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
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
    object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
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

  private fun applyTaskDescription() {
    val name = intent?.getStringExtra(EXTRA_NAME) ?: appId
    val color = parseColor(intent?.getStringExtra(EXTRA_COLOR))
    title = name
    val icon = letterIcon(name, color)
    @Suppress("DEPRECATION")
    val td = if (Build.VERSION.SDK_INT >= 33) {
      ActivityManager.TaskDescription.Builder().setLabel(name).setIcon(
        android.graphics.drawable.Icon.createWithBitmap(icon)
      ).build()
    } else {
      ActivityManager.TaskDescription(name, icon)
    }
    setTaskDescription(td)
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

    /** Placeholder icon for Recents: a filled circle with the first letter. */
    fun letterIcon(name: String, color: Int, size: Int = 192): Bitmap {
      val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val c = Canvas(bmp)
      val p = Paint(Paint.ANTI_ALIAS_FLAG)
      p.color = color
      c.drawCircle(size / 2f, size / 2f, size / 2f, p)
      p.color = Color.WHITE
      p.textSize = size * 0.5f
      p.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      p.textAlign = Paint.Align.CENTER
      val letter = name.trim().take(1).uppercase().ifEmpty { "?" }
      val y = size / 2f - (p.descent() + p.ascent()) / 2f
      c.drawText(letter, size / 2f, y, p)
      return bmp
    }
  }
}
