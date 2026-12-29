package dev.hatch.runtime

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.Log
import android.widget.EditText
import android.widget.FrameLayout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Opens a Hatch link (design/SHARING.md): https://hatch.mempoolsurfer.com/a/<id>#<payload>
 * (/j/ for an invite from an older Hatch).
 *
 * An app: "Jorik shared Tip Splitter", Try it / Not now. Try it fetches the app from the sender's
 * phone, installs it locked and opens it, with Keep on screen (MiniAppActivity). A link already
 * tried or kept opens that app.
 *
 * A place in a group: "Jorik invited you to Trip to Lisbon" with what the person will be able to do,
 * Join / Not now. Join asks the group's phones to let this one in, gets the app, ties the group to
 * it and opens it. When nobody answers yet, Hatch goes on asking by itself and says when it worked.
 *
 * Before Hatch has its folder the link waits ([WaitingLink]) and Hatch opens to ask for that.
 * Transparent: only dialogs show.
 */
class ShareLinkActivity : Activity() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  /** The invite this screen is joining with. */
  private var joining: String? = null

  private class Peek(json: JSONObject) {
    val group = json.optString("kind") == "group"
    val known = json.optBoolean("known")
    /** A name in a link is a claim anyone can write: used as a name only when a phone from a group here signed it. */
    val from = text(json, "from")
    val sender = from?.takeIf { known }
    val name = text(json, "name")
    val groupName = text(json, "group")
    val look = json.optString("role") == "look"
    val here: JSONObject? = json.optJSONObject("here")

    private fun text(o: JSONObject, k: String) = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }
  }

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
        Peek(JSONObject(call("linkPeek", JSONArray().put(link))))
      } catch (e: Exception) {
        Dialogs.toast(this@ShareLinkActivity, Copy.LINK_BAD)
        finish()
        return@launch
      }
      if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
        WaitingLink.save(this@ShareLinkActivity, link, peek.name, peek.from, peek.groupName)
        packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
        finish()
        return@launch
      }
      WaitingLink.clear(this@ShareLinkActivity)
      val here = peek.here
      when {
        here != null && HatchPaths.isValidId(here.optString("appId")) -> open(here.getString("appId"), here.getString("group"))
        peek.group -> askJoin(link, peek)
        else -> SharedApps.fromLink(this@ShareLinkActivity, link)?.let { open(it) } ?: askTry(link, peek)
      }
    }
  }

  override fun onDestroy() {
    scope.cancel()
    joining?.let {
      SharedApps.joiningHere.remove(it)
      // Left while it was still going: it goes on without the screen.
      if (!isChangingConfigurations) GroupsCatchUp.soon(this)
    }
    super.onDestroy()
  }

  private suspend fun call(method: String, args: JSONArray) = GroupsEngine.call(this, method, args, null)

  private fun open(appId: String, group: String? = null) {
    // The app opens on the group it was invited to (useOpenTarget: {group}).
    HatchRuntimeModule.openMiniApp(this, appId, null, null, open = group?.let { JSONObject().put("group", it).toString() })
    finish()
  }

  private fun claimed(peek: Peek) = if (peek.from != null && !peek.known) Copy.linkSays(peek.from) + "\n\n" else ""

  // ---- an app ----

  private fun askTry(link: String, peek: Peek) {
    Dialogs.builder(this)
      .setTitle(Copy.linkTitle(peek.sender, peek.name))
      .setMessage(claimed(peek) + Copy.LINK_BODY)
      .setPositiveButton(Copy.LINK_TRY) { _, _ -> fetch(link, peek) }
      .setNegativeButton(Copy.LINK_NO) { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .show()
  }

  private fun fetch(link: String, peek: Peek) {
    val progress = progress(Copy.linkGetting(peek.name), Copy.linkConnecting(peek.sender))
    scope.launch {
      try {
        val id = SharedApps.installFromLink(
          this@ShareLinkActivity, link, trial = true,
          onProgress = { pct, size -> runOnUiThread { progress.setMessage(Copy.linkProgress(pct, size)) } },
          onHome = { pkg, sender ->
            progress.dismiss()
            Share.offerHome(this@ShareLinkActivity, pkg, sender, lookOnly = sender == null) { finish() }
          },
        ) ?: return@launch
        progress.dismiss()
        open(id)
      } catch (e: Exception) {
        if (!isActive) throw e // this screen is gone
        Log.w(TAG, "fetch failed: ${e.message}")
        Journal.failed("share", null, e, mapOf("what" to "received"))
        progress.dismiss()
        val code = (e as? GroupsEngine.GroupsException)?.code
        val told = when {
          e is SharedApps.NotAnApp -> Copy.LINK_NOT_AN_APP
          code == "STOPPED" -> Copy.LINK_STOPPED
          code == "BAD_LINK" || code == "BAD_SECRET" -> Copy.LINK_BAD
          else -> null
        }
        if (told != null) {
          Dialogs.toast(this@ShareLinkActivity, told)
          finish()
          return@launch
        }
        val away = code == "NOT_REACHABLE" || e is kotlinx.coroutines.TimeoutCancellationException
        retry(if (away) Copy.linkAwayTitle(peek.sender) else Copy.JOIN_FAILED_TITLE, if (away) Copy.LINK_AWAY_BODY else Copy.JOIN_FAILED_BODY) { fetch(link, peek) }
      }
    }
  }

  // ---- a group ----

  private fun askJoin(link: String, peek: Peek) {
    val needName = GroupNames.saved(this) == null
    val input = EditText(this).apply {
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
      hint = Copy.JOIN_NAME_HINT
      setText(GroupNames.guess(this@ShareLinkActivity))
    }
    val body = claimed(peek) + Copy.joinBody(peek.name, peek.look)
    val b = Dialogs.builder(this)
      .setTitle(Copy.joinTitle(peek.sender, peek.groupName))
      .setMessage(if (needName) body + "\n\n" + Copy.JOIN_NAME_ASK else body)
      .setPositiveButton(Copy.JOIN_YES) { _, _ ->
        if (needName) GroupNames.save(this, input.text.toString())
        join(link, peek)
      }
      .setNegativeButton(Copy.JOIN_NO) { _, _ -> finish() }
      .setOnCancelListener { finish() }
    if (needName) b.setView(FrameLayout(this).apply {
      val pad = (20 * resources.displayMetrics.density).toInt()
      setPadding(pad, 0, pad, 0)
      addView(input)
    })
    val join = b.show().getButton(AlertDialog.BUTTON_POSITIVE)
    if (!needName) return
    // Without a name nobody in the group could tell who this is.
    join.isEnabled = input.text.isNotBlank()
    input.addTextChangedListener(object : TextWatcher {
      override fun afterTextChanged(s: Editable) {
        join.isEnabled = s.isNotBlank()
      }
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
    })
  }

  /** Android can still ask for notifications here: not asked yet, neither by this screen nor, with a no, by home. */
  private fun canAskNotices() = Build.VERSION.SDK_INT >= 33 &&
    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
    !GroupNames.askedNotices(this) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)

  /** Later, while the group has not answered: the one moment "tells you when you're in" is about. */
  private fun later() {
    scope.cancel()
    if (Build.VERSION.SDK_INT < 33 || !canAskNotices()) return finish()
    GroupNames.setAskedNotices(this)
    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    finish()
  }

  private fun nobodyBody(app: String?) = when {
    GroupJoinNotice.shows(this) -> Copy.JOIN_NOBODY_BODY
    canAskNotices() -> Copy.JOIN_NOBODY_ASK
    else -> Copy.joinNobodyQuiet(app)
  }

  private fun join(link: String, peek: Peek) {
    val progress = progress(Copy.joining(peek.groupName), Copy.JOIN_CONNECTING) { later() }
    SharedApps.joiningHere.add(link)
    joining = link
    scope.launch {
      val slow = launch {
        delay(6000)
        progress.setMessage(Copy.JOIN_WAITING)
      }
      try {
        call("setMe", JSONArray().put(JSONObject().put("name", SharedApps.myName(this@ShareLinkActivity) ?: "")))
        val info = JSONObject(call("join", JSONArray().put(link).put(JSONObject().put("timeout", 150_000))))
        val groupId = info.getString("id")
        progress.setMessage(Copy.JOIN_GETTING_APP)
        val id = SharedApps.appOfGroup(this@ShareLinkActivity, groupId)
        slow.cancel()
        progress.dismiss()
        joining = null
        SharedApps.joiningHere.remove(link)
        Dialogs.toast(this@ShareLinkActivity, Copy.joined(info.optString("name")))
        open(id, groupId)
      } catch (e: Exception) {
        if (!isActive) throw e // this screen is gone: it goes on without it (onDestroy)
        Log.w(TAG, "join failed: ${e.message}")
        Journal.failed("share", null, e, mapOf("what" to "group"))
        slow.cancel()
        progress.dismiss()
        SharedApps.joiningHere.remove(link)
        val code = (e as? GroupsEngine.GroupsException)?.code
        // The engine keeps asking (it wrote the link down) and the background job finishes the rest (SharedApps.finishJoins).
        GroupsCatchUp.schedule(this@ShareLinkActivity)
        val nobody = code == "NOBODY_ONLINE" || code == "NOT_REACHABLE" || e is kotlinx.coroutines.TimeoutCancellationException
        if (nobody) retry(Copy.JOIN_NOBODY_TITLE, nobodyBody(peek.name), { later() }) { join(link, peek) }
        else retry(Copy.JOIN_FAILED_TITLE, Copy.JOIN_FAILED_BODY) { join(link, peek) }
      }
    }
  }

  private fun progress(title: String, message: String, later: () -> Unit = { finish() }): AlertDialog = Dialogs.builder(this)
    .setTitle(title)
    .setMessage(message)
    .setCancelable(false)
    .setNegativeButton(Copy.JOIN_LATER) { _, _ -> later() }
    .show()

  private fun retry(title: String, body: String, later: () -> Unit = { finish() }, again: () -> Unit) {
    Dialogs.builder(this)
      .setTitle(title)
      .setMessage(body)
      .setPositiveButton(Copy.JOIN_RETRY) { _, _ -> again() }
      .setNegativeButton(Copy.JOIN_LATER) { _, _ -> later() }
      .setOnCancelListener { finish() }
      .show()
  }

  companion object {
    private const val TAG = "HatchShareLink"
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
