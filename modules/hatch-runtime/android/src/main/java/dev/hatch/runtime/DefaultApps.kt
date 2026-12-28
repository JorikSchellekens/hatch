package dev.hatch.runtime

import android.content.Context
import android.util.Log
import java.io.File

/**
 * The APK carries assets/apps-default/<id>/... (home, automations, ...)
 * and assets/apps-default-versions.json (app/plugins/withHatch.js).
 *
 * - A missing app is copied into /sdcard/Hatch/apps/<id>.
 * - Every app's copy is also put in /sdcard/Hatch/.shipped/<id>, with the
 *   versions list last, whenever this APK's list differs from the staged one.
 *   hatchd (hatchd/src/defaults.mjs) then updates apps that are already
 *   installed, keeps layout.json and the owner's changes, and records the
 *   update as one change in the app's history. It needs git, so Kotlin does
 *   not do it.
 */
object DefaultApps {
  private const val TAG = "HatchDefaults"
  private const val ASSET_ROOT = "apps-default"
  private const val VERSIONS = "apps-default-versions.json"
  /**
   * The app's checked icon (.hatch/glyph.json and its pictures, app/plugins/shippedIcons.js):
   * the APK drops asset folders whose name starts with a dot, so it ships under this name.
   */
  private const val ASSET_HATCH = "hatch-dot"

  val shipped: File get() = File(HatchPaths.root, ".shipped")

  /**
   * One at a time: on a new phone Hatch's own window and home both ask for this in the same
   * second, and two copies at once took each other's half-written folders away.
   */
  @Synchronized
  fun install(context: Context): List<String> {
    val am = context.assets
    val ids = am.list(ASSET_ROOT)?.toList() ?: emptyList()
    val installed = ArrayList<String>()
    HatchPaths.apps.mkdirs()
    for (id in ids) {
      if (!HatchPaths.isValidId(id)) continue
      val dest = HatchPaths.appDir(id)
      if (dest.exists()) {
        if (unfinished(context, id, dest)) {
          copyAssetDir(context, "$ASSET_ROOT/$id", dest)
          installed.add(id)
          Log.i(TAG, "finished an unfinished copy of $id")
        }
        continue
      }
      val tmp = File(HatchPaths.apps, ".$id.installing")
      tmp.deleteRecursively()
      copyAssetDir(context, "$ASSET_ROOT/$id", tmp)
      if (tmp.renameTo(dest)) {
        installed.add(id)
        ReceivedApps.markOwn(context, id)
      } else tmp.deleteRecursively()
    }
    try {
      stage(context, ids)
    } catch (e: Exception) {
      Log.w(TAG, "could not stage the shipped apps", e)
    }
    return installed
  }

  /** A copy that was cut short: no built app.js, and nothing in it that differs from this APK's. */
  private fun unfinished(context: Context, id: String, dest: File): Boolean {
    if (File(dest, "dist/app.js").isFile) return false
    return dest.walkTopDown().filter { it.isFile }.all { f ->
      val path = f.relativeTo(dest).path.replaceFirst(Regex("^\\.hatch/"), "$ASSET_HATCH/")
      try {
        context.assets.open("$ASSET_ROOT/$id/$path").use { it.readBytes() }.contentEquals(f.readBytes())
      } catch (_: java.io.IOException) {
        false
      }
    }
  }

  /** Puts this APK's copies in .shipped/ for hatchd. Returns true when it wrote a new set. */
  private fun stage(context: Context, ids: List<String>): Boolean {
    val versions = try {
      context.assets.open(VERSIONS).use { it.readBytes() }
    } catch (_: Exception) {
      return false // an APK built before versions existed
    }
    val list = File(shipped, "versions.json")
    if (list.isFile && list.readBytes().contentEquals(versions)) return false
    shipped.mkdirs()
    list.delete() // hatchd reads nothing while the copies change
    for (id in ids) {
      if (!HatchPaths.isValidId(id)) continue
      val tmp = File(shipped, ".$id.staging")
      tmp.deleteRecursively()
      copyAssetDir(context, "$ASSET_ROOT/$id", tmp)
      val dest = File(shipped, id)
      dest.deleteRecursively()
      if (!tmp.renameTo(dest)) {
        tmp.deleteRecursively()
        return false
      }
    }
    val t = File(shipped, ".versions.json.tmp")
    t.writeBytes(versions)
    if (!t.renameTo(list)) {
      list.writeBytes(versions)
      t.delete()
    }
    Log.i(TAG, "staged ${ids.size} shipped apps")
    return true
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
    for (child in children) copyAssetDir(context, "$assetPath/$child", File(dest, if (child == ASSET_HATCH) ".hatch" else child))
  }
}
