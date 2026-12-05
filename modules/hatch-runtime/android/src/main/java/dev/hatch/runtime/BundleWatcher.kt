package dev.hatch.runtime

import android.os.FileObserver
import android.os.Handler
import android.os.Looper
import java.io.File

/**
 * Watches <app>/dist for changes to app.js and calls [onChange] once things go
 * quiet for [debounceMs]. The dist folder may not exist yet, so the app folder
 * is watched too and the dist watcher is (re)attached when dist appears.
 */
class BundleWatcher(
  private val appId: String,
  private val debounceMs: Long = 150,
  private val onChange: (String) -> Unit
) {
  private val handler = Handler(Looper.getMainLooper())
  private val fire = Runnable { onChange(appId) }
  private var distObserver: FileObserver? = null
  private var appObserver: FileObserver? = null

  private val distMask = FileObserver.CLOSE_WRITE or FileObserver.MOVED_TO or
    FileObserver.CREATE or FileObserver.DELETE
  private val appMask = FileObserver.CREATE or FileObserver.MOVED_TO or FileObserver.DELETE_SELF

  fun start() {
    stop()
    val appDir = HatchPaths.appDir(appId)
    appObserver = object : FileObserver(appDir, appMask) {
      override fun onEvent(event: Int, path: String?) {
        if (path == "dist") handler.post { attachDist(); schedule() }
      }
    }.also { it.startWatching() }
    attachDist()
  }

  private fun attachDist() {
    distObserver?.stopWatching()
    val dist = File(HatchPaths.appDir(appId), "dist")
    if (!dist.isDirectory) { distObserver = null; return }
    distObserver = object : FileObserver(dist, distMask) {
      override fun onEvent(event: Int, path: String?) {
        if (path == "app.js") schedule()
      }
    }.also { it.startWatching() }
  }

  private fun schedule() {
    handler.removeCallbacks(fire)
    handler.postDelayed(fire, debounceMs)
  }

  fun stop() {
    handler.removeCallbacks(fire)
    distObserver?.stopWatching(); distObserver = null
    appObserver?.stopWatching(); appObserver = null
  }
}
