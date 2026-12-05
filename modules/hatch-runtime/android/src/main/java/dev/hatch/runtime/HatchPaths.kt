package dev.hatch.runtime

import android.os.Environment
import java.io.File

object HatchPaths {
  val root: File get() = File(Environment.getExternalStorageDirectory(), "Hatch")
  val apps: File get() = File(root, "apps")
  val logs: File get() = File(root, "logs")
  fun appDir(id: String): File = File(apps, id)
  fun bundle(id: String): File = File(appDir(id), "dist/app.js")

  /** App ids are folder names: keep them to a safe slug so they cannot escape apps/. */
  fun isValidId(id: String): Boolean = Regex("^[a-z0-9][a-z0-9._-]{0,63}$").matches(id)
}
