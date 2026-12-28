package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Opens a share link (SPEC 6.5): https://hatch.mempoolsurfer.com/a/<id>#<payload>.
 * "Jorik shared Tip Splitter. Add it?" with Add it / Not now. Add fetches the
 * app from the sender's phone with progress, installs it locked and follows the
 * link (SharedApps.installFromLink). If the sender's phone cannot be reached:
 * says so, with Try again. Transparent: only dialogs show.
 */
class ShareLinkActivity : Activity() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState != null) return
    val link = intent?.dataString
    if (link == null || !GroupsEngine.available(this)) {
      if (link != null) Dialogs.toast(this, Copy.LINK_UNAVAILABLE)
      finish()
      return
    }
    if (Share.folderFirst(this, link)) return
    scope.launch {
      val peek = try {
        JSONObject(GroupsEngine.call(this@ShareLinkActivity, "sharePeek", JSONArray().put(link), null))
      } catch (e: Exception) {
        Dialogs.toast(this@ShareLinkActivity, Copy.LINK_BAD)
        finish()
        return@launch
      }
      ask(link, peek.optString("from").ifEmpty { null }, peek.optBoolean("known"), peek.optString("name").ifEmpty { null })
    }
  }

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  private fun ask(link: String, from: String?, known: Boolean, name: String?) {
    // The name in a link is a claim anyone can write: trusted only when it is someone in a group here.
    val title = if (from != null && known) Copy.linkTitle(from, name) else Copy.linkTitle(null, name)
    val body = if (from != null && !known) Copy.linkSays(from) + "\n\n" + Copy.RECEIVE_BODY else Copy.RECEIVE_BODY
    Dialogs.builder(this)
      .setTitle(title)
      .setMessage(body)
      .setPositiveButton(Copy.RECEIVE_ADD) { _, _ -> fetch(link, if (known) from else null, name) }
      .setNegativeButton(Copy.LINK_NO) { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .show()
  }

  private fun fetch(link: String, from: String?, name: String?) {
    val progress: AlertDialog = Dialogs.builder(this)
      .setTitle(Copy.linkGetting(name))
      .setMessage(Copy.linkConnecting(from))
      .setCancelable(false)
      .setNegativeButton(Copy.JOIN_LATER) { _, _ -> finish() }
      .show()
    scope.launch {
      try {
        val id = SharedApps.installFromLink(
          this@ShareLinkActivity, link, from,
          onProgress = { pct, size -> runOnUiThread { progress.setMessage(Copy.linkProgress(pct, size)) } },
          onHome = { pkg, sender ->
            progress.dismiss()
            Share.offer(this@ShareLinkActivity, pkg, sender) { finish() }
          },
        ) ?: return@launch
        progress.dismiss()
        Dialogs.toast(this@ShareLinkActivity, Copy.receiveAdded(ReceivedApps.nameOf(HatchPaths.appDir(id), id)))
        HatchRuntimeModule.openMiniApp(this@ShareLinkActivity, id, null, null)
        finish()
      } catch (e: Exception) {
        Log.w(TAG, "fetch failed: ${e.message}")
        Journal.failed("share", null, e, mapOf("what" to "received"))
        progress.dismiss()
        val code = (e as? GroupsEngine.GroupsException)?.code
        if (code == "BAD_LINK" || code == "BAD_SECRET" || code == "STOPPED" || e is SharedApps.NotAnApp) {
          Dialogs.toast(this@ShareLinkActivity, when {
            e is SharedApps.NotAnApp -> Copy.LINK_NOT_AN_APP
            code == "STOPPED" -> Copy.LINK_STOPPED
            else -> Copy.LINK_BAD
          })
          finish()
          return@launch
        }
        val away = code == "NOT_REACHABLE" || e is kotlinx.coroutines.TimeoutCancellationException
        Dialogs.builder(this@ShareLinkActivity)
          .setTitle(if (away) Copy.linkAwayTitle(from) else Copy.JOIN_FAILED_TITLE)
          .setMessage(if (away) Copy.LINK_AWAY_BODY else Copy.JOIN_FAILED_BODY)
          .setPositiveButton(Copy.JOIN_RETRY) { _, _ -> fetch(link, from, name) }
          .setNegativeButton(Copy.JOIN_LATER) { _, _ -> finish() }
          .setOnCancelListener { finish() }
          .show()
      }
    }
  }

  companion object {
    private const val TAG = "HatchShareLink"
  }
}
