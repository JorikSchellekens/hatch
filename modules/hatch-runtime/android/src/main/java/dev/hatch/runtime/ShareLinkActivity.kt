package dev.hatch.runtime

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Opens a Hatch link (design/SHARING.md): https://hatch.mempoolsurfer.com/a/<id>#<payload>
 * (/j/ for an invite from an older Hatch).
 *
 * What is here already opens. Everything else is a question: home shows it ([Invites]).
 *
 * Before Hatch has its folder the link waits ([WaitingLink]) and Hatch opens to ask for that.
 * Transparent: nothing of its own shows.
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
    scope.launch {
      val peek = try {
        JSONObject(GroupsEngine.call(this@ShareLinkActivity, "linkPeek", JSONArray().put(link), null))
      } catch (e: Exception) {
        Dialogs.toast(this@ShareLinkActivity, Copy.LINK_BAD)
        finish()
        return@launch
      }
      if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
        WaitingLink.save(this@ShareLinkActivity, link, text(peek, "name"), text(peek, "from"), text(peek, "group"))
        packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
        finish()
        return@launch
      }
      WaitingLink.clear(this@ShareLinkActivity)
      val here = peek.optJSONObject("here")
      val tried = if (peek.optString("kind") == "group") null else SharedApps.fromLink(this@ShareLinkActivity, link)
      when {
        here != null && HatchPaths.isValidId(here.optString("appId")) -> open(here.getString("appId"), here.getString("group"))
        tried != null -> open(tried)
        else -> {
          Invites.offer(this@ShareLinkActivity, link, peek)
          finish()
        }
      }
    }
  }

  private fun text(o: JSONObject, k: String) = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  private fun open(appId: String, group: String? = null) {
    // The app opens on the group it was invited to (useOpenTarget: {group}).
    HatchRuntimeModule.openMiniApp(this, appId, null, null, open = group?.let { JSONObject().put("group", it).toString() })
    finish()
  }
}

/**
 * A link tapped before Hatch was set up. First run reads it to say what is waiting ({name, from,
 * group}: only what the link says) and opens it when it is done (HatchShare.waitingLink, openWaitingLink).
 */
object WaitingLink {
  private fun prefs(c: Context) = c.getSharedPreferences("hatch-waiting-link", Context.MODE_PRIVATE)

  fun save(c: Context, link: String, name: String?, from: String?, group: String?) =
    prefs(c).edit().putString("link", link).putString("name", name).putString("from", from).putString("group", group).apply()

  fun clear(c: Context) = prefs(c).edit().clear().apply()

  fun about(c: Context): Map<String, String?>? {
    val p = prefs(c)
    if (p.getString("link", null) == null) return null
    return listOf("name", "from", "group").associateWith { p.getString(it, null) }
  }

  fun open(activity: Activity): Boolean {
    val link = prefs(activity).getString("link", null) ?: return false
    activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setClass(activity, ShareLinkActivity::class.java))
    return true
  }
}
