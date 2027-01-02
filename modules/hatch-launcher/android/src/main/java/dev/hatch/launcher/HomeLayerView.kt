package dev.hatch.launcher

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * <HatchHomeLayer>: home as people see it, able to hand over a picture of itself for the glass
 * that passes over it (app/src/glass). Home can be anything a person asked for, so this knows
 * nothing about icons: it keeps the drawing Android makes of its children anyway, in a RenderNode
 * of its own, and has that drawn once more, smaller, when asked. It says when home has drawn
 * something new and been still since (onQuiet): that is the moment to ask, not while a finger moves things.
 */
class HomeLayerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val node = if (Build.VERSION.SDK_INT >= 29) RenderNode("HatchHome") else null
  private var changed = true
  private val onQuiet by EventDispatcher()
  private val quiet = Runnable { if (changed && isAttachedToWindow) onQuiet(emptyMap<String, Any>()) }

  private fun drew() {
    changed = true
    removeCallbacks(quiet)
    postDelayed(quiet, QUIET_MS)
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(quiet)
    if (Build.VERSION.SDK_INT >= 29) camera?.close()
    super.onDetachedFromWindow()
  }

  override fun dispatchDraw(canvas: Canvas) {
    drew()
    if (Build.VERSION.SDK_INT < 29 || node == null || !canvas.isHardwareAccelerated || width == 0 || height == 0) return super.dispatchDraw(canvas)
    node.setPosition(0, 0, width, height)
    val into = node.beginRecording(width, height)
    try {
      super.dispatchDraw(into)
    } finally {
      node.endRecording()
    }
    canvas.drawRenderNode(node)
  }

  override fun onDescendantInvalidated(child: View, target: View) {
    drew()
    super.onDescendantInvalidated(child, target)
  }

  private val camera = if (Build.VERSION.SDK_INT >= 29) HomeCamera() else null

  /**
   * On the main thread, which only hands the drawing over (HomeCamera). Null when nothing was drawn since the last
   * picture, or this phone cannot.
   */
  suspend fun shoot(scale: Float): Bitmap? {
    if (Build.VERSION.SDK_INT < 29 || node == null || camera == null || !changed || !node.hasDisplayList()) return null
    val k = scale.coerceIn(0.25f, 3f) / resources.displayMetrics.density
    val w = (width * k).toInt()
    val h = (height * k).toInt()
    if (w < 1 || h < 1) return null
    changed = false
    return camera.shoot(node, width, height, w, h) ?: null.also { changed = true }
  }

  private companion object {
    const val QUIET_MS = 400L
  }
}
