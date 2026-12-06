package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.widget.EditText
import android.widget.FrameLayout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Opens an invite link (SPEC 6.10): https://hatch.mempoolsurfer.com/j/<id>#<invite>.
 * "Jorik invited you to Trip to Lisbon" with Join / Not now. Join asks a member
 * who is online to let this phone in (blind pairing), gets the app from the
 * group's phones (not from a server), installs it locked like any app from
 * someone else, ties the group to it, and opens it. Transparent: only dialogs show.
 */
class JoinActivity : Activity() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState != null) return
    val link = intent?.dataString
    if (link == null || !GroupsEngine.available(this)) {
      if (link != null) Dialogs.toast(this, Copy.JOIN_UNAVAILABLE)
      finish()
      return
    }
    scope.launch {
      val peek = try {
        JSONObject(GroupsEngine.call(this@JoinActivity, "peek", JSONArray().put(link), null))
      } catch (e: Exception) {
        Dialogs.toast(this@JoinActivity, Copy.JOIN_BAD_LINK)
        finish()
        return@launch
      }
      ask(link, peek)
    }
  }

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  private fun ask(link: String, peek: JSONObject) {
    val from = peek.optString("from").ifEmpty { null }
    val group = peek.optString("group").ifEmpty { null }
    val app = peek.optString("app").ifEmpty { null }
    val needName = GroupNames.saved(this) == null
    val input = EditText(this).apply {
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
      hint = Copy.JOIN_NAME_HINT
      setText(GroupNames.guess(this@JoinActivity))
    }
    val b = Dialogs.builder(this)
      .setTitle(Copy.joinTitle(from, group))
      .setMessage(if (needName) Copy.joinBody(app) + "\n\n" + Copy.JOIN_NAME_ASK else Copy.joinBody(app))
      .setPositiveButton(Copy.JOIN_YES) { _, _ ->
        if (needName) GroupNames.save(this, input.text.toString())
        join(link, from, group)
      }
      .setNegativeButton(Copy.JOIN_NO) { _, _ -> finish() }
      .setOnCancelListener { finish() }
    if (needName) b.setView(FrameLayout(this).apply {
      val pad = (20 * resources.displayMetrics.density).toInt()
      setPadding(pad, 0, pad, 0)
      addView(input)
    })
    b.show()
  }

  private fun join(link: String, from: String?, group: String?) {
    val progress: AlertDialog = Dialogs.builder(this)
      .setTitle(Copy.joining(group))
      .setMessage(Copy.JOIN_CONNECTING)
      .setCancelable(false)
      .setNegativeButton(Copy.JOIN_LATER) { _, _ -> finish() }
      .show()
    scope.launch {
      val slow = launch {
        delay(6000)
        progress.setMessage(Copy.JOIN_WAITING)
      }
      try {
        GroupsEngine.call(this@JoinActivity, "setMe", JSONArray().put(JSONObject().put("name", GroupNames.saved(this@JoinActivity) ?: GroupNames.guess(this@JoinActivity))), null)
        val info = JSONObject(GroupsEngine.call(this@JoinActivity, "join", JSONArray().put(link).put(JSONObject().put("timeout", 150_000)), null))
        val groupId = info.getString("id")
        progress.setMessage(Copy.JOIN_GETTING_APP)
        val id = installApp(groupId, from ?: info.optJSONArray("members")?.let { creatorName(it) } ?: "")
        GroupsEngine.call(this@JoinActivity, "bind", JSONArray().put(groupId).put(id), null)
        GroupsCatchUp.schedule(this@JoinActivity)
        slow.cancel()
        progress.dismiss()
        Dialogs.toast(this@JoinActivity, Copy.joined(info.optString("name")))
        Share.emitAppsChanged(id)
        HatchRuntimeModule.openMiniApp(this@JoinActivity, id, null, null)
        finish()
      } catch (e: Exception) {
        Log.w(TAG, "join failed: ${e.message}")
        slow.cancel()
        progress.dismiss()
        val nobody = (e as? GroupsEngine.GroupsException)?.code == "NOBODY_ONLINE" || e is kotlinx.coroutines.TimeoutCancellationException
        Dialogs.builder(this@JoinActivity)
          .setTitle(if (nobody) Copy.JOIN_NOBODY_TITLE else Copy.JOIN_FAILED_TITLE)
          .setMessage(if (nobody) Copy.JOIN_NOBODY_BODY else Copy.JOIN_FAILED_BODY)
          .setPositiveButton(Copy.JOIN_RETRY) { _, _ -> join(link, from, group) }
          .setNegativeButton(Copy.JOIN_LATER) { _, _ -> finish() }
          .setOnCancelListener { finish() }
          .show()
      }
    }
  }

  private fun creatorName(members: JSONArray): String? {
    for (i in 0 until members.length()) {
      val m = members.optJSONObject(i) ?: continue
      if (m.optBoolean("creator")) return m.optString("name").ifEmpty { null }
    }
    return null
  }

  /** Waits for the app record, downloads it from the group's phones, installs it locked. */
  private suspend fun installApp(groupId: String, from: String): String {
    val t0 = System.currentTimeMillis()
    while (true) {
      val app = GroupsEngine.call(this, "appInfo", JSONArray().put(groupId), null)
      if (app != "null") break
      if (System.currentTimeMillis() - t0 > 120_000) throw IllegalStateException("the app did not arrive")
      delay(1000)
    }
    val got = JSONObject(GroupsEngine.call(this, "getApp", JSONArray().put(groupId), null))
    return withContext(Dispatchers.IO) {
      val pkg = File(got.getString("path")).inputStream().use { ReceivedApps.unpack(this@JoinActivity, it) }
      val id = ReceivedApps.install(this@JoinActivity, pkg, from)
      Groups.markGroupApp(id, groupId, got.optString("version"))
      id
    }
  }

  companion object {
    private const val TAG = "HatchJoin"
  }
}

/** The name friends see in groups. Asked once, on the first join. */
object GroupNames {
  private fun prefs(c: Context) = c.getSharedPreferences("hatch-groups", Context.MODE_PRIVATE)

  fun saved(c: Context): String? = prefs(c).getString("name", null)?.takeIf { it.isNotBlank() }

  fun save(c: Context, name: String) {
    val n = name.trim().take(40)
    if (n.isNotEmpty()) prefs(c).edit().putString("name", n).apply()
  }

  /** "Jorik's S22 Ultra" -> "Jorik"; otherwise empty, so the person types it. */
  fun guess(c: Context): String {
    val device = Settings.Global.getString(c.contentResolver, Settings.Global.DEVICE_NAME) ?: return ""
    val m = Regex("^(.+?)['’]s ").find(device) ?: return ""
    return m.groupValues[1].trim().take(40)
  }
}

/** Group apps on this phone: app.json gets "group": {id, version} (read by the host). */
object Groups {
  fun markGroupApp(appId: String, groupId: String, version: String) {
    val f = File(HatchPaths.appDir(appId), "app.json")
    try {
      val json = JSONObject(f.readText())
      json.put("group", JSONObject().put("id", groupId).put("version", version).put("code", GroupApps.codeVersion(appId) ?: ""))
      f.writeText(json.toString(2))
    } catch (_: Exception) {
    }
  }
}
