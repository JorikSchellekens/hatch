package dev.hatch.runtime

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.ColorDrawable
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import kotlin.math.atan2
import kotlin.math.cbrt
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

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
 *
 * With home/ui.json `icons.style` "lens" (the default) an app is a round lens of its colour
 * (LensIcon.kt), with its mark in white. A full icon (below) too: hatchd found its sign and
 * its strongest colour (hatchd/src/iconlens.mjs). One without a sign stays a picture, cut round.
 *
 * House tile (DESIGN 8, 2026-12-10): with `icons.style` "tile" the background is a diagonal two-tone gradient from the app
 * colour (lighter and turned towards yellow at the top left, deeper at the
 * bottom right), a soft radial light at the top and a shade at the bottom; the
 * mark is white fading to a pale tint with a blurred shadow in a deep shade of
 * the hue (light, shade and shadow scaled by `icons.depth`). The mark is the
 * app's own drawing when hatchd checked its icon.svg (.hatch/glyph.json,
 * hatchd/src/glyph.mjs: same numbers for the preview), fitted to one optical
 * size and centred by its bounds; else the Material Symbol; else the letter.
 * The tile is the same in light and dark mode (dark is 4 tones lower), like
 * any other app's icon. `icons.style` "flat" is the earlier look above.
 *
 * Free icons (owner 2026-12-11): icon.svg can be anything. hatchd decides from the
 * file (hatchd/src/iconart.mjs iconMode) and renders what the phone cannot:
 * - glyph, plain filled shapes: `paths`, drawn here as above;
 * - glyph with strokes, text, transforms...: `mask` (.hatch/glyph-mask.png, white
 *   on clear, 24 units across) and its ink `bounds`, drawn as the mark;
 * - full (its own colours): `image` (.hatch/icon-full.png, 512 px), the whole
 *   icon. Here it only gets the system's icon shape (AdaptiveIconDrawable), the
 *   same in light and dark like any other app's icon.
 */
object AppIcon {
  data class GlyphPath(val path: Path, val opacity: Float)
  data class Style(val look: String, val gradient: Float, val depth: Float, val glyphs: Boolean) {
    val key get() = "$look|$gradient|$depth|$glyphs"
  }
  /**
   * The app's own icon from .hatch/glyph.json: paths, a mask with its bounds, or art. Art that
   * can be a lens has the mask of its sign as well, and `hue`, its strongest colour.
   */
  data class Own(val src: String, val paths: List<GlyphPath>? = null, val mask: File? = null, val bounds: RectF? = null, val art: File? = null, val hue: String? = null) {
    val kind get() = if (art != null) (if (mask != null) "sign-$hue" else "full") else if (mask != null) "mask" else "paths"
  }
  data class Spec(val name: String, val icon: String?, val color: String?, val own: Own? = null, val style: Style = DEFAULT_STYLE) {
    val glyph get() = own?.paths
    val glyphSrc get() = own?.src
    /** Everything that changes the picture, for caches (the svg's sha1 changes with any redraw). */
    val stamp get() = "r$RECIPE|$name|$icon|$color|${own?.let { "${it.kind}:${it.src}" } ?: ""}|${style.key}"
  }

  /** Bump when the tile's picture changes, so cached PNGs are drawn again. */
  const val RECIPE = 4

  val DEFAULT_STYLE = Style(look = "lens", gradient = 0.6f, depth = 0.5f, glyphs = true)
  private var styleCache: Pair<Long, Style>? = null

  /** home/ui.json `icons` (SPEC 3.4), clamped; re-read when the file changes. */
  @Synchronized
  fun style(): Style {
    val f = File(HatchPaths.appDir("home"), "ui.json")
    val stamp = if (f.isFile) f.lastModified() xor f.length() else -1L
    styleCache?.let { if (it.first == stamp) return it.second }
    val st = try {
      val o = JSONObject(f.readText()).optJSONObject("icons") ?: JSONObject()
      fun c(k: String, d: Float) = if (o.has(k)) o.optDouble(k, d.toDouble()).toFloat().let { if (it.isNaN()) d else it.coerceIn(0f, 1f) } else d
      Style(
        look = o.optString("style").takeIf { it == "tile" || it == "flat" } ?: DEFAULT_STYLE.look,
        gradient = c("gradient", DEFAULT_STYLE.gradient),
        depth = c("depth", DEFAULT_STYLE.depth),
        glyphs = if (o.has("glyphs")) o.optBoolean("glyphs", true) else true,
      )
    } catch (_: Exception) {
      DEFAULT_STYLE
    }
    styleCache = stamp to st
    return st
  }

