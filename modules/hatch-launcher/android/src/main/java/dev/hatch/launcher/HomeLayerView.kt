package dev.hatch.launcher

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Picture
import android.graphics.RenderNode
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * <HatchHomeLayer>: home as people see it, able to hand over a picture of itself for the glass
 * that passes over it (app/src/glass). Home can be anything a person asked for, so this knows
 * nothing about icons: it keeps the drawing Android makes of its children anyway, in a RenderNode
 * of its own, and plays that into a small hardware bitmap when asked. It says when home has drawn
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

  /** On the main thread. Null when nothing was drawn since the last picture, or this phone cannot. */
  fun shoot(scale: Float): Bitmap? {
    if (Build.VERSION.SDK_INT < 29 || node == null || !changed || !node.hasDisplayList()) return null
    val k = scale.coerceIn(0.25f, 3f) / resources.displayMetrics.density
    val w = (width * k).toInt()
    val h = (height * k).toInt()
    if (w < 1 || h < 1) return null
    changed = false
    val t0 = SystemClock.elapsedRealtime()
    val shot = Bitmap.createBitmap(Played(node, width, height), w, h, Bitmap.Config.HARDWARE)
    Log.i("HatchGlass", "home picture ${SystemClock.elapsedRealtime() - t0} ms on the main thread")
    return shot
  }

  private companion object {
    const val QUIET_MS = 400L
  }

  /** A Picture that plays a RenderNode: Bitmap.createBitmap then draws it on the GPU, at any size. */
  private class Played(private val node: RenderNode, private val w: Int, private val h: Int) : Picture() {
    override fun getWidth() = w
    override fun getHeight() = h
    override fun requiresHardwareAcceleration() = true
    override fun beginRecording(width: Int, height: Int): Canvas = Canvas()
    override fun endRecording() {}
    override fun draw(canvas: Canvas) {
      if (Build.VERSION.SDK_INT >= 29) canvas.drawRenderNode(node)
    }
  }
}
