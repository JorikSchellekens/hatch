package dev.hatch.personal

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import android.media.ExifInterface
import dev.hatch.runtime.Grants
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File

/**
 * hatch.photos: the system photo picker. The person chooses the photos, so
 * Hatch needs no storage or media permission at all. Gated by the "photos"
 * grant (per app, native).
 *
 * Picked photos stay readable: Hatch takes a persistable read grant on each
 * one (where the picker allows it), and remembers which photos each app
 * picked, so `read` only opens photos that app was given.
 */
class HatchPhotosModule : Module() {
  private val ctx: Context get() = Access.context(appContext)

  override fun definition() = ModuleDefinition {
    Name("HatchPhotos")

    /** Opens the photo picker. Resolves with what was picked ([] if the person backed out). */
    AsyncFunction("pick") Coroutine { appId: String, max: Int ->
      val id = Access.require(appContext, appId, Grants.PHOTOS)
      val activity = Access.componentActivity(appContext, id, "ERR_PHOTOS")
      val request = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
      val limit = max.coerceIn(1, maxPick())
      val uris: List<Uri> = try {
        if (limit == 1) listOfNotNull(Access.launch(activity, ActivityResultContracts.PickVisualMedia(), request))
        else Access.launch(activity, ActivityResultContracts.PickMultipleVisualMedia(limit), request)
      } catch (e: Exception) {
        throw CodedException("ERR_PHOTOS", "The photo picker did not open: ${e.message}", e)
      }
      withContext(Dispatchers.IO) {
        uris.map { uri ->
          try {
            ctx.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
          } catch (_: Exception) {
            // Not persistable: readable while Hatch runs.
          }
          picked(ctx, id, add = uri.toString())
          describe(ctx, uri)
        }
      }
    }

    /** The photo's bytes as base64 (the facade turns them into a Uint8Array). Only photos this app picked. */
    AsyncFunction("read") Coroutine { appId: String, uri: String ->
      val id = Access.require(appContext, appId, Grants.PHOTOS)
      if (uri !in picked(ctx, id)) throw CodedException("ERR_PHOTOS_NOT_PICKED", "Apps can only read photos the person picked for them", null)
      withContext(Dispatchers.IO) {
        val read: ByteArray? = try {
          ctx.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() }
        } catch (_: Exception) {
          null
        }
        val bytes = read ?: throw CodedException("ERR_PHOTOS_GONE", "That photo is no longer on the phone", null)
        if (bytes.size > MAX_READ) throw CodedException("ERR_PHOTOS_TOO_BIG", "That photo is too big to read (over 20 MB)", null)
        Base64.encodeToString(bytes, Base64.NO_WRAP)
      }
    }

    /** Forgets a picked photo (and Hatch's read grant on it). */
    AsyncFunction("forget") Coroutine { appId: String, uri: String ->
      val id = Access.require(appContext, appId, Grants.PHOTOS)
      withContext(Dispatchers.IO) {
        picked(ctx, id, remove = uri)
        // Keep Hatch's grant if another app still uses this photo.
        val elsewhere = File(ctx.filesDir, "hatch/photos").listFiles()?.any { it.isFile && uri in readList(it) } == true
        if (!elsewhere) {
          try {
            ctx.contentResolver.releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION)
          } catch (_: Exception) {
          }
        }
        true
      }
    }
  }

  companion object {
    private const val MAX_READ = 20 * 1024 * 1024
    private const val MAX_REMEMBERED = 2000

    fun maxPick(): Int = try {
      MediaStore.getPickImagesMaxLimit()
    } catch (_: Throwable) {
      100
    }

    fun describe(ctx: Context, uri: Uri): Map<String, Any?> {
      var name: String? = null
      var size: Double? = null
      try {
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
          if (c.moveToFirst()) {
            name = c.getString(0)
            size = if (c.isNull(1)) null else c.getLong(1).toDouble()
          }
        }
      } catch (_: Exception) {
      }
      var width = 0
      var height = 0
      try {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, o) }
        width = o.outWidth
        height = o.outHeight
      } catch (_: Exception) {
      }
      var takenAt: Double? = null
      try {
        ctx.contentResolver.openInputStream(uri)?.use { s ->
          val exif = ExifInterface(s)
          val o = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
          if (o == ExifInterface.ORIENTATION_ROTATE_90 || o == ExifInterface.ORIENTATION_ROTATE_270 ||
            o == ExifInterface.ORIENTATION_TRANSPOSE || o == ExifInterface.ORIENTATION_TRANSVERSE
          ) {
            width = height.also { height = width }
          }
          takenAt = exifTime(exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) ?: exif.getAttribute(ExifInterface.TAG_DATETIME))
        }
      } catch (_: Exception) {
      }
      return mapOf(
        "uri" to uri.toString(),
        "name" to name,
        "mimeType" to ctx.contentResolver.getType(uri),
        "width" to width.toDouble(),
        "height" to height.toDouble(),
        "size" to size,
        "takenAt" to takenAt,
      )
    }

    /** EXIF "2024:05:01 13:45:10" (local time, no zone) as epoch ms in this phone's zone. */
    fun exifTime(v: String?): Double? = try {
      if (v == null) null
      else java.time.LocalDateTime.parse(v.trim(), java.time.format.DateTimeFormatter.ofPattern("yyyy:MM:dd HH:mm:ss"))
        .atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli().toDouble()
    } catch (_: Exception) {
      null
    }

    private fun readList(f: File): List<String> = try {
      val a = JSONArray(f.readText())
      (0 until a.length()).map { a.getString(it) }
    } catch (_: Exception) {
      emptyList()
    }

    private fun file(ctx: Context, appId: String) = File(ctx.filesDir, "hatch/photos/$appId.json").apply { parentFile?.mkdirs() }

    /** Photos an app picked (uris), newest last. Hatch's private storage. */
    @Synchronized
    fun picked(ctx: Context, appId: String, add: String? = null, remove: String? = null): List<String> {
      val f = file(ctx, appId)
      val list = ArrayList(if (f.isFile) readList(f) else emptyList())
      if (add != null || remove != null) {
        add?.let { list.remove(it); list.add(it) }
        remove?.let { list.remove(it) }
        while (list.size > MAX_REMEMBERED) list.removeAt(0)
        f.writeText(JSONArray(list).toString())
      }
      return list
    }
  }
}
