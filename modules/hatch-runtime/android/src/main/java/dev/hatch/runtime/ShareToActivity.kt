package dev.hatch.runtime

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Android "share to" (SPEC 6.6, intents): text, a link or files shared from
 * another Android app go to a Hatch app whose app.json says it takes that type
 * ("handles": {"share": ["text/plain", "image/png", "image/jpeg"]}). One such app: it opens at
 * once; several: the person picks. Files are copied into Hatch's cache first,
 * and the app gets {share: {text?, subject?, uris?, type}} as its open target
 * (useOpenTarget). Transparent: only the picker shows.
 */
class ShareToActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState != null) return
    val type = intent?.type ?: "text/plain"
    val apps = takers(type)
    when {
      apps.isEmpty() -> {
        Dialogs.toast(this, Copy.SHARE_TO_NONE)
        finish()
      }
      apps.size == 1 -> deliver(apps[0].first, type)
      else -> {
        val names = apps.map { it.second }.toTypedArray()
        Dialogs.builder(this)
          .setTitle(Copy.SHARE_TO_PICK)
          .setItems(names) { _, i -> deliver(apps[i].first, type) }
          .setOnCancelListener { finish() }
          .show()
      }
    }
  }

  /** [(appId, name)] of apps that declare this type in handles.share. */
  private fun takers(type: String): List<Pair<String, String>> {
    val out = ArrayList<Pair<String, String>>()
    for (dir in HatchPaths.apps.listFiles() ?: emptyArray()) {
      val id = dir.name
      if (!HatchPaths.isValidId(id) || id == "home") continue
      val m = try { JSONObject(File(dir, "app.json").readText()) } catch (_: Exception) { continue }
      val share = m.optJSONObject("handles")?.optJSONArray("share") ?: continue
      if ((0 until share.length()).any { matches(share.optString(it), type) }) out.add(id to ReceivedApps.nameOf(dir, id))
    }
    return out.sortedBy { it.second.lowercase() }
  }

  private fun matches(pattern: String, type: String): Boolean {
    val (pa, pb) = pattern.lowercase().split('/').let { (it.getOrNull(0) ?: "") to (it.getOrNull(1) ?: "") }
    val (ta, tb) = type.lowercase().split('/').let { (it.getOrNull(0) ?: "") to (it.getOrNull(1) ?: "") }
    return (pa == "*" || pa == ta) && (pb == "*" || pb == tb)
  }

  private fun deliver(appId: String, type: String) {
    try {
      val share = JSONObject().put("type", type)
      intent.getStringExtra(Intent.EXTRA_TEXT)?.let { share.put("text", it.take(100_000)) }
      intent.getStringExtra(Intent.EXTRA_SUBJECT)?.let { share.put("subject", it.take(500)) }
      val uris = streams()
      if (uris.isNotEmpty()) {
        val dir = File(cacheDir, "share-in/$appId/${System.currentTimeMillis()}").apply { mkdirs() }
        val files = JSONArray()
        for ((i, u) in uris.take(20).withIndex()) copy(u, dir, i)?.let { files.put("file://" + it.absolutePath) }
        share.put("uris", files)
      }
      HatchRuntimeModule.openMiniApp(this, appId, null, null, open = JSONObject().put("share", share).toString())
    } catch (e: Exception) {
      Log.w("HatchShareTo", "share to $appId failed", e)
      Dialogs.toast(this, Copy.SHARE_TO_FAILED)
    }
    finish()
  }

  private fun streams(): List<Uri> {
    val i = intent ?: return emptyList()
    @Suppress("DEPRECATION")
    return when (i.action) {
      Intent.ACTION_SEND -> listOfNotNull(
        if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri,
      )
      Intent.ACTION_SEND_MULTIPLE ->
        (if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)) ?: emptyList()
      else -> emptyList()
    }
  }

  /** Copies one shared file into Hatch's cache (at most 64 MB); null when it cannot be read. */
  private fun copy(uri: Uri, dir: File, index: Int): File? {
    val name = (contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    } ?: "file").replace(Regex("[^A-Za-z0-9._-]"), "_").take(80)
    val out = File(dir, "$index-$name")
    return try {
      contentResolver.openInputStream(uri)?.use { input ->
        out.outputStream().use { o ->
          val buf = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > 64L * 1024 * 1024) throw IllegalStateException("too big")
            o.write(buf, 0, n)
          }
        }
      } ?: return null
      out
    } catch (e: Exception) {
      out.delete()
      null
    }
  }
}
