package dev.hatch.launcher

import android.content.Context
import android.content.pm.LauncherActivityInfo
import android.content.pm.LauncherApps
import android.content.pm.ShortcutInfo
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.BlendModeColorFilter
import android.graphics.BitmapShader
import android.graphics.Shader
import android.graphics.drawable.ColorDrawable
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.UserHandle
import java.io.File

/**
 * App icons as cached PNG files (SPEC 3.1 `apps.icon`), so the home grid draws
 * plain images and never asks native twice for the same icon.
 *
 * - Adaptive icons are masked with one shape for every app: the system shape
 *   ("system", the default), or a preset, or custom corners.
 * - Legacy (non-adaptive) icons are scaled onto a shaped background so they
 *   match ("auto-adaptive").
 * - Themed: Android 13+ monochrome layer tinted with the colours JS passes
 *   (the kit's primaryContainer / onPrimaryContainer). Apps without a
 *   monochrome layer keep their normal icon, like Pixel.
 * - Icon packs (ADW / Nova appfilter.xml) replace the icon when the pack has one.
 * - Work apps get the system work badge.
 *
 * The cache key includes the app's lastUpdateTime, so an update gives a new
 * file name; onPackageChanged also deletes the package's files.
 */
object IconCache {
  data class Options(
    val size: Int,
    val shape: String = "system",
    val themedBg: Int? = null,
    val themedFg: Int? = null,
    val pack: String? = null,
    val wrapLegacy: Boolean = true,
  )

  private fun dir(ctx: Context) = File(ctx.cacheDir, "hatch-icons").apply { mkdirs() }

  fun invalidate(ctx: Context, pkg: String) {
    dir(ctx).listFiles { f -> f.name.startsWith("${pkg}__") }?.forEach { it.delete() }
  }

  fun clear(ctx: Context) {
    dir(ctx).listFiles()?.forEach { it.delete() }
  }

  private fun write(ctx: Context, name: String, render: () -> Bitmap): String {
    val f = File(dir(ctx), "$name.png")
    if (!f.exists()) {
      val tmp = File(dir(ctx), "$name.${System.nanoTime()}.tmp")
      tmp.outputStream().use { render().compress(Bitmap.CompressFormat.PNG, 100, it) }
      tmp.renameTo(f)
    }
    return "file://" + f.absolutePath
  }

  private fun activityInfo(ctx: Context, pkg: String, activity: String?, user: UserHandle): LauncherActivityInfo? {
    val la = ctx.getSystemService(LauncherApps::class.java)
    val list = la.getActivityList(pkg, user)
    return list.firstOrNull { activity == null || it.componentName.className == activity } ?: list.firstOrNull()
  }

  /** Icon for an installed app's launcher activity. Null if the app is gone. */
  fun appIcon(ctx: Context, pkg: String, activity: String?, user: UserHandle, o: Options): String? {
    val info = activityInfo(ctx, pkg, activity, user) ?: return null
    val updated = try {
      ctx.packageManager.getPackageInfo(pkg, 0).lastUpdateTime
    } catch (_: Exception) {
      0L
    }
    val serial = Launcher.userSerial(user)
    val key = listOf(info.componentName.flattenToShortString(), serial, updated, o, isWork(ctx, user)).joinToString("|")
      .hashCode().toUInt().toString(16)
    return write(ctx, "${pkg}__$key") {
      val packed = o.pack?.let { IconPacks.drawableFor(ctx, it, info.componentName) }
      val bmp = if (packed != null) {
        drawPlain(packed, o.size)
      } else {
        val d = info.getIcon(ctx.resources.displayMetrics.densityDpi)
        shaped(ctx, d, o)
      }
      badge(ctx, bmp, user)
    }
  }

  /** Icon for a shortcut (long-press menu and pinned shortcuts). */
  fun shortcutIcon(ctx: Context, s: ShortcutInfo, o: Options): String? {
    val la = ctx.getSystemService(LauncherApps::class.java)
    val d = try {
      la.getShortcutIconDrawable(s, ctx.resources.displayMetrics.densityDpi)
    } catch (_: Exception) {
      null
    } ?: return null
    val key = listOf(s.`package`, s.id, s.lastChangedTimestamp, o).joinToString("|").hashCode().toUInt().toString(16)
    return write(ctx, "${s.`package`}__sc_$key") { badge(ctx, shaped(ctx, d, o), s.userHandle) }
  }

  /** Any drawable from an icon pack, by name, for the per-app icon picker. */
  fun packDrawable(ctx: Context, pack: String, name: String, size: Int): String? {
    val d = IconPacks.drawableNamed(ctx, pack, name) ?: return null
    val key = "$pack|$name|$size".hashCode().toUInt().toString(16)
    return write(ctx, "${pack}__pk_$key") { drawPlain(d, size) }
  }

