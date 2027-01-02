package dev.hatch.runtime

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * An app you made, as a lens of coloured glass (design/KIT.md, home/ui.json `icons.style`
 * "lens"): its own colour, full in the middle and thinner at the edge, light that comes in at
 * the top left and gathers at the bottom right, a fine white rim. It is part see-through, so
 * the wallpaper or the sheet is in it. Pure numbers, one pixel at a time: the preview Claude
 * sees is drawn with the same ones (hatchd/src/glyph.mjs renderLens).
 */
object LensIcon {
  /** The icon these distances are written for, dp. */
  private const val BOX = 60f
  /** Light behind the glass on an average picture, 0 to 1. */
  private const val BEHIND = 0.2f

  /**
   * `shape`, `mark`, `shade`: how much of each pixel the icon's shape, the mark and the mark's
   * soft shadow cover (0 to 1), `size` x `size`. `hue`: linear rgb. Returns ARGB, not premultiplied.
   */
  fun draw(size: Int, shape: FloatArray, mark: FloatArray, shade: FloatArray, hue: FloatArray, gradient: Float, depth: Float): IntArray {
    val u = BOX / size
    val inside = distances(shape, size)
    val out = IntArray(size * size)
    val lit = depth / 0.5f
    val fall = 0.30f * gradient / 0.6f
    fun at(x: Int, y: Int) = inside[y.coerceIn(0, size - 1) * size + x.coerceIn(0, size - 1)]
    val c = FloatArray(3)
    for (y in 0 until size) for (x in 0 until size) {
      val i = y * size + x
      if (shape[i] <= 0f) continue
      val d = inside[i] * u
      // The way out of the shape, over a few pixels so the edge stays smooth.
      var gx = at(x - 2, y) - at(x + 2, y)
      var gy = at(x, y - 2) - at(x, y + 2)
      val gl = sqrt(gx * gx + gy * gy)
      if (gl > 1e-4f) { gx /= gl; gy /= gl } else { gx = 0f; gy = 0f }
      val px = (2f * (x + 0.5f) / size - 1f)
      val py = (2f * (y + 0.5f) / size - 1f)
      val down = max(0f, (0.45f * gx + gy) / 1.0966f)
      val up = max(0f, (-0.45f * gx - gy) / 1.0966f)
      val far = sqrt(px * px + py * py)
      val dome = (1f - d / 11f).coerceIn(0f, 1f).pow(9)
      val own = 0.72f - 0.42f * dome
      val rim = 1f - smooth(0f, 1.15f, d)
      val inner = 1f - smooth(0f, 0.9f, kotlin.math.abs(d - 2.6f))
      val spotX = (px + 0.22f) * 30f / 17f
      val spotY = (py + 0.60f) * 30f / 8.5f
      val spot = exp(-(spotX * spotX + spotY * spotY) * 0.5f) * 0.085f * lit
      for (n in 0..2) {
        var v = hue[n] * (1.08f + fall * py) * (own + (1f - own) * (0.55f + 1.4f * BEHIND))
        v += (hue[n] * 0.75f + 0.05f) * down * down * smooth(0.35f, 0.98f, far) * 0.8f * lit
        v *= 1f - min(0.4f, 0.20f * lit) * up * smooth(0.5f, 1f, far)
        v += spot
        v *= 1f - 0.30f * min(1.5f, lit) * shade[i] * (1f - mark[i])
        v = mix(v, 1.35f, mark[i])
        v = mix(v, 1f, rim * (0.08f + 0.62f * up * up + 0.34f * down * down))
        c[n] = mix(v, 1f, inner * 0.16f * (down * down + 0.4f * up * up))
      }
      // What the glass lets through; the mark and the rim are solid light.
      val through = 0.22f * (1f - own) * (1f - mark[i]) * (1f - rim * 0.5f)
      val most = max(c[0], max(c[1], c[2]))
      val soft = 1f / (1f + max(0f, most - 0.8f) * 0.8f)
      val a = (shape[i] * (1f - through) * 255f + 0.5f).toInt().coerceIn(0, 255)
      out[i] = (a shl 24) or (gam(c[0] * soft) shl 16) or (gam(c[1] * soft) shl 8) or gam(c[2] * soft)
    }
    return out
  }

  /** How far each pixel is from the edge, inside the shape, in pixels (two passes, then smoothed once). */
  fun distances(shape: FloatArray, size: Int): FloatArray {
    val d = FloatArray(size * size) { if (shape[it] >= 1f) 1e6f else if (shape[it] > 0f) shape[it] - 0.5f else 0f }
    fun at(x: Int, y: Int) = if (x < 0 || y < 0 || x >= size || y >= size) 0f else d[y * size + x]
    val q = 1.4142f
    val k = 2.2361f
    fun near(x: Int, y: Int, s: Int) {
      val i = y * size + x
      if (shape[i] < 1f) return
      d[i] = min(d[i], min(min(at(x - s, y) + 1f, at(x, y - s) + 1f), min(at(x - s, y - s) + q, at(x + s, y - s) + q)))
      d[i] = min(d[i], min(min(at(x - 2 * s, y - s) + k, at(x + 2 * s, y - s) + k), min(at(x - s, y - 2 * s) + k, at(x + s, y - 2 * s) + k)))
    }
    for (y in 0 until size) for (x in 0 until size) near(x, y, 1)
    for (y in size - 1 downTo 0) for (x in size - 1 downTo 0) near(x, y, -1)
    val out = FloatArray(size * size)
    for (y in 0 until size) for (x in 0 until size) {
      if (shape[y * size + x] <= 0f) continue
      out[y * size + x] = max(0f, (4f * at(x, y) + 2f * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) / 16f)
    }
    return out
  }

  private fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t
  private fun smooth(a: Float, b: Float, v: Float): Float {
    val t = ((v - a) / (b - a)).coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
  }
  private fun gam(v: Float): Int {
    val x = v.coerceIn(0f, 1f).toDouble()
    return ((if (x <= 0.0031308) 12.92 * x else 1.055 * x.pow(1 / 2.4) - 0.055) * 255 + 0.5).toInt()
  }
}
