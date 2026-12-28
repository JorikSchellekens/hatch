package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/**
 * Sharing apps (SPEC 6.5). Share (a link) is SharedApps.shareLink.
 *
 * Share as file: the same .hatch zip as "<App>.hatch" through the Android share
 * sheet (which includes Quick Share for a phone next to you, no internet
 * needed). ImportActivity opens .hatch files. The receive prompt and the home
 * screen offer below serve files and links.
 */
object Share {
  private const val TAG = "HatchShare"
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  // ---- apps changed ----

  private val appsChanged = mutableListOf<(String) -> Unit>()
  fun onAppsChanged(fn: (String) -> Unit): () -> Unit {
    synchronized(appsChanged) { appsChanged.add(fn) }
    return { synchronized(appsChanged) { appsChanged.remove(fn) } }
  }

  fun emitAppsChanged(id: String) {
    val copy = synchronized(appsChanged) { appsChanged.toList() }
    copy.forEach { runCatching { it(id) } }
  }

  private fun appName(id: String) = ReceivedApps.nameOf(HatchPaths.appDir(id), id)

  // ---- Hatch links opened from inside Hatch ----

  /** Hatch's link host (AndroidManifest: the verified App Link for /a/ and /j/). */
  const val LINK_HOST = "hatch.mempoolsurfer.com"

  /**
   * The activity that receives a Hatch link: ShareLinkActivity for an app
   * (/a/), JoinActivity for a group invite (/j/), else null. Used when a
   * mini-app opens a link, so the receive flow opens even where Android
   * would hand the URL to the browser.
   */
  fun linkActivity(link: String): Class<out Activity>? {
    val uri = try {
      android.net.Uri.parse(link)
    } catch (_: Exception) {
      return null
    }
    if (uri.scheme != "https" || uri.host != LINK_HOST) return null
    val path = uri.path ?: return null
    return when {
      path.startsWith("/a/") -> ShareLinkActivity::class.java
      path.startsWith("/j/") -> JoinActivity::class.java
      else -> null
    }
  }

  /**
   * A link opened before Hatch has its folder (a new phone): Hatch's own window asks for that one
   * thing, then opens the link again (app/src/onboarding/FirstRun.tsx). True when it took over.
   */
  fun folderFirst(activity: Activity, link: String): Boolean {
    if (android.os.Environment.isExternalStorageManager()) return false
    val main = activity.packageManager.getLaunchIntentForPackage(activity.packageName) ?: return false
    activity.startActivity(main.setAction(android.content.Intent.ACTION_VIEW).setData(android.net.Uri.parse(link)))
    activity.finish()
    return true
  }

  // ---- share as file ----

