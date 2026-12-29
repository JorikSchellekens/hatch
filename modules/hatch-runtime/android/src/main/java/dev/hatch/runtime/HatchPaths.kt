package dev.hatch.runtime

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import java.io.File

object HatchPaths {
  val root: File get() = File(Environment.getExternalStorageDirectory(), "Hatch")
  val apps: File get() = File(root, "apps")
  val logs: File get() = File(root, "logs")
  fun appDir(id: String): File = File(apps, id)
  fun bundle(id: String): File = File(appDir(id), "dist/app.js")

  /** May Hatch reach its folder: Android 11 and later have a switch for it, Android 10 the storage permission. */
  fun allowed(context: Context): Boolean =
    if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
    else context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

  /** App ids are folder names: keep them to a safe slug so they cannot escape apps/. */
  fun isValidId(id: String): Boolean = Regex("^[a-z0-9][a-z0-9._-]{0,63}$").matches(id)
}
