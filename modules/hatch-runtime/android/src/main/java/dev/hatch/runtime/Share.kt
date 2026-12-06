package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.core.content.FileProvider
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream

/**
 * Sharing apps (SPEC 6.5).
 *
 * Send to nearby phone: the sender discovers phones on service dev.hatch.share,
 * the owner picks one, and it sends a small header (BYTES) then the .hatch zip
 * (FILE). The receiver acks once the file is in, and asks
 * "<Sender> sent you <App>. Add it?". One tap installs it, locked.
 *
 * The receiver listens (advertises dev.hatch.share) only while Hatch is on
 * screen and has the Nearby permissions, and steps aside whenever an app uses
 * hatch.nearby.
 *
 * Share as file: the same zip as "<App>.hatch" through the Android share sheet.
 * ImportActivity opens .hatch files.
 */
object Share {
  private const val TAG = "HatchShare"
  private val main = Handler(Looper.getMainLooper())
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

  // ---- install prompt (shared by Nearby and files) ----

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
    val title = if (from != null) Copy.receiveTitle(from, pkg.name) else Copy.receiveFileTitle(pkg.name)
    val body = if (from != null) Copy.RECEIVE_BODY else Copy.RECEIVE_FILE_BODY
    var answered = false
    Dialogs.builder(activity)
      .setTitle(title)
      .setMessage(body)
      .setPositiveButton(Copy.RECEIVE_ADD) { _, _ ->
        answered = true
        try {
          val id = ReceivedApps.install(activity, pkg, from ?: "")
          Dialogs.toast(activity, Copy.receiveAdded(pkg.name))
          emitAppsChanged(id)
          Foreground.application?.let { Instances.warmSpare(it) }
          done(id)
        } catch (e: Exception) {
          Log.e(TAG, "install failed", e)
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

  // ---- send to nearby phone ----

  private class SendSheet(val activity: Activity, val appId: String) : NearbyHub.Owner {
    val name = appName(appId)
    val result = CompletableDeferred<String>()
    val phones = ArrayList<Pair<String, String>>() // endpointId to name
    lateinit var adapter: ArrayAdapter<String>
    lateinit var status: TextView
    lateinit var dialog: AlertDialog
    var zip: File? = null
    var target: String? = null
    var filePayloadId: Long? = null
    var finished = false
    private val noneYet = Runnable { if (target == null && phones.isEmpty()) status.text = Copy.SEND_NONE }

    fun show() {
      val pad = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24f, activity.resources.displayMetrics).toInt()
      status = TextView(activity).apply {
        setPadding(pad, pad / 2, pad, pad / 3)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      }
      adapter = ArrayAdapter(activity, android.R.layout.simple_list_item_1, ArrayList<String>())
      val list = ListView(activity).apply {
        adapter = this@SendSheet.adapter
        setOnItemClickListener { _, _, pos, _ -> phones.getOrNull(pos)?.let { pick(it.first, it.second) } }
      }
      val body = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        addView(status)
        addView(list, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
      }
      dialog = Dialogs.builder(activity)
        .setTitle(Copy.sendTitle(name))
        .setView(body)
        .setNegativeButton(Copy.CANCEL, null)
        .setPositiveButton(Copy.SEND_RETRY, null)
        .create()
      dialog.setOnDismissListener { finish(if (result.isCompleted) "" else "cancelled") }
      dialog.show()
      dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener { start() }
      start()
    }

    fun start() {
      dialog.getButton(AlertDialog.BUTTON_POSITIVE).visibility = android.view.View.GONE
      target = null
      phones.clear()
      adapter.clear()
      status.text = Copy.SEND_BODY + "\n\n" + Copy.SEND_LOOKING
      main.removeCallbacks(noneYet)
      main.postDelayed(noneYet, 15_000)
      scope.launch {
        try {
          if (zip == null) {
            val f = File(activity.cacheDir, "hatch-outgoing/$appId.hatch")
            ReceivedApps.pack(appId, f)
            zip = f
          }
          NearbyHub.discover(activity, this@SendSheet, NearbyHub.SHARE_SERVICE)
        } catch (e: Exception) {
          Log.w(TAG, "discovery failed", e)
          failed()
        }
      }
    }

    fun pick(endpointId: String, phone: String) {
      if (target != null) return
      target = endpointId
      NearbyHub.stopDiscovery(this)
      main.removeCallbacks(noneYet)
      adapter.clear()
      status.text = Copy.sendSending(phone)
      scope.launch {
        try {
          val ok = NearbyHub.connect(activity, this@SendSheet, endpointId, NearbyHub.localName(activity))
          if (!ok) return@launch failed()
          val f = zip ?: return@launch failed()
          val header = JSONObject()
            .put("v", 1).put("kind", "hatch-app")
            .put("from", NearbyHub.localName(activity))
            .put("name", name).put("id", appId).put("size", f.length())
          NearbyHub.send(activity, this@SendSheet, endpointId, Payload.fromBytes(header.toString().toByteArray()))
          val payload = Payload.fromFile(f)
          filePayloadId = payload.id
          NearbyHub.send(activity, this@SendSheet, endpointId, payload)
          // Then wait for the receiver's ack (onPayload) or a failed transfer.
          main.postDelayed({ if (!finished && !result.isCompleted && target == endpointId) failed() }, 120_000)
        } catch (e: Exception) {
          Log.w(TAG, "send failed", e)
          failed()
        }
      }
    }

    fun failed() {
      if (finished) return
      target?.let { NearbyHub.disconnect(this, it) }
      target = null
      NearbyHub.stopDiscovery(this)
      status.text = Copy.SEND_FAILED
      dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.visibility = android.view.View.VISIBLE
    }

    fun sent(phone: String) {
      result.complete("sent")
      status.text = Copy.sendSent(phone)
      dialog.getButton(AlertDialog.BUTTON_NEGATIVE)?.text = Copy.CLOSE
      target?.let { ep -> main.postDelayed({ NearbyHub.disconnect(this, ep) }, 1_000) }
    }

    fun finish(outcome: String) {
      if (finished) return
      finished = true
      main.removeCallbacks(noneYet)
      NearbyHub.stopAll(this)
      zip?.delete()
      if (!result.isCompleted) result.complete(if (outcome.isEmpty()) "cancelled" else outcome)
    }

    // Owner callbacks arrive on the main thread.
    override fun onFound(endpointId: String, name: String, serviceId: String) {
      if (target != null || phones.any { it.first == endpointId }) return
      phones += endpointId to name
      adapter.add(name)
      status.text = Copy.SEND_BODY
    }

    override fun onLost(endpointId: String) {
      val i = phones.indexOfFirst { it.first == endpointId }
      if (i < 0) return
      phones.removeAt(i)
      adapter.remove(adapter.getItem(i))
    }

    override fun onPayload(endpointId: String, payload: Payload) {
      if (endpointId != target || payload.type != Payload.Type.BYTES) return
      val msg = runCatching { JSONObject(String(payload.asBytes()!!)) }.getOrNull() ?: return
      if (msg.optString("kind") == "ack") sent(NearbyHub.nameOf(endpointId).ifEmpty { "the other phone" })
    }

    override fun onTransfer(endpointId: String, update: PayloadTransferUpdate) {
      if (endpointId == target && update.payloadId == filePayloadId &&
        (update.status == PayloadTransferUpdate.Status.FAILURE || update.status == PayloadTransferUpdate.Status.CANCELED)
      ) failed()
    }

    override fun onDisconnected(endpointId: String) {
      if (endpointId == target && !result.isCompleted) failed()
    }

    override fun onPreempted(what: String) {
      if (target == null && !result.isCompleted) failed()
    }
  }

  /**
   * Shows the send sheet for a local app and resolves when it closes:
   * "sent", "cancelled" or "failed" (no bundle, no permission, or nothing sent).
   */
  suspend fun sendNearby(activity: Activity, appId: String, ensurePermissions: suspend () -> Boolean): String {
    if (!HatchPaths.bundle(appId).isFile) return "failed"
    if (!ensurePermissions()) return "failed"
    val sheet = SendSheet(activity, appId)
    sheet.show()
    return sheet.result.await()
  }

  // ---- the receiver ----

  private object Receiver : NearbyHub.Owner {
    private class Incoming(var header: JSONObject? = null, var file: Payload? = null, var done: Boolean = false)
    private val incoming = HashMap<String, Incoming>()
    private var advertising = false

    fun sync(context: Context) {
      val want = Foreground.inForeground && NearbyHub.hasPermissions(context) &&
        (NearbyHub.advertiser == null || NearbyHub.advertiser === this)
      if (want && !advertising) {
        advertising = true
        scope.launch {
          try {
            NearbyHub.advertise(context, this@Receiver, NearbyHub.SHARE_SERVICE, NearbyHub.localName(context))
            Log.i(TAG, "listening for apps from nearby phones")
          } catch (e: Exception) {
            advertising = false
            Log.w(TAG, "could not listen for nearby phones", e)
          }
        }
      } else if (!want && advertising && NearbyHub.advertiser === this && !Foreground.inForeground) {
        advertising = false
        NearbyHub.stopAdvertising(this)
      }
    }

    override fun onPreempted(what: String) {
      if (what == "advertise") advertising = false
    }

    override fun onConnected(endpointId: String, name: String) {
      incoming[endpointId] = Incoming()
    }

    override fun onDisconnected(endpointId: String) {
      incoming.remove(endpointId)
    }

    override fun onPayload(endpointId: String, payload: Payload) {
      val inc = incoming.getOrPut(endpointId) { Incoming() }
      when (payload.type) {
        Payload.Type.BYTES -> {
          val msg = runCatching { JSONObject(String(payload.asBytes()!!)) }.getOrNull() ?: return
          if (msg.optString("kind") == "hatch-app") inc.header = msg
        }
        Payload.Type.FILE -> inc.file = payload
        else -> NearbyHub.disconnect(this, endpointId)
      }
    }

    override fun onTransfer(endpointId: String, update: PayloadTransferUpdate) {
      val inc = incoming[endpointId] ?: return
      val file = inc.file ?: return
      if (update.payloadId != file.id || inc.done) return
      when (update.status) {
        PayloadTransferUpdate.Status.SUCCESS -> {
          inc.done = true
          received(endpointId, inc.header, file)
        }
        PayloadTransferUpdate.Status.FAILURE, PayloadTransferUpdate.Status.CANCELED -> {
          incoming.remove(endpointId)
          NearbyHub.disconnect(this, endpointId)
        }
        else -> {}
      }
    }

    private fun received(endpointId: String, header: JSONObject?, file: Payload) {
      val app = Foreground.application ?: return
      val pkg = try {
        val pfd = file.asFile()!!.asParcelFileDescriptor()
        FileInputStream(pfd.fileDescriptor).use { ReceivedApps.unpack(app, it) }.also { pfd.close() }
      } catch (e: Exception) {
        Log.w(TAG, "not a Hatch app from $endpointId", e)
        NearbyHub.disconnect(this, endpointId)
        return
      } finally {
        runCatching { file.asFile()?.asUri()?.let { app.contentResolver.delete(it, null, null) } }
      }
      val from = header?.optString("from")?.ifEmpty { null } ?: NearbyHub.nameOf(endpointId).ifEmpty { "Someone" }
      scope.launch {
        runCatching { NearbyHub.send(app, this@Receiver, endpointId, Payload.fromBytes("""{"kind":"ack"}""".toByteArray())) }
      }
      val activity = Foreground.current()
      if (activity == null) {
        pkg.dir.deleteRecursively()
        return
      }
      offer(activity, pkg, from)
    }
  }

  /** Start listening for apps from nearby phones while Hatch is on screen. */
  fun startReceiver(context: Context) {
    val app = context.applicationContext
    Foreground.onChange { main.post { Receiver.sync(app) } }
    Foreground.onResume { activity ->
      askOnce(activity)
      main.post { Receiver.sync(app) }
    }
    main.post { Receiver.sync(app) }
  }

  /**
   * The receiving phone needs the Nearby permissions too, and nothing on it
   * asks for them before an app arrives. So the first time Hatch's own screen
   * (not a mini-app) opens without them, ask once. Onboarding (A5) can take
   * this over.
   */
  private fun askOnce(activity: Activity) {
    if (activity is MiniAppActivity || NearbyHub.hasPermissions(activity)) return
    val prefs = activity.getSharedPreferences("hatch-share", Context.MODE_PRIVATE)
    if (prefs.getBoolean("askedNearby", false)) return
    prefs.edit().putBoolean("askedNearby", true).apply()
    try {
      activity.requestPermissions(NearbyHub.permissions(), 7457)
    } catch (e: Exception) {
      Log.w(TAG, "could not ask for Nearby permissions", e)
    }
  }

  /** Re-check (after permissions were granted, or an app stopped using Nearby). */
  fun syncReceiver(context: Context) = main.post { Receiver.sync(context.applicationContext) }

  /** Unpack a .hatch from a content Uri and offer it (ImportActivity). */
  fun importUri(activity: Activity, uri: android.net.Uri, done: (String?) -> Unit) {
    scope.launch {
      val pkg = try {
        kotlinx.coroutines.withContext(Dispatchers.IO) {
          activity.contentResolver.openInputStream(uri)!!.use { ReceivedApps.unpack(activity, it) }
        }
      } catch (e: Exception) {
        Log.w(TAG, "import failed", e)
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