  /**
   * The app's own icon: .hatch/glyph.json written by hatchd after it checked
   * icon.svg. Only while it passed and still describes the icon.svg on disk, and
   * the picture it names is there.
   */
  fun glyph(id: String): Own? {
    val dir = HatchPaths.appDir(id)
    val svg = File(dir, "icon.svg")
    val json = File(dir, ".hatch/glyph.json")
    if (!svg.isFile || !json.isFile) return null
    return try {
      val j = JSONObject(json.readText())
      if (!j.optBoolean("ok")) return null
      val sha = MessageDigest.getInstance("SHA-1").digest(svg.readBytes()).joinToString("") { "%02x".format(it) }
      if (j.optString("src") != sha) return null
      // Only hatchd's own file names, inside .hatch/.
      fun picture(key: String): File? = j.optString(key).takeIf { Regex("[a-z-]+\\.png").matches(it) }?.let { File(dir, ".hatch/$it") }?.takeIf { it.isFile }
      fun bounds(o: JSONObject): RectF {
        val b = o.getJSONArray("bounds")
        return RectF(b.getDouble(0).toFloat(), b.getDouble(1).toFloat(), b.getDouble(2).toFloat(), b.getDouble(3).toFloat())
      }
      if (j.optString("mode") == "full") {
        val art = picture("image") ?: return null
        val lens = j.optJSONObject("lens")
        val sign = File(dir, ".hatch/lens-mask.png").takeIf { lens != null && it.isFile } ?: return Own(sha, art = art)
        return Own(sha, mask = sign, bounds = bounds(lens!!), art = art, hue = if (lens.isNull("color")) null else lens.optString("color"))
      }
      if (j.has("mask")) return picture("mask")?.let { Own(sha, mask = it, bounds = bounds(j)) }
      val arr = j.getJSONArray("paths")
      val out = (0 until arr.length()).map { i ->
        val p = arr.getJSONObject(i)
        val path = parsePath(p.getString("d"))
        if (p.optBoolean("evenOdd")) path.fillType = Path.FillType.EVEN_ODD
        GlyphPath(path, p.optDouble("opacity", 1.0).toFloat().coerceIn(0.25f, 1f))
      }
      if (out.isEmpty()) null else Own(sha, paths = out)
    } catch (_: Exception) {
      null
    }
  }

  /** Absolute M, L, C, Z only (hatchd normalizes icon.svg to this), in 24-unit space. */
  private fun parsePath(d: String): Path {
    val p = Path()
    val toks = Regex("[MLCZ]|-?\\d*\\.?\\d+(?:[eE][-+]?\\d+)?").findAll(d).map { it.value }.toList()
    var i = 0
    var cmd = 'M'
    fun n() = toks[i++].toFloat()
    while (i < toks.size) {
      val t = toks[i]
      if (t.length == 1 && t[0] in "MLCZ") { cmd = t[0]; i++ }
      when (cmd) {
        'M' -> { p.moveTo(n(), n()); cmd = 'L' }
        'L' -> p.lineTo(n(), n())
        'C' -> p.cubicTo(n(), n(), n(), n(), n(), n())
        // A number after Z is malformed: stop rather than loop.
        else -> { p.close(); if (i < toks.size && !(toks[i].length == 1 && toks[i][0] in "MLCZ")) break }
      }
    }
    return p
  }

  private var glyphs: Map<String, Int>? = null
  private var font: Typeface? = null

  fun spec(id: String, fallbackName: String? = null, fallbackColor: String? = null): Spec {
    val manifest = try {
      File(HatchPaths.appDir(id), "app.json").readText()
    } catch (_: Exception) {
      null
    }
    return specFromManifest(id, manifest, style(), fallbackName, fallbackColor)
  }