  /** Widget previews and other drawables that are shown as they are. */
  fun plain(ctx: Context, name: String, d: Drawable, maxSize: Int): String {
    val w = d.intrinsicWidth.takeIf { it > 0 } ?: maxSize
    val h = d.intrinsicHeight.takeIf { it > 0 } ?: maxSize
    val scale = minOf(1f, maxSize.toFloat() / maxOf(w, h))
    val bw = (w * scale).toInt().coerceAtLeast(1)
    val bh = (h * scale).toInt().coerceAtLeast(1)
    return write(ctx, name) {
      val b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888)
      d.setBounds(0, 0, bw, bh)
      d.draw(Canvas(b))
      b
    }
  }

  private fun isWork(ctx: Context, user: UserHandle) = user != android.os.Process.myUserHandle()

  private fun badge(ctx: Context, bmp: Bitmap, user: UserHandle): Bitmap {
    if (!isWork(ctx, user)) return bmp
    val badged = ctx.packageManager.getUserBadgedIcon(BitmapDrawable(ctx.resources, bmp), user)
    return drawPlain(badged, bmp.width)
  }

  private fun drawPlain(d: Drawable, size: Int): Bitmap {
    val b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    d.setBounds(0, 0, size, size)
    d.draw(Canvas(b))
    return b
  }

  /** Masks the icon to the chosen shape, themed or wrapped as needed. */
  fun shaped(ctx: Context, d: Drawable, o: Options): Bitmap {
    val size = o.size
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    val adaptive = d as? AdaptiveIconDrawable
    val mono = if (adaptive != null && Build.VERSION.SDK_INT >= 33 && o.themedBg != null) adaptive.monochrome else null

    if (adaptive == null && !o.wrapLegacy) {
      d.setBounds(0, 0, size, size)
      d.draw(c)
      return out
    }
    if (o.shape == "system" && mono == null && adaptive != null) {
      adaptive.setBounds(0, 0, size, size)
      adaptive.draw(c) // the system mask
      return out
    }

    // Draw the layers into a square, then paint that through the shape with an
    // anti-aliased shader (clipPath edges are jagged).
    val path = shapePath(o.shape, size.toFloat())
    val content = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val cc = Canvas(content)
    // Layers are 108 units; the middle 72 are visible, so a layer spans 1.5x the icon.
    val inset = (size * 0.25f).toInt()
    when {
      mono != null -> {
        cc.drawColor(o.themedBg!!)
        mono.setBounds(-inset, -inset, size + inset, size + inset)
        val fg = o.themedFg ?: Color.BLACK
        mono.colorFilter = if (Build.VERSION.SDK_INT >= 29) BlendModeColorFilter(fg, BlendMode.SRC_IN) else PorterDuffColorFilter(fg, PorterDuff.Mode.SRC_IN)
        mono.draw(cc)
      }
      adaptive != null -> {
        adaptive.background?.let { it.setBounds(-inset, -inset, size + inset, size + inset); it.draw(cc) }
        adaptive.foreground?.let { it.setBounds(-inset, -inset, size + inset, size + inset); it.draw(cc) }
      }
      else -> {
        // Legacy icon: a background from its edge colour (white if transparent), the icon at 70 % in the middle.
        cc.drawColor(edgeColour(d))
        val pad = (size * 0.15f).toInt()
        d.setBounds(pad, pad, size - pad, size - pad)
        d.draw(cc)
      }
    }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(content, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
    c.drawPath(path, paint)
    return out
  }

  private fun edgeColour(d: Drawable): Int {
    val probe = drawPlain(d, 32)
    var r = 0; var g = 0; var b = 0; var n = 0
    for (i in 0 until 32) {
      for (p in intArrayOf(probe.getPixel(i, 0), probe.getPixel(0, i), probe.getPixel(i, 31), probe.getPixel(31, i))) {
        if (Color.alpha(p) > 200) { r += Color.red(p); g += Color.green(p); b += Color.blue(p); n++ }
      }
    }
    // Transparent edges (most legacy icons): plain white, like Pixel's wrapper.
    return if (n < 40) Color.WHITE else Color.rgb(r / n, g / n, b / n)
  }

  /**
   * Shape presets, plus custom corners as "corners:tl,tr,br,bl" in percent of
   * the icon (0 = square corner, 50 = round).
   */
  fun shapePath(shape: String, s: Float): Path {
    val p = Path()
    val r = RectF(0f, 0f, s, s)
    when {
      shape == "system" -> {
        // The phone's own adaptive icon mask, scaled to the icon.
        val a = AdaptiveIconDrawable(ColorDrawable(Color.BLACK), ColorDrawable(Color.BLACK))
        a.setBounds(0, 0, s.toInt(), s.toInt())
        p.set(a.iconMask)
      }
      shape == "circle" -> p.addOval(r, Path.Direction.CW)
      shape == "square" -> p.addRoundRect(r, s * 0.08f, s * 0.08f, Path.Direction.CW)
      shape == "rounded" -> p.addRoundRect(r, s * 0.25f, s * 0.25f, Path.Direction.CW)
      shape == "teardrop" -> {
        val k = s * 0.5f
        p.addRoundRect(r, floatArrayOf(k, k, k, k, s * 0.12f, s * 0.12f, k, k), Path.Direction.CW)
      }
      shape == "squircle" -> {
        // Superellipse |x|^4 + |y|^4 = 1.
        val h = s / 2f
        val n = 4.0
        for (i in 0..96) {
          val t = i / 96.0 * 2 * Math.PI
          val ct = Math.cos(t); val st = Math.sin(t)
          val x = h + h * Math.signum(ct) * Math.pow(Math.abs(ct), 2 / n)
          val y = h + h * Math.signum(st) * Math.pow(Math.abs(st), 2 / n)
          if (i == 0) p.moveTo(x.toFloat(), y.toFloat()) else p.lineTo(x.toFloat(), y.toFloat())
        }
        p.close()
      }
      shape.startsWith("corners:") -> {
        val v = shape.removePrefix("corners:").split(',').map { (it.trim().toFloatOrNull() ?: 25f).coerceIn(0f, 50f) / 100f * s }
        val tl = v.getOrElse(0) { s * 0.25f }; val tr = v.getOrElse(1) { tl }
        val br = v.getOrElse(2) { tl }; val bl = v.getOrElse(3) { tl }
        p.addRoundRect(r, floatArrayOf(tl, tl, tr, tr, br, br, bl, bl), Path.Direction.CW)
      }
      else -> p.addOval(r, Path.Direction.CW)
    }
    return p
  }
}
