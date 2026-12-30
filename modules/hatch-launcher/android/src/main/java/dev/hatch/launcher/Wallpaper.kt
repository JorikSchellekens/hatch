package dev.hatch.launcher

import android.Manifest
import android.app.ActivityManager
import android.app.WallpaperManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ColorSpace
import android.graphics.drawable.BitmapDrawable
import android.os.Build
import android.os.Environment
import java.nio.ByteBuffer

/**
 * The still home wallpaper as pixels, for the bar's glass (app/src/glass). It needs nothing Hatch
 * does not already ask for: "All files access" on Android 11 and later, storage on Android 10.
 * Without it Android 13 hands out its own default picture instead of saying no, so the access is
 * checked first. A live wallpaper has no picture: Android would answer with the default one.
 */
object Wallpaper {
  fun id(context: Context): Int = try {
    WallpaperManager.getInstance(context).getWallpaperId(WallpaperManager.FLAG_SYSTEM)
  } catch (e: Throwable) {
    -1
  }

  private fun mayRead(context: Context): Boolean =
    if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
    else context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

  /** How much Android enlarges the home wallpaper about the middle of the screen (it does since Android 11). */
  private fun zoom(): Float = try {
    val r = Resources.getSystem()
    val id = r.getIdentifier("config_wallpaperMaxScale", "dimen", "android")
    if (id == 0) 1f else r.getFloat(id).coerceIn(1f, 2f)
  } catch (e: Throwable) {
    1f
  }

  fun picture(context: Context, maxHeight: Int): Map<String, Any?> {
    val wm = WallpaperManager.getInstance(context)
    var pixels: Map<String, Any?>? = null
    val state = when {
      wm.wallpaperInfo != null -> "live"
      !mayRead(context) -> "noAccess"
      else -> try {
        pixels = decode(wm, maxHeight.coerceIn(256, 4096))?.let(::pixelsOf)
        if (pixels == null) "unreadable" else "still"
      } catch (e: SecurityException) {
        "noAccess"
      } catch (e: Throwable) { // out of memory included: the bar is then a plain pill
        "unreadable"
      }
    }
    return mapOf(
      "state" to state,
      "id" to id(context),
      "zoom" to zoom().toDouble(),
      "sdk" to Build.VERSION.SDK_INT,
      "lowRam" to (context.getSystemService(ActivityManager::class.java)?.isLowRamDevice == true),
      "picture" to pixels,
    )
  }

  /** At most maxHeight tall. It never holds the full size: BitmapFactory skips rows while it reads. */
  private fun decode(wm: WallpaperManager, maxHeight: Int): Bitmap? {
    val file = wm.getWallpaperFile(WallpaperManager.FLAG_SYSTEM)
    // No file: nobody has chosen a wallpaper, and what shows is the phone's own.
    val read: Bitmap = (if (file == null) (wm.builtInDrawable as? BitmapDrawable)?.bitmap else file.use {
      val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFileDescriptor(it.fileDescriptor, null, o)
      o.inJustDecodeBounds = false
      o.inSampleSize = 1
      while (o.outHeight / (o.inSampleSize * 2) >= maxHeight) o.inSampleSize *= 2
      o.inPreferredConfig = Bitmap.Config.ARGB_8888
      o.inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB)
      BitmapFactory.decodeFileDescriptor(it.fileDescriptor, null, o)
    }) ?: return null
    if (read.height <= maxHeight) return read
    return Bitmap.createScaledBitmap(read, maxOf(1, read.width * maxHeight / read.height), maxHeight, true)
  }

  /** RGBA, alpha multiplied in: what Skia's MakeImage takes as RGBA_8888, Premul. */
  fun pixelsOf(bitmap: Bitmap): Map<String, Any?> {
    val b = if (bitmap.config == Bitmap.Config.ARGB_8888 && bitmap.rowBytes == bitmap.width * 4) bitmap else bitmap.copy(Bitmap.Config.ARGB_8888, false)
    val bytes = ByteArray(b.width * b.height * 4)
    b.copyPixelsToBuffer(ByteBuffer.wrap(bytes))
    return mapOf("width" to b.width, "height" to b.height, "bytes" to bytes)
  }
}