  fun specFromManifest(id: String, manifest: String?, st: Style, fallbackName: String? = null, fallbackColor: String? = null): Spec {
    if (manifest == null) return Spec(fallbackName ?: id, null, fallbackColor, style = st)
    return try {
      val j = JSONObject(manifest)
      Spec(
        j.optString("name").ifBlank { fallbackName ?: id },
        j.optString("icon").ifBlank { null },
        j.optString("color").ifBlank { fallbackColor },
        if (st.glyphs) glyph(id) else null,
        st,
      )
    } catch (_: Exception) {
      Spec(fallbackName ?: id, null, fallbackColor, style = st)
    }
  }

  fun isDark(ctx: Context): Boolean =
    (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

  /** Background and foreground colours for this app's icon. */
  fun colors(spec: Spec, dark: Boolean): Pair<Int, Int> {
    val base = MiniAppActivity.parseColor(spec.color)
    return if (dark) Pair(tone(base, 30.0), tone(base, 90.0)) else Pair(tone(base, 90.0), tone(base, 30.0))
  }

  /**
   * The house tile's colours: gradient from (top left), to (bottom right), mark
   * top, mark bottom, shadow. The same numbers as hatchd/src/glyph.mjs tileColors.
   */
  fun tileColors(spec: Spec, dark: Boolean): IntArray {
    val base = MiniAppActivity.parseColor(spec.color)
    val mid = if (dark) 54.0 else 58.0
    val g = 20.0 * spec.style.gradient
    val h = hueOf(base)
    val dir = if (h > 100 && h < 330) -1.0 else 1.0 // the short way round to yellow, via cyan for blues
    return intArrayOf(
      tone(base, mid + g, 66.0, 36.0, 22.0 * dir),
      tone(base, mid - g, 66.0, 36.0, -14.0 * dir),
      Color.WHITE,
      tone(base, 92.0, 16.0),
      tone(base, 16.0, 40.0),
    )
  }

  fun render(ctx: Context, spec: Spec, size: Int, dark: Boolean = isDark(ctx)): Bitmap {
    val lens = spec.style.look == "lens"
    if (lens && spec.own?.art != null && spec.own.mask != null) return renderLens(ctx, spec.copy(color = spec.own.hue ?: spec.color), size)
    spec.own?.art?.let { art -> renderFull(ctx, art, size, lens)?.let { return it } }
    // A full icon whose picture cannot be read draws the house tile with the symbol.
    val s = if (spec.own?.art != null) spec.copy(own = null) else spec
    return when (s.style.look) {
      "tile" -> renderTile(ctx, s, size, dark)
      "flat" -> renderFlat(ctx, s, size, dark)
      else -> renderLens(ctx, s, size)
    }
  }

  /** The lens (LensIcon.kt): round on every phone, the same by day and by night. */
  private fun renderLens(ctx: Context, spec: Spec, size: Int): Bitmap {
    fun covered(b: Bitmap): FloatArray {
      val px = IntArray(size * size)
      val inset = (b.width - size) / 2
      b.getPixels(px, 0, size, inset, inset, size, size)
      b.recycle()
      return FloatArray(px.size) { Color.alpha(px[it]) / 255f }
    }
    val shape = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    Canvas(shape).drawCircle(size / 2f, size / 2f, size / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
    val mark = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val white = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textAlign = Paint.Align.CENTER }
    drawGlyph(ctx, Canvas(mark), white, spec, size, size, glyphScale = 0.52f, fit = true)
    // The mark's shadow: soft, 1.6 dp below it.
    val shade = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val off = IntArray(2)
    val soft = mark.extractAlpha(Paint().apply { maskFilter = BlurMaskFilter(max(1f, size * 0.03f), BlurMaskFilter.Blur.NORMAL) }, off)
    Canvas(shade).drawBitmap(soft, off[0].toFloat(), off[1] + size * 0.027f, Paint().apply { color = Color.WHITE })
    soft.recycle()
    val hue = lensColor(spec)
    val rgb = floatArrayOf(lin(Color.red(hue)).toFloat(), lin(Color.green(hue)).toFloat(), lin(Color.blue(hue)).toFloat())
    val px = LensIcon.draw(size, covered(shape), covered(mark), covered(shade), rgb, spec.style.gradient, spec.style.depth)
    return Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).apply { setPixels(px, 0, size, 0, 0, size, size) }
  }

