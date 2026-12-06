package dev.hatch.runtime

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.ColorDrawable
import org.json.JSONObject
import java.io.File
import kotlin.math.cbrt
import kotlin.math.pow

/**
 * The generated mini-app icon (design/DESIGN.md 8, SPEC 6.1), shared by
 * Recents (MiniAppActivity) and the home grid (HatchRuntime.appIcon, A4):
 * the system's adaptive icon shape, filled with the app's `color` at tone 90
 * (light) / 30 (dark), and on it either the Material Symbols glyph named by
 * app.json `icon` at 50 % of the icon, or the first letter of the name, in
 * the same hue at tone 30 / 90.
 *
 * Glyphs come from the Material Icons font (assets/hatch-icons), which has
 * the classic Material Symbols names ("calculate", "waving_hand").
 * Tone is CIELAB L*, the same lightness axis as HCT tone; chroma is capped at
 * 48 like the kit's toneOf.
 */
object AppIcon {
  data class Spec(val name: String, val icon: String?, val color: String?)

  private var glyphs: Map<String, Int>? = null
  private var font: Typeface? = null

  fun spec(id: String, fallbackName: String? = null, fallbackColor: String? = null): Spec {
    val f = File(HatchPaths.appDir(id), "app.json")
    return try {
      val j = JSONObject(f.readText())
      Spec(
        j.optString("name").ifBlank { fallbackName ?: id },
        j.optString("icon").ifBlank { null },
        j.optString("color").ifBlank { fallbackColor },
      )
    } catch (_: Exception) {
      Spec(fallbackName ?: id, null, fallbackColor)
    }
  }

