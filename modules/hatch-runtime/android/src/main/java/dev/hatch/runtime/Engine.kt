package dev.hatch.runtime

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.security.SecureRandom

/**
 * The Hatch engine in v1 is Termux plus hatchd (SPEC 1, 4.3, 5).
 *
 * Termux only takes RUN_COMMAND from other apps after allow-external-apps=true
 * is set inside Termux (checked 2026-12-05 against Termux 0.118.3 and its
 * RUN_COMMAND wiki: no other way to set it), and the caller needs the
 * dangerous permission com.termux.permission.RUN_COMMAND granted at runtime.
 */
object Engine {
  const val TERMUX = "com.termux"
  const val RUN_COMMAND_PERMISSION = "com.termux.permission.RUN_COMMAND"
  private const val PREFIX = "/data/data/com.termux/files/usr"
  private const val HOME = "/data/data/com.termux/files/home"
  private const val ASSETS = "engine"

  val engineDir: File get() = File(HatchPaths.root, "engine")
  val tokenFile: File get() = File(HatchPaths.root, ".token")

  /**
   * installed, versionName, playBuild (the outdated Play Store build, which
   * Hatch asks to swap), permission (RUN_COMMAND granted to Hatch).
   */
  fun termuxStatus(context: Context): Map<String, Any?> {
    val pm = context.packageManager
    val info = try {
      pm.getPackageInfo(TERMUX, 0)
    } catch (_: PackageManager.NameNotFoundException) {
      null
    }
    val version = info?.versionName ?: ""
    return mapOf(
      "installed" to (info != null),
      "versionName" to version,
      // Play builds are versioned "googleplay.<date>"; GitHub and F-Droid use "0.118.3" and "+github" suffixes.
      "playBuild" to version.startsWith("googleplay"),
      "permission" to (context.checkSelfPermission(RUN_COMMAND_PERMISSION) == PackageManager.PERMISSION_GRANTED),
      "setupStatus" to readSetupStatus()
    )
  }

  private fun readSetupStatus(): String? = try {
    File(engineDir, "status.json").takeIf { it.isFile }?.readText()
  } catch (_: Exception) {
    null
  }

  /** The random token hatchd checks on every connection; created on first run. */
  fun token(): String {
    val f = tokenFile
    if (f.isFile) {
      val t = f.readText().trim()
      if (t.length >= 32) return t
    }
    val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
    val t = bytes.joinToString("") { "%02x".format(it) }
    f.parentFile?.mkdirs()
    f.writeText(t)
    return t
  }

  /**
   * Copies assets/engine (hatchd, setup.sh, start.sh) to /sdcard/Hatch/engine
   * and sdk/miniapp-CLAUDE.md to /sdcard/Hatch/apps/CLAUDE.md. Runs on every
   * start, so an updated APK always brings the matching engine and rules.
   */
  fun installFiles(context: Context): Int {
    var n = 0
    val am = context.assets
    fun copy(asset: String, dest: File) {
      val children = am.list(asset) ?: emptyArray()
      if (children.isEmpty()) {
        dest.parentFile?.mkdirs()
        val bytes = am.open(asset).use { it.readBytes() }
        if (!dest.isFile || !dest.readBytes().contentEquals(bytes)) {
          dest.writeBytes(bytes)
          n++
        }
        return
      }
      dest.mkdirs()
      for (c in children) copy("$asset/$c", File(dest, c))
    }
    if ((am.list(ASSETS) ?: emptyArray()).isNotEmpty()) copy(ASSETS, engineDir)
    try {
      copy("miniapp-CLAUDE.md", File(HatchPaths.apps, "CLAUDE.md"))
      copy("sdk", File(HatchPaths.root, "sdk"))
    } catch (_: Exception) {
    }
    return n
  }

  /** Runs a command in Termux through its RUN_COMMAND service (needs the permission and allow-external-apps). */
  fun runCommand(context: Context, path: String, args: List<String>, background: Boolean, workdir: String?) {
    val intent = Intent("com.termux.RUN_COMMAND").apply {
      component = ComponentName(TERMUX, "com.termux.app.RunCommandService")
      putExtra("com.termux.RUN_COMMAND_PATH", path)
      putExtra("com.termux.RUN_COMMAND_ARGUMENTS", args.toTypedArray())
      putExtra("com.termux.RUN_COMMAND_WORKDIR", workdir ?: HOME)
      putExtra("com.termux.RUN_COMMAND_BACKGROUND", background)
      putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
    }
    if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
  }

  /** Starts (or restarts) hatchd: start.sh syncs hatchd from /sdcard/Hatch/engine, takes the wake lock, detaches. */
  fun startHatchd(context: Context, restart: Boolean) {
    val script = "$HOME/.hatch/start.sh"
    runCommand(context, "$PREFIX/bin/bash", listOf(script) + (if (restart) listOf("--restart") else emptyList()), true, HOME)
  }

  fun openTermux(context: Context): Boolean {
    val intent = context.packageManager.getLaunchIntentForPackage(TERMUX) ?: return false
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
    return true
  }
}