  /** The app's colour, held where a white mark reads on it. The same as glyph.mjs lensColor. */
  fun lensColor(spec: Spec): Int {
    val base = MiniAppActivity.parseColor(spec.color)
    return tone(base, toLab(base)[0].coerceIn(34.0, 60.0), 84.0)
  }

  /**
   * A full icon: hatchd's 512 px picture of icon.svg fills the visible 72 units of
   * the adaptive icon, and the system's shape masks it (a circle for `round`). Halved step by step, then
   * filtered to `size`, so fine lines do not alias at small sizes.
   */
  private fun renderFull(ctx: Context, art: File, size: Int, round: Boolean): Bitmap? {
    var bmp = BitmapFactory.decodeFile(art.path) ?: return null
    while (bmp.width / 2 >= size) {
      val half = Bitmap.createScaledBitmap(bmp, bmp.width / 2, bmp.height / 2, true)
      bmp.recycle()
      bmp = half
    }
    if (round) {
      val scaled = Bitmap.createScaledBitmap(bmp, size, size, true)
      val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val ink = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { shader = BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
      Canvas(out).drawCircle(size / 2f, size / 2f, size / 2f, ink)
      if (scaled !== bmp) scaled.recycle()
      bmp.recycle()
      return out
    }
    val layer = (size * 108f / 72f).toInt()
    val inset = (layer - size) / 2f
    val bg = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    Canvas(bg).drawBitmap(bmp, null, RectF(inset, inset, inset + size, inset + size), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    bmp.recycle()
    val adaptive = AdaptiveIconDrawable(BitmapDrawable(ctx.resources, bg), ColorDrawable(Color.TRANSPARENT))
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    adaptive.setBounds(0, 0, size, size)
    adaptive.draw(Canvas(out))
    return out
  }

  private fun renderTile(ctx: Context, spec: Spec, size: Int, dark: Boolean): Bitmap {
    val k = tileColors(spec, dark)
    val depth = spec.style.depth
    val layer = (size * 108f / 72f).toInt()
    val inset = (layer - size) / 2f
    val full = layer.toFloat()
    fun alpha(c: Int, a: Float) = Color.argb((a.coerceIn(0f, 1f) * 255).toInt(), Color.red(c), Color.green(c), Color.blue(c))
    // Background layer: the diagonal gradient across the visible 72 units, the light, the shade.
    val bgBmp = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    val bc = Canvas(bgBmp)
    bc.drawRect(0f, 0f, full, full, Paint().apply { shader = LinearGradient(inset + size * 0.2f, inset, inset + size * 0.8f, inset + size, k[0], k[1], Shader.TileMode.CLAMP) })
    if (depth > 0f) {
      bc.drawRect(0f, 0f, full, full, Paint().apply { shader = RadialGradient(inset + size * 0.3f, inset, size * 0.95f, alpha(Color.WHITE, 0.3f * depth), Color.TRANSPARENT, Shader.TileMode.CLAMP) })
      bc.drawRect(0f, 0f, full, full, Paint().apply { shader = RadialGradient(inset + size * 0.5f, inset + size * 1.2f, size * 0.75f, alpha(k[4], 0.3f * depth), alpha(k[4], 0f), Shader.TileMode.CLAMP) })
    }
    // The mark in white, then tinted top to bottom (SRC_IN keeps its shapes and opacities).
    val glBmp = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    val gc = Canvas(glBmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textAlign = Paint.Align.CENTER }
    drawGlyph(ctx, gc, p, spec, size, layer, glyphScale = 0.52f, fit = true)
    gc.drawRect(0f, 0f, full, full, Paint().apply {
      shader = LinearGradient(0f, inset + size * 0.25f, 0f, inset + size * 0.75f, k[2], k[3], Shader.TileMode.CLAMP)
      xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
    })
    // Foreground layer: the mark's blurred alpha as its shadow, 2.5 % down, then the mark.
    val fgBmp = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    val c = Canvas(fgBmp)
    if (depth > 0f) {
      val off = IntArray(2)
      val shadow = glBmp.extractAlpha(Paint().apply { maskFilter = BlurMaskFilter(max(1f, size * 0.045f), BlurMaskFilter.Blur.NORMAL) }, off)
      c.drawBitmap(shadow, off[0].toFloat(), off[1] + size * 0.025f, Paint().apply { color = alpha(k[4], 0.55f * depth) })
      shadow.recycle()
    }
    c.drawBitmap(glBmp, 0f, 0f, null)
    glBmp.recycle()
    val adaptive = AdaptiveIconDrawable(BitmapDrawable(ctx.resources, bgBmp), BitmapDrawable(ctx.resources, fgBmp))
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    adaptive.setBounds(0, 0, size, size)
    adaptive.draw(Canvas(out))
    return out
  }

  /** The glyph centred in a `layer`-sized canvas: own drawing (paths or mask), Material Symbol, or letter. */
  private fun drawGlyph(ctx: Context, c: Canvas, p: Paint, spec: Spec, size: Int, layer: Int, glyphScale: Float, fit: Boolean = false) {
    val mask = spec.own?.mask?.let { BitmapFactory.decodeFile(it.path) }
    val mb = spec.own?.bounds
    if (mask != null && mb != null) {
      // Same placement as the paths below, from hatchd's ink bounds (glyph.mjs fitBounds).
      val s: Float
      val cx: Float
      val cy: Float
      if (fit) {
        val w = max(1f, mb.width())
        val h = max(1f, mb.height())
        s = size * min(0.44f / sqrt(w * h), 0.56f / max(w, h))
        cx = mb.centerX()
        cy = mb.centerY()
      } else {
        s = size * glyphScale / 24f
        cx = 12f
        cy = 12f
      }
      val left = layer / 2f - cx * s
      val top = layer / 2f - cy * s
      val mp = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG).apply {
        colorFilter = PorterDuffColorFilter(p.color, PorterDuff.Mode.SRC_IN)
        alpha = p.alpha
      }
      c.drawBitmap(mask, null, RectF(left, top, left + 24f * s, top + 24f * s), mp)
      mask.recycle()
      return
    }
    mask?.recycle()
    val own = spec.glyph
    if (own != null) {
      c.save()
      if (fit) {
        // Optical size (DESIGN 8, glyph.mjs glyphFit): sqrt of the bounds' area is 44 % of
        // the icon, no side longer than 56 %, centred by the bounds.
        val u = RectF()
        val b = RectF()
        own.forEachIndexed { i, g -> g.path.computeBounds(b, true); if (i == 0) u.set(b) else u.union(b) }
        val w = max(1f, u.width())
        val h = max(1f, u.height())
        val s = size * min(0.44f / sqrt(w * h), 0.56f / max(w, h))
        c.translate(layer / 2f - u.centerX() * s, layer / 2f - u.centerY() * s)
        c.scale(s, s)
      } else {
        val box = size * glyphScale
        c.translate((layer - box) / 2f, (layer - box) / 2f)
        c.scale(box / 24f, box / 24f)
      }
      p.style = Paint.Style.FILL
      val alpha = p.alpha
      for (g in own) {
        p.alpha = (alpha * g.opacity).toInt()
        c.drawPath(g.path, p)
      }
      p.alpha = alpha
      c.restore()
      return
    }
    val glyph = spec.icon?.let { glyphFor(ctx, it) }
    if (glyph != null) {
      p.typeface = font
      p.textSize = size * 0.5f // the glyph box is the em square
      val y = layer / 2f - (p.descent() + p.ascent()) / 2f
      c.drawText(String(Character.toChars(glyph)), layer / 2f, y, p)
    } else {
      p.typeface = Typeface.create(Typeface.DEFAULT, 600, false)
      p.textSize = size * 0.44f / 0.711f
      val letter = spec.name.trim().take(1).uppercase().ifEmpty { "?" }
      val bounds = android.graphics.Rect()
      p.getTextBounds(letter, 0, letter.length, bounds)
      c.drawText(letter, layer / 2f, layer / 2f + bounds.height() / 2f, p)
    }
  }

  private fun renderFlat(ctx: Context, spec: Spec, size: Int, dark: Boolean): Bitmap {
    val (bg, fg) = colors(spec, dark)
    // Foreground layer: 108 units, of which the middle 72 are the visible icon.
    val layer = (size * 108f / 72f).toInt()
    val fgBmp = Bitmap.createBitmap(layer, layer, Bitmap.Config.ARGB_8888)
    val c = Canvas(fgBmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fg; textAlign = Paint.Align.CENTER }
    // Cap height 44 % of the icon for the letter: Roboto's cap height is about 0.711 em.
    drawGlyph(ctx, c, p, spec, size, layer, glyphScale = 0.5f)
    val adaptive = AdaptiveIconDrawable(ColorDrawable(bg), BitmapDrawable(ctx.resources, fgBmp))
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    adaptive.setBounds(0, 0, size, size)
    adaptive.draw(Canvas(out)) // masked to the system's icon shape
    return out
  }

  @Volatile private var swept = false

  /**
   * PNG of the icon in the cache, for the grid, the drawer, the bar and any
   * app that asks (launcher.miniApps.icon). See IconFiles: other sizes are
   * never deleted, so a URI handed out stays valid until the icon changes.
   */
  fun pngFile(ctx: Context, id: String, size: Int, dark: Boolean = isDark(ctx)): File {
    val spec = spec(id)
    return IconFiles.get(iconRoot(ctx), id, spec.stamp, size, dark) { out -> writePng(ctx, spec, size, dark, out) }
  }

  /**
   * As pngFile, but null instead of waiting while the icon worker
   * (appIconAsync, the launcher) is drawing one of this app's icons. For the
   * synchronous appIcon on the JS thread.
   */
  fun pngFileNow(ctx: Context, id: String, size: Int, dark: Boolean = isDark(ctx)): File? {
    val spec = spec(id)
    return IconFiles.getNow(iconRoot(ctx), id, spec.stamp, size, dark) { out -> writePng(ctx, spec, size, dark, out) }
  }

  private fun writePng(ctx: Context, spec: Spec, size: Int, dark: Boolean, out: java.io.OutputStream) {
    val bmp = render(ctx, spec, size, dark)
    try {
      check(bmp.compress(Bitmap.CompressFormat.PNG, 100, out))
    } finally {
      bmp.recycle()
    }
  }

  /** The cache folder; once per process, clears the old flat layout and deleted apps' folders. */
  private fun iconRoot(ctx: Context): File {
    val root = File(ctx.cacheDir, "app-icons")
    if (!swept) {
      swept = true
      IconFiles.sweepLegacy(root)
      // Only with a readable apps folder, so a missing mount never clears every icon.
      val apps = HatchPaths.apps.list()?.toHashSet()
      if (apps != null) IconFiles.sweepGone(root) { it in apps }
    }
    return root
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

  /** CIELAB hue angle, degrees 0..360 (red about 40, yellow 100, green 140, blue 300). */
  fun hueOf(argb: Int): Double {
    val lab = toLab(argb)
    return (Math.toDegrees(atan2(lab[2], lab[1])) + 360.0) % 360.0
  }

  /**
   * The colour at lightness `tone`: chroma capped at `maxChroma`, raised to
   * `minChroma` (only colours that have some), hue turned by `turn` degrees.
   */
  fun tone(argb: Int, tone: Double, maxChroma: Double = 48.0, minChroma: Double = 0.0, turn: Double = 0.0): Int {
    val lab = toLab(argb)
    var a = lab[1]
    var b = lab[2]
    val chroma = sqrt(a * a + b * b)
    if (chroma > maxChroma) {
      a *= maxChroma / chroma
      b *= maxChroma / chroma
    } else if (chroma > 8 && chroma < minChroma) {
      a *= minChroma / chroma
      b *= minChroma / chroma
    }
    if (turn != 0.0) {
      val r = Math.toRadians(turn)
      val na = a * cos(r) - b * sin(r)
      b = a * sin(r) + b * cos(r)
      a = na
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