  fun isDark(ctx: Context): Boolean =
    (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

  /** Background and foreground colours for this app's icon. */
  fun colors(spec: Spec, dark: Boolean): Pair<Int, Int> {
    val base = MiniAppActivity.parseColor(spec.color)
    return if (dark) Pair(tone(base, 30.0), tone(base, 90.0)) else Pair(tone(base, 90.0), tone(base, 30.0))
  }

  fun render(ctx: Context, spec: Spec, size: Int, dark: Boolean = isDark(ctx)): Bitmap {
    val (bg, fg) = colors(spec, dark)
    // Foreground layer: 108 units, of which the middle 72 are the visible icon.
    val layer = (size * 108f / 72f).toInt()
    val fgBmp = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    val c = Canvas(fgBmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fg; textAlign = Paint.Align.CENTER }
    val glyph = spec.icon?.let { glyphFor(ctx, it) }
    if (glyph != null) {
      p.typeface = font
      p.textSize = size * 0.5f // the glyph box is the em square
      val y = layer / 2f - (p.descent() + p.ascent()) / 2f
      c.drawText(String(Character.toChars(glyph)), layer / 2f, y, p)
    } else {
      p.typeface = Typeface.create(Typeface.DEFAULT, 600, false)
      // Cap height 44 % of the icon: Roboto's cap height is about 0.711 em.
      p.textSize = size * 0.44f / 0.711f
      val letter = spec.name.trim().take(1).uppercase().ifEmpty { "?" }
      val bounds = android.graphics.Rect()
      p.getTextBounds(letter, 0, letter.length, bounds)
      c.drawText(letter, layer / 2f, layer / 2f + bounds.height() / 2f, p)
    }
    val adaptive = AdaptiveIconDrawable(ColorDrawable(bg), BitmapDrawable(ctx.resources, fgBmp))
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    adaptive.setBounds(0, 0, size, size)
    adaptive.draw(Canvas(out)) // masked to the system's icon shape
    return out
  }

  /** PNG of the icon in the cache, for the grid (keyed by everything that changes it). */
  fun pngFile(ctx: Context, id: String, size: Int, dark: Boolean = isDark(ctx)): File {
    val spec = spec(id)
    val key = "${spec.name}|${spec.icon}|${spec.color}|$size|$dark".hashCode().toUInt().toString(16)
    val dir = File(ctx.cacheDir, "app-icons").apply { mkdirs() }
    val f = File(dir, "$id-$key.png")
    if (!f.exists()) {
      dir.listFiles { x -> x.name.startsWith("$id-") }?.forEach { it.delete() }
      val tmp = File(dir, "$id-$key.tmp")
      tmp.outputStream().use { render(ctx, spec, size, dark).compress(Bitmap.CompressFormat.PNG, 100, it) }
      tmp.renameTo(f)
    }
    return f
  }

  /** The Material Icons font and the glyph for `name` ("event", "monitor_heart"), for native dialogs. */
  fun glyph(ctx: Context, name: String): Pair<Typeface, String>? {
    val cp = glyphFor(ctx, name) ?: return null
    val tf = font ?: return null
    return tf to String(Character.toChars(cp))
  }

  @Synchronized
  private fun glyphFor(ctx: Context, name: String): Int? {
    if (glyphs == null) {
      glyphs = try {
        val j = JSONObject(ctx.assets.open("hatch-icons/MaterialIcons.json").bufferedReader().use { it.readText() })
        font = Typeface.createFromAsset(ctx.assets, "hatch-icons/MaterialIcons.ttf")
        j.keys().asSequence().associateWith { j.getInt(it) }
      } catch (_: Exception) {
        emptyMap()
      }
    }
    // Material Symbols names use underscores; the font's map uses dashes.
    return glyphs!![name.trim().lowercase().replace('_', '-')]
  }

  // ---- tone (CIELAB L*) -----------------------------------------------------

  fun tone(argb: Int, tone: Double): Int {
    val lab = toLab(argb)
    var a = lab[1]
    var b = lab[2]
    val chroma = kotlin.math.sqrt(a * a + b * b)
    if (chroma > 48) {
      a *= 48 / chroma
      b *= 48 / chroma
    }
    // Shrink chroma until the colour fits in sRGB.
    repeat(40) {
      val rgb = fromLab(tone, a, b)
      if (rgb != null) return rgb
      a *= 0.9
      b *= 0.9
    }
    return fromLab(tone, 0.0, 0.0) ?: Color.GRAY
  }

  private fun lin(c: Int): Double {
    val v = c / 255.0
    return if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
  }

  private fun gam(v: Double): Double = if (v <= 0.0031308) 12.92 * v else 1.055 * v.pow(1 / 2.4) - 0.055

  private fun f(t: Double) = if (t > 216.0 / 24389) cbrt(t) else (24389.0 / 27 * t + 16) / 116

  private fun fInv(t: Double) = if (t * t * t > 216.0 / 24389) t * t * t else (116 * t - 16) / (24389.0 / 27)

  private fun toLab(argb: Int): DoubleArray {
    val r = lin(Color.red(argb)); val g = lin(Color.green(argb)); val b = lin(Color.blue(argb))
    val x = (0.41233895 * r + 0.35762064 * g + 0.18051042 * b) / 0.95047
    val y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    val z = (0.01932141 * r + 0.11916382 * g + 0.95034478 * b) / 1.08883
    val fx = f(x); val fy = f(y); val fz = f(z)
    return doubleArrayOf(116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))
  }

  private fun fromLab(l: Double, a: Double, b: Double): Int? {
    val fy = (l + 16) / 116
    val x = fInv(fy + a / 500) * 0.95047
    val y = fInv(fy)
    val z = fInv(fy - b / 200) * 1.08883
    val r = 3.2413774792 * x - 1.5376652402 * y - 0.4988163056 * z
    val g = -0.9691452513 * x + 1.8758853451 * y + 0.0415550574 * z
    val bl = 0.0556434309 * x - 0.2040259135 * y + 1.0572251624 * z
    val e = 1e-4
    if (r < -e || g < -e || bl < -e || r > 1 + e || g > 1 + e || bl > 1 + e) return null
    fun ch(v: Double) = (gam(v.coerceIn(0.0, 1.0)) * 255).toInt().coerceIn(0, 255)
    return Color.rgb(ch(r), ch(g), ch(bl))
  }
}