  fun shareFile(activity: Activity, appId: String) {
    val name = appName(appId)
    val safe = name.replace(Regex("[^A-Za-z0-9 ._-]"), "").trim().ifEmpty { appId }
    val dir = File(activity.cacheDir, "hatch-share").apply { deleteRecursively(); mkdirs() }
    val out = File(dir, "$safe.hatch")
    ReceivedApps.pack(appId, out)
    // expo-sharing's provider is in the app manifest and covers cacheDir.
    val uri = FileProvider.getUriForFile(activity, activity.packageName + ".SharingFileProvider", out)
    val send = Intent(Intent.ACTION_SEND).apply {
      type = "application/octet-stream"
      putExtra(Intent.EXTRA_STREAM, uri)
      putExtra(Intent.EXTRA_TITLE, out.name)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    activity.startActivity(Intent.createChooser(send, Copy.sendTitle(name)))
  }

  // ---- a shared home screen (SPEC 6.5) ----

  private val homeShared = mutableListOf<() -> Unit>()
  /** Called after the owner chose to try a shared home; HomeHost asks hatchd to switch. */
  fun onHomeShared(fn: () -> Unit): () -> Unit {
    synchronized(homeShared) { homeShared.add(fn) }
    return { synchronized(homeShared) { homeShared.remove(fn) } }
  }

  /** Where an accepted home waits for hatchd: <root>/.incoming/home (offer.json says who and how). */
  fun incomingHome(): File = File(HatchPaths.root, ".incoming/home")

  /**
   * "Sam sent you their home screen. Try it?" Never switched silently: Try it
   * keeps the owner's layout, Use their layout too takes the sender's, Not now
   * drops it. On yes: the package moves to .incoming/home, home's saved
   * permission answers are cleared (they were given to the old code), and
   * hatchd swaps the code in as one change with Go back.
   */
  private fun offerHome(activity: Activity, pkg: ReceivedApps.Package, from: String?, done: (String?) -> Unit) {
    var answered = false
    fun accept(keepLayout: Boolean) {
      answered = true
      try {
        val dest = incomingHome()
        dest.deleteRecursively()
        dest.parentFile?.mkdirs()
        if (!pkg.dir.renameTo(dest)) {
          pkg.dir.copyRecursively(dest, overwrite = true)
          pkg.dir.deleteRecursively()
        }
        File(dest, "offer.json").writeText(
          JSONObject().put("from", from ?: "").put("keepLayout", keepLayout).put("at", System.currentTimeMillis()).toString()
        )
        Grants.revoke(activity, "home", null)
        Dialogs.toast(activity, Copy.RECEIVE_HOME_TRYING)
        val copy = synchronized(homeShared) { homeShared.toList() }
        copy.forEach { runCatching { it() } }
        done("home")
      } catch (e: Exception) {
        Log.e(TAG, "could not stage the shared home", e)
        pkg.dir.deleteRecursively()
        Dialogs.toast(activity, Copy.RECEIVE_NO_FILES)
        done(null)
      }
    }
    Dialogs.builder(activity)
      .setTitle(if (from != null) Copy.receiveHomeTitle(from) else Copy.RECEIVE_HOME_FILE_TITLE)
      .setMessage(Copy.RECEIVE_HOME_BODY)
      .setPositiveButton(Copy.RECEIVE_HOME_TRY) { _, _ -> accept(true) }
      .setNeutralButton(Copy.RECEIVE_HOME_THEIR_LAYOUT) { _, _ -> accept(false) }
      .setNegativeButton(Copy.RECEIVE_HOME_NO) { _, _ -> }
      .setOnDismissListener {
        if (!answered) {
          pkg.dir.deleteRecursively()
          done(null)
        }
      }
      .show()
  }

  /** Asks the receive question for an unpacked app and installs it on "Add it". */
  fun offer(activity: Activity, pkg: ReceivedApps.Package, from: String?, done: (String?) -> Unit = {}) {
    if (pkg.id == "home") return offerHome(activity, pkg, from, done)
    // Apps from links never get here (ShareLinkActivity asks before fetching): this is a .hatch file.
    val title = Copy.receiveFileTitle(pkg.name)
    val body = Copy.RECEIVE_FILE_BODY
    var answered = false
    Dialogs.builder(activity)
      .setTitle(title)
      .setMessage(body)
      .setPositiveButton(Copy.RECEIVE_ADD) { _, _ ->
        answered = true
        try {
          val id = ReceivedApps.install(activity, pkg, from ?: "")
          Dialogs.toast(activity, Copy.receiveAdded(pkg.name))
          Journal.note("share", id, "done", more = mapOf("what" to "file"))
          emitAppsChanged(id)
          Instances.scheduleSpare()
          done(id)
        } catch (e: Exception) {
          Log.e(TAG, "install failed", e)
          Journal.failed("share", pkg.id, e, mapOf("what" to "file"))
          pkg.dir.deleteRecursively()
          Dialogs.toast(activity, Copy.RECEIVE_NO_FILES)
          done(null)
        }
      }
      .setNegativeButton(Copy.RECEIVE_NO) { _, _ -> }
      .setOnDismissListener {
        if (!answered) {
          pkg.dir.deleteRecursively()
          done(null)
        }
      }
      .show()
  }

  /** Unpack a .hatch from a content Uri and offer it (ImportActivity). */
  fun importUri(activity: Activity, uri: android.net.Uri, done: (String?) -> Unit) {
    scope.launch {
      val pkg = try {
        kotlinx.coroutines.withContext(Dispatchers.IO) {
          activity.contentResolver.openInputStream(uri)!!.use { ReceivedApps.unpack(activity, it) }
        }
      } catch (e: Exception) {
        Log.w(TAG, "import failed", e)
        Journal.failed("share", null, e, mapOf("what" to "file"))
        null
      }
      if (pkg == null) {
        Dialogs.toast(activity, Copy.RECEIVE_BAD_FILE)
        done(null)
      } else {
        offer(activity, pkg, null, done)
      }
    }
  }
}
