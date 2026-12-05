package dev.hatch.runtime

import android.content.Context
import java.io.File

/** The APK carries assets/apps-default/<id>/... (hello, tip-splitter). */
object DefaultApps {
  private const val ASSET_ROOT = "apps-default"

  fun install(context: Context): List<String> {
    val am = context.assets
    val ids = am.list(ASSET_ROOT)?.toList() ?: emptyList()
    val installed = ArrayList<String>()
    HatchPaths.apps.mkdirs()
    for (id in ids) {
      if (!HatchPaths.isValidId(id)) continue
      val dest = HatchPaths.appDir(id)
      if (dest.exists()) continue
      val tmp = File(HatchPaths.apps, ".$id.installing")
      tmp.deleteRecursively()
      copyAssetDir(context, "$ASSET_ROOT/$id", tmp)
      if (tmp.renameTo(dest)) installed.add(id) else tmp.deleteRecursively()
    }
    return installed
  }

  private fun copyAssetDir(context: Context, assetPath: String, dest: File) {
    val am = context.assets
    val children = am.list(assetPath) ?: emptyArray()
    if (children.isEmpty()) {
      dest.parentFile?.mkdirs()
      am.open(assetPath).use { input -> dest.outputStream().use { input.copyTo(it) } }
      return
    }
    dest.mkdirs()
    for (child in children) copyAssetDir(context, "$assetPath/$child", File(dest, child))
  }
}
