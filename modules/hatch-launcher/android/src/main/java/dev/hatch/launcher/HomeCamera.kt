package dev.hatch.launcher

import android.graphics.Bitmap
import android.graphics.HardwareRenderer
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.hardware.HardwareBuffer
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** Longer than this and there is none: the glass keeps the picture it has. */
private const val COMES_MS = 4000L

/**
 * Draws a RenderNode into a picture without making the main thread wait for it. Bitmap.createBitmap(Picture, HARDWARE)
 * does wait: for everything Android's render thread has to do first, for icons to reach the GPU, and for the drawing
 * itself (the first one after a start was the slowest, perhaps for that). Here the main thread waits only until the render thread has taken
 * the drawing over, as with any frame; the picture arrives on a thread of its own.
 */
@RequiresApi(29)
class HomeCamera {
  private val root = RenderNode("HatchHomeCamera")
  private var renderer: HardwareRenderer? = null
  private var reader: ImageReader? = null
  private var thread: HandlerThread? = null
  @Volatile private var waiting: CompletableDeferred<Bitmap?>? = null

  /** On the main thread. `node` is `width` x `height`, the picture `w` x `h`. Null when it did not come. */
  suspend fun shoot(node: RenderNode, width: Int, height: Int, w: Int, h: Int): Bitmap? {
    if (waiting != null) return null
    val t0 = SystemClock.elapsedRealtime()
    val picture = CompletableDeferred<Bitmap?>()
    waiting = picture
    try {
      val to = ready(w, h)
      root.setPosition(0, 0, w, h)
      val canvas = root.beginRecording(w, h)
      canvas.scale(w / width.toFloat(), h / height.toFloat())
      canvas.drawRenderNode(node)
      root.endRecording()
      val status = to.createRenderRequest().setWaitForPresent(false).syncAndDraw()
      val held = SystemClock.elapsedRealtime() - t0
      val lost = HardwareRenderer.SYNC_LOST_SURFACE_REWARD_IF_FOUND or HardwareRenderer.SYNC_CONTEXT_IS_STOPPED or HardwareRenderer.SYNC_FRAME_DROPPED
      val shot = if (status and lost != 0) null else withTimeoutOrNull(COMES_MS) { picture.await() }
      Log.i("HatchGlass", "home picture ${w}x$h: held the main thread $held ms, there after ${SystemClock.elapsedRealtime() - t0} ms${if (shot == null) ", none (status $status)" else ""}")
      if (shot == null) close()
      return shot
    } finally {
      waiting = null
    }
  }

  private fun ready(w: Int, h: Int): HardwareRenderer {
    val have = renderer
    if (have != null && reader?.width == w && reader?.height == h) return have
    close()
    val worker = HandlerThread("HatchHomeCamera").apply { start() }
    val into = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2, HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT)
    into.setOnImageAvailableListener({ r -> waiting.let { take(r, it) } }, Handler(worker.looper))
    thread = worker
    reader = into
    return HardwareRenderer().apply {
      setName("HatchHomeCamera")
      // Home is see-through where it drew nothing: the wallpaper is drawn under it later.
      isOpaque = false
      setLightSourceAlpha(0f, 0f)
      setSurface(into.surface)
      setContentRoot(root)
      renderer = this
    }
  }

  /** On the camera's own thread. The pixels are copied here, so the buffer is free for the next one. */
  private fun take(from: ImageReader, picture: CompletableDeferred<Bitmap?>?) {
    val shot = try {
      from.acquireLatestImage()?.use { image ->
        image.hardwareBuffer?.use { buffer ->
          Bitmap.wrapHardwareBuffer(buffer, null)?.let { hard -> hard.copy(Bitmap.Config.ARGB_8888, false).also { hard.recycle() } }
        }
      }
    } catch (e: Throwable) { // out of memory included: the glass then shows the picture from before
      Log.w("HatchGlass", "home picture", e)
      null
    }
    picture?.complete(shot)
  }

  /** On the main thread. */
  fun close() {
    renderer?.destroy()
    reader?.close()
    thread?.quitSafely()
    renderer = null
    reader = null
    thread = null
  }
}
