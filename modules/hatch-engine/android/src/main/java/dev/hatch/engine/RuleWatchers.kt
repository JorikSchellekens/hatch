package dev.hatch.engine

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.provider.CalendarContract
import android.provider.MediaStore
import android.service.notification.StatusBarNotification
import android.telephony.TelephonyManager
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import dev.hatch.launcher.HatchNotificationListener
import dev.hatch.launcher.Launcher
import dev.hatch.runtime.Backup
import dev.hatch.runtime.GroupsEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import kotlin.math.sqrt

/**
 * What Rules.kt listens to (SPEC 6.9 "On Android"). Each watcher is armed only
 * while an enabled rule or a live subscription needs it:
 *  - time, once, interval, sun, calendar: ONE exact alarm (USE_EXACT_ALARM).
 *  - place: Play services geofences (kept by Android; wake Hatch).
 *  - wifi: registerNetworkCallback with a PendingIntent (wakes Hatch on join),
 *    plus a callback in this process for leaving.
 *  - bluetooth: a manifest receiver for ACL connect/disconnect, enabled only
 *    while needed (RuleBluetoothReceiver).
 *  - charging, battery, screen, unlock: receivers in this process (Android
 *    sends these only to running apps; Hatch is the home app, so it runs).
 *  - headphones: an AudioDeviceCallback.
 *  - notification: HatchNotificationListener's observers, posted AND updated
 *    (ongoing ones too: a ride's ETA), once per notification until it is gone.
 *  - appOpened: with usage access, UsageStatsManager events polled every
 *    USAGE_POLL_MS while the screen is on (opens from anywhere: another
 *    launcher, recents, a notification); without it, Launcher.launchObservers
 *    (apps opened from Hatch's home only). Hatch apps always come from there.
 *  - data: the data engine's change events (personal records); event: Rules.emit.
 *  - media: a ContentObserver on MediaStore images (needs the photos
 *    permission). Each new screenshot or camera photo is copied to
 *    rules/media (private; the last MEDIA_KEEP, at most a day) so a claude
 *    step can read it ({path}); {uri} is the picture itself.
 */
object RuleWatchers {
  private const val TAG = Rules.TAG
  const val ACTION_ALARM = "dev.hatch.rules.ALARM"
  const val ACTION_CHANGED = "dev.hatch.rules.CHANGED"
  const val ACTION_BUTTON = "dev.hatch.rules.BUTTON"
  const val ACTION_STOP = "dev.hatch.rules.STOP"
  const val ACTION_WIFI = "dev.hatch.rules.WIFI"
  const val ACTION_PLACE = "dev.hatch.rules.PLACE"
  const val ACTION_UNDO = "dev.hatch.rules.UNDO"

  private var powerReceiver: BroadcastReceiver? = null
  private var screenReceiver: BroadcastReceiver? = null
  private var audioCallback: AudioDeviceCallback? = null
  private var wifiCallback: ConnectivityManager.NetworkCallback? = null
  /** Notification keys a rule already fired for (sbn.key -> rule keys), until the notification is gone. */
  private val firedFor = HashMap<String, MutableSet<String>>()
  private val pendingData = HashSet<String>()

  /** Once per process: the observers that are cheap to keep (they do nothing without rules). */
  fun install(ctx: Context) {
    // A record in an app's personal records changed, here or on another of the owner's devices.
    GroupsEngine.onEvent { ev ->
      if (ev.optString("type") == "change" && ev.optString("scope") == "personal") {
        onData(ctx.applicationContext, ev.optString("ns", ""), if (ev.isNull("collection")) "" else ev.optString("collection", ""))
      }
    }
    HatchNotificationListener.observers.add { sbn, posted -> onNotification(ctx, sbn, posted) }
    Launcher.launchObservers.add { what -> onLaunched(ctx, what) }
  }

  /** Main-thread work is posted; everything else runs here. */
  fun arm(ctx: Context, list: List<JSONObject>, types: Set<String>) {
    armAlarm(ctx, list)
    Rules.main.post {
      watchPower(ctx, "charging" in types || "battery" in types)
      watchScreen(ctx, "screen" in types)
      watchHeadphones(ctx, "headphones" in types)
      watchWifiHere(ctx, "wifi" in types)
      watchUsage(
        ctx,
        list.any { (Rules.typeOf(it) == "appOpened" || Rules.typeOf(it) == "appClosed") && it.optJSONObject("when")?.optString("package").orEmpty().isNotEmpty() } ||
          Subs.wants("appOpened") || Subs.wants("appClosed"),
      )
      watchSensors(ctx, "orientation" in types, "shake" in types)
      watchCall(ctx, "call" in types)
      watchNetwork(ctx, "network" in types)
    }
    watchWifi(ctx, "wifi" in types)
    watchBluetooth(ctx, "bluetooth" in types)
    watchPlaces(ctx, list.any { r -> Rules.typeOf(r) == "place" || placeStates(r) } || "place" in types, Nearby.kindsOf(list))
    watchMedia(ctx, "media" in types)
  }

  private fun placeStates(r: JSONObject): Boolean {
    val ifs = r.optJSONArray("if") ?: return false
    return (0 until ifs.length()).any { ifs.optJSONObject(it)?.optString("type") == "place" }
  }

  // ---- the alarm ----------------------------------------------------------------

  private fun alarmIntent(ctx: Context) = PendingIntent.getBroadcast(
    ctx, 1, Intent(ctx, RuleReceiver::class.java).setAction(ACTION_ALARM),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  private fun armAlarm(ctx: Context, list: List<JSONObject>) {
    val am = ctx.getSystemService(AlarmManager::class.java) ?: return
    val pi = alarmIntent(ctx)
    val now = System.currentTimeMillis()
    val state = Rules.state(ctx)
    val next = list.mapNotNull { r -> Rules.nextScheduled(ctx, r, state, now) }
      .minOrNull()
    // Calendar events change without telling Hatch: look again within 6 hours.
    val recheck = if (list.any { Rules.typeOf(it) == "calendar" }) now + 6 * 3_600_000L else null
    val at0 = listOfNotNull(next, recheck).minOrNull()
    if (at0 == null) {
      am.cancel(pi)
      Rules.updateState(ctx) { it.remove("alarm") }
      return
    }
    val at = maxOf(at0, now)
    var exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    try {
      if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
      else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    } catch (_: SecurityException) {
      exact = false
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }
    Rules.updateState(ctx) { it.put("alarm", JSONObject().put("at", at).put("exact", exact)) }
  }

  /** Where the phone was last (for "sun"): Android's last known location, kept for when there is none. */
  @SuppressLint("MissingPermission")
  fun where(ctx: Context): Pair<Double, Double>? {
    if (ctx.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
      try {
        val lm = ctx.getSystemService(LocationManager::class.java)
        val best: Location? = lm?.getProviders(true)?.mapNotNull { p -> try { lm.getLastKnownLocation(p) } catch (_: Exception) { null } }?.maxByOrNull { it.time }
        if (best != null) {
          Rules.updateState(ctx) { it.put("where", JSONObject().put("lat", best.latitude).put("lon", best.longitude).put("t", best.time)) }
          return best.latitude to best.longitude
        }
      } catch (_: Exception) {
      }
    }
    val w = Rules.state(ctx).optJSONObject("where") ?: return null
    return w.optDouble("lat") to w.optDouble("lon")
  }

  /** The next calendar fire after [after] for a calendar trigger: (time, event title), or null. Needs READ_CALENDAR. */
  fun nextCalendar(ctx: Context, t: JSONObject, after: Long): Pair<Long, String>? {
    if (ctx.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) return null
    val before = t.optInt("before", 0) * 60_000L
    val end = t.optString("on", "start") == "end"
    val contains = t.optString("contains")
    val from = after - 2 * 3_600_000L
    val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
      android.content.ContentUris.appendId(it, from)
      android.content.ContentUris.appendId(it, after + 2 * 86_400_000L)
    }.build()
    return try {
      ctx.contentResolver.query(uri, arrayOf(CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.TITLE, CalendarContract.Instances.ALL_DAY), null, null, null)?.use { c ->
        var best: Pair<Long, String>? = null
        while (c.moveToNext()) {
          if (c.getInt(3) == 1) continue // all-day events have no start time to act on
          val title = c.getString(2) ?: ""
          if (contains.isNotEmpty() && !title.contains(contains, ignoreCase = true)) continue
          val at = (if (end) c.getLong(1) else c.getLong(0)) - before
          if (at > after && (best == null || at < best.first)) best = at to title
        }
        best
      }
    } catch (e: Exception) {
      Log.w(TAG, "calendar query failed", e)
      null
    }
  }

  // ---- power, screen, headphones (this process) -----------------------------------------

  private fun register(ctx: Context, r: BroadcastReceiver, f: IntentFilter): Intent? =
    if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else ctx.registerReceiver(r, f)

  private fun watchPower(ctx: Context, need: Boolean) {
    if (need && powerReceiver == null) {
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) = onPower(c, intent)
      }
      powerReceiver = r
      val f = IntentFilter().apply {
        addAction(Intent.ACTION_BATTERY_CHANGED)
        addAction(Intent.ACTION_POWER_CONNECTED)
        addAction(Intent.ACTION_POWER_DISCONNECTED)
      }
      register(ctx, r, f)?.let { onPower(ctx, it) }
    } else if (!need && powerReceiver != null) {
      try { ctx.unregisterReceiver(powerReceiver) } catch (_: Exception) {}
      powerReceiver = null
    }
  }

  /** Fires on the change only: charging starts or stops, the level falls below a line. */
  fun onPower(ctx: Context, intent: Intent) {
    val st = Rules.state(ctx).optJSONObject("power") ?: JSONObject()
    val charging = when (intent.action) {
      Intent.ACTION_POWER_CONNECTED -> true
      Intent.ACTION_POWER_DISCONNECTED -> false
      else -> intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    }
    val level = if (intent.action == Intent.ACTION_BATTERY_CHANGED) {
      val l = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
      val s = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
      if (l >= 0 && s > 0) l * 100 / s else null
    } else null
    val wasCharging = if (st.has("charging")) st.optBoolean("charging") else null
    val wasLevel = if (st.has("level") && !st.isNull("level")) st.optInt("level") else null
    if (wasCharging == charging && (level == null || level == wasLevel)) return
    Rules.updateState(ctx) { s -> s.put("power", JSONObject().put("charging", charging).put("level", level ?: wasLevel ?: JSONObject.NULL)) }
    val vars = HashMap<String, String>()
    (level ?: wasLevel)?.let { vars["level"] = it.toString() }
    if (wasCharging != null && wasCharging != charging) {
      Rules.signal(ctx, "charging", vars) { t -> if (t.optBoolean("on", true) == charging) emptyMap() else null }
    }
    if (!charging && level != null && wasLevel != null && level < wasLevel) {
      Rules.signal(ctx, "battery", vars) { t ->
        val below = t.optInt("below", 0)
        if (below > 0 && wasLevel >= below && level < below) emptyMap() else null
      }
    }
    if (charging && level != null && wasLevel != null && level > wasLevel) {
      Rules.signal(ctx, "battery", vars) { t ->
        val above = t.optInt("above", 0)
        if (above > 0 && wasLevel < above && level >= above) emptyMap() else null
      }
    }
  }

  private fun watchScreen(ctx: Context, need: Boolean) {
    if (need && screenReceiver == null) {
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
          val what = when (intent.action) {
            Intent.ACTION_SCREEN_ON -> "on"
            Intent.ACTION_SCREEN_OFF -> "off"
            Intent.ACTION_USER_PRESENT -> "unlock"
            else -> return
          }
          Rules.signal(c, "screen", mapOf("screen" to what)) { t -> if (t.optString("on") == what) emptyMap() else null }
        }
      }
      screenReceiver = r
      register(ctx, r, IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_USER_PRESENT)
      })
    } else if (!need && screenReceiver != null) {
      try { ctx.unregisterReceiver(screenReceiver) } catch (_: Exception) {}
      screenReceiver = null
    }
  }

  private val HEADPHONE_TYPES = setOf(
    AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
    AudioDeviceInfo.TYPE_USB_HEADSET,
    26, // AudioDeviceInfo.TYPE_BLE_HEADSET (Android 12)
  )

  fun headphonesIn(ctx: Context): Boolean = try {
    ctx.getSystemService(AudioManager::class.java)?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)?.any { it.type in HEADPHONE_TYPES } == true
  } catch (_: Exception) {
    false
  }

  private fun watchHeadphones(ctx: Context, need: Boolean) {
    val am = ctx.getSystemService(AudioManager::class.java) ?: return
    if (need && audioCallback == null) {
      var was = headphonesIn(ctx)
      val cb = object : AudioDeviceCallback() {
        // Registering reports the devices already there: only a change counts.
        private fun check() {
          val now = headphonesIn(ctx)
          if (now == was) return
          was = now
          val on = if (now) "connect" else "disconnect"
          Rules.signal(ctx, "headphones", emptyMap()) { t -> if (t.optString("on", "connect") == on) emptyMap() else null }
        }
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = check()
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = check()
      }
      audioCallback = cb
      am.registerAudioDeviceCallback(cb, Rules.main)
    } else if (!need && audioCallback != null) {
      am.unregisterAudioDeviceCallback(audioCallback)
      audioCallback = null
    }
  }

  // ---- Wi-Fi ---------------------------------------------------------------------------

  private fun wifiIntent(ctx: Context) = PendingIntent.getBroadcast(
    ctx, 2, Intent(ctx, RuleReceiver::class.java).setAction(ACTION_WIFI),
    // Mutable: Android fills in the network.
    PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  private val wifiRequest get() = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()

  private fun watchWifi(ctx: Context, need: Boolean) {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
    val pi = wifiIntent(ctx)
    try { cm.unregisterNetworkCallback(pi) } catch (_: Exception) {}
    if (!need) return
    try {
      cm.registerNetworkCallback(wifiRequest, pi)
    } catch (e: Exception) {
      Log.w(TAG, "wifi callback refused", e)
    }
  }

  /** While Hatch runs: joins and leaves (the PendingIntent above only wakes Hatch on joins). */
  private fun watchWifiHere(ctx: Context, need: Boolean) {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
    if (need && wifiCallback == null) {
      val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = wifiJoined(ctx, network.toString())
        override fun onLost(network: Network) = wifiLeft(ctx, network.toString())
      }
      wifiCallback = cb
      try { cm.registerNetworkCallback(wifiRequest, cb) } catch (e: Exception) { Log.w(TAG, "wifi callback refused", e); wifiCallback = null }
    } else if (!need && wifiCallback != null) {
      try { cm.unregisterNetworkCallback(wifiCallback!!) } catch (_: Exception) {}
      wifiCallback = null
    }
  }

  /** The name of the Wi-Fi network, or null. Needs location permission (and location on); "<unknown ssid>" otherwise. */
  @Suppress("DEPRECATION")
  fun ssid(ctx: Context): String? {
    val s = ctx.applicationContext.getSystemService(WifiManager::class.java)?.connectionInfo?.ssid?.trim('"') ?: return null
    return s.takeIf { it.isNotEmpty() && it != "<unknown ssid>" }
  }

  @Suppress("DEPRECATION")
  fun onWifiIntent(ctx: Context, intent: Intent) {
    val network: Network? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(ConnectivityManager.EXTRA_NETWORK, Network::class.java) else intent.getParcelableExtra(ConnectivityManager.EXTRA_NETWORK)
    wifiJoined(ctx, network?.toString() ?: return)
  }

  /** Once per connection: the PendingIntent and the callback both report a join. */
  @Synchronized
  private fun wifiJoined(ctx: Context, net: String) {
    val st = Rules.state(ctx).optJSONObject("wifi") ?: JSONObject()
    if (st.optString("net") == net) return
    val name = ssid(ctx) ?: ""
    Rules.updateState(ctx) { it.put("wifi", JSONObject().put("net", net).put("ssid", name)) }
    Rules.signal(ctx, "wifi", mapOf("ssid" to name)) { t ->
      val want = t.optString("ssid")
      if (t.optString("on", "connect") == "connect" && (want.isEmpty() || want.equals(name, ignoreCase = true))) emptyMap() else null
    }
  }

  @Synchronized
  private fun wifiLeft(ctx: Context, net: String) {
    val st = Rules.state(ctx).optJSONObject("wifi") ?: return
    if (st.optString("net") != net) return
    val name = st.optString("ssid")
    Rules.updateState(ctx) { it.remove("wifi") }
    Rules.signal(ctx, "wifi", mapOf("ssid" to name)) { t ->
      val want = t.optString("ssid")
      if (t.optString("on") == "disconnect" && (want.isEmpty() || want.equals(name, ignoreCase = true))) emptyMap() else null
    }
  }

  // ---- Bluetooth -------------------------------------------------------------------------

  private fun watchBluetooth(ctx: Context, need: Boolean) {
    val pm = ctx.packageManager
    val c = ComponentName(ctx, RuleBluetoothReceiver::class.java)
    val want = if (need) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    try {
      if (pm.getComponentEnabledSetting(c) != want) pm.setComponentEnabledSetting(c, want, PackageManager.DONT_KILL_APP)
    } catch (e: Exception) {
      Log.w(TAG, "bluetooth receiver", e)
    }
  }

  @SuppressLint("MissingPermission")
  @Suppress("DEPRECATION")
  fun onBluetooth(ctx: Context, intent: Intent) {
    val device: BluetoothDevice? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java) else intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
    // The name needs "Nearby devices" (BLUETOOTH_CONNECT) on Android 12+.
    val name = try { device?.name } catch (_: SecurityException) { null } ?: device?.address ?: ""
    val on = if (intent.action == BluetoothDevice.ACTION_ACL_CONNECTED) "connect" else "disconnect"
    Rules.updateState(ctx) { s ->
      val now = (s.optJSONArray("bluetooth") ?: JSONArray()).let { a -> (0 until a.length()).map { a.optString(it) }.toMutableSet() }
      if (on == "connect") now.add(name) else now.remove(name)
      s.put("bluetooth", JSONArray(now.toList()))
    }
    // The receiver may wake a process that has not synced yet.
    if (Rules.cache.isEmpty()) Rules.sync(ctx)
    Rules.signal(ctx, "bluetooth", mapOf("device" to name)) { t ->
      val want = t.optString("device")
      if (t.optString("on", "connect") == on && (want.isEmpty() || name.contains(want, ignoreCase = true))) emptyMap() else null
    }
  }

  // ---- places ------------------------------------------------------------------------------

  fun places(ctx: Context): JSONArray = Rules.readJson(Rules.placesFile(ctx)).optJSONArray("places") ?: JSONArray()

  private fun placeIntent(ctx: Context) = PendingIntent.getBroadcast(
    ctx, 3, Intent(ctx, RuleReceiver::class.java).setAction(ACTION_PLACE),
    // Geofencing fills in the event: mutable (required on Android 12+).
    PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  fun hasBackgroundLocation(ctx: Context) =
    ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED &&
      ctx.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED

  @SuppressLint("MissingPermission")
  private fun watchPlaces(ctx: Context, need: Boolean, kinds: List<String> = emptyList()) {
    val client = try { LocationServices.getGeofencingClient(ctx) } catch (e: Exception) { Log.w(TAG, "no Play services", e); return }
    val pi = placeIntent(ctx)
    try { client.removeGeofences(pi) } catch (_: Exception) {}
    if (kinds.isEmpty()) Nearby.clear(ctx)
    if (!need) return
    if (!hasBackgroundLocation(ctx)) {
      Log.i(TAG, "places: background location not allowed yet")
      return
    }
    // Kinds of places (a pharmacy): look the area up first when the cache does not cover them, then arm again.
    if (kinds.isNotEmpty()) {
      where(ctx)?.let { (lat, lon) ->
        Thread({ if (Nearby.refresh(ctx, kinds, lat, lon)) Rules.changed(ctx) }, "hatch-rules-nearby").start()
      }
    }
    val list = places(ctx)
    val fences = (0 until list.length()).mapNotNull { i ->
      val p = list.optJSONObject(i) ?: return@mapNotNull null
      val name = p.optString("name")
      if (name.isEmpty()) return@mapNotNull null
      Geofence.Builder()
        .setRequestId(name)
        .setCircularRegion(p.optDouble("lat"), p.optDouble("lon"), p.optDouble("radius", 150.0).toFloat().coerceIn(100f, 2000f))
        .setExpirationDuration(Geofence.NEVER_EXPIRE)
        .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
        .build()
    }
    // Android allows 100 geofences per app; the saved places come first.
    val all = (fences + Nearby.fences(ctx, kinds)).take(100)
    if (all.isEmpty()) return
    val req = GeofencingRequest.Builder().setInitialTrigger(0).addGeofences(all).build()
    try {
      client.addGeofences(req, pi).addOnFailureListener { e -> Log.w(TAG, "geofences refused", e) }
    } catch (e: SecurityException) {
      Log.w(TAG, "geofences need location", e)
    }
  }

  fun onPlace(ctx: Context, intent: Intent) {
    val ev = GeofencingEvent.fromIntent(intent) ?: return
    if (ev.hasError()) {
      Log.w(TAG, "geofence error ${ev.errorCode}")
      return
    }
    val on = when (ev.geofenceTransition) {
      Geofence.GEOFENCE_TRANSITION_ENTER -> "arrive"
      Geofence.GEOFENCE_TRANSITION_EXIT -> "leave"
      else -> return
    }
    val ids = ev.triggeringGeofences?.map { it.requestId } ?: return
    val near = ids.filter { it.startsWith(Nearby.PREFIX) }
    if (near.isNotEmpty()) onNearby(ctx, near, on, ev.triggeringLocation)
    val names = ids.filter { !it.startsWith(Nearby.PREFIX) }.map { it.lowercase() }
    if (names.isEmpty()) return
    Rules.updateState(ctx) { s ->
      val inside = (s.optJSONArray("inside") ?: JSONArray()).let { a -> (0 until a.length()).map { a.optString(it) }.toMutableSet() }
      if (on == "arrive") inside.addAll(names) else inside.removeAll(names.toSet())
      s.put("inside", JSONArray(inside.toList()))
    }
    if (Rules.cache.isEmpty()) Rules.sync(ctx)
    for (name in names) {
      Rules.signal(ctx, "place", mapOf("place" to name)) { t -> if (t.optString("place") == name && t.optString("on", "arrive") == on) emptyMap() else null }
    }
  }

  /** A kind of place (Nearby): the rules on that kind; leaving the move fence looks the new area up. */
  private fun onNearby(ctx: Context, ids: List<String>, on: String, at: Location?) {
    if (Rules.cache.isEmpty()) Rules.sync(ctx)
    if (Nearby.MOVE_ID in ids) {
      val kinds = Nearby.kindsOf(Rules.cache)
      val (lat, lon) = at?.let { it.latitude to it.longitude } ?: where(ctx) ?: return
      Thread({ if (Nearby.refresh(ctx, kinds, lat, lon)) Rules.changed(ctx) }, "hatch-rules-nearby").start()
    }
    for (id in ids) {
      if (id == Nearby.MOVE_ID) continue
      val (kind, name) = Nearby.describe(ctx, id) ?: continue
      Rules.signal(ctx, "place", mapOf("place" to name, "kind" to kind)) { t -> if (t.optString("kind") == kind && t.optString("on", "arrive") == on) emptyMap() else null }
    }
  }

  // ---- new pictures ----------------------------------------------------------------------------

  private const val MEDIA_KEEP = 10
  private const val MEDIA_MAX_BYTES = 20L * 1024 * 1024
  private var mediaObserver: ContentObserver? = null
  private val mediaHandler by lazy { Handler(HandlerThread("hatch-rules-media").apply { start() }.looper) }
  private var mediaScan: Runnable? = null
  /** The newest picture id already seen: pictures from before the watcher started never fire a rule. */
  @Volatile private var mediaSeen = -1L

  fun mediaDir(ctx: Context) = File(Rules.dir(ctx), "media").apply { mkdirs() }

  private fun watchMedia(ctx: Context, need: Boolean) {
    val cr = ctx.contentResolver
    if (!need || !RuleAccess.has(ctx, "photos")) {
      mediaObserver?.let { runCatching { cr.unregisterContentObserver(it) } }
      mediaObserver = null
      if (need) Log.i(TAG, "media: photos not allowed yet")
      return
    }
    if (mediaObserver != null) return
    val scan = Runnable { scanMedia(ctx) }
    mediaScan = scan
    mediaHandler.post { mediaSeen = newestMediaId(ctx) }
    val obs = object : ContentObserver(mediaHandler) {
      // A screenshot arrives as several changes (pending, then written): one scan after they settle.
      override fun onChange(selfChange: Boolean) {
        mediaHandler.removeCallbacks(scan)
        mediaHandler.postDelayed(scan, 1500)
      }
    }
    try {
      cr.registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, obs)
      mediaObserver = obs
    } catch (e: Exception) {
      Log.w(TAG, "media: cannot watch pictures", e)
    }
  }

  private fun newestMediaId(ctx: Context): Long = try {
    ctx.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Images.Media._ID), null, null, "${MediaStore.Images.Media._ID} DESC")?.use { c ->
      if (c.moveToFirst()) c.getLong(0) else 0L
    } ?: 0L
  } catch (e: Exception) {
    Log.w(TAG, "media: cannot read pictures", e)
    0L
  }

  /** "screenshot", "photo" (the camera's folder) or null (a download, a saved meme). */
  internal fun mediaKind(relativePath: String, bucket: String): String? {
    val where = "$relativePath/$bucket".lowercase()
    return when {
      "screenshot" in where -> "screenshot"
      where.startsWith("dcim/") || bucket.equals("Camera", ignoreCase = true) -> "photo"
      else -> null
    }
  }

  private fun scanMedia(ctx: Context) {
    if (mediaSeen < 0) mediaSeen = newestMediaId(ctx)
    val wanted = Rules.cache.filter { Rules.typeOf(it) == "media" }.map { it.optJSONObject("when")?.optString("kind", "screenshot") ?: "screenshot" }.toSet() +
      (if (Subs.wants("media")) setOf("screenshot", "photo") else emptySet())
    val cols = mutableListOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.BUCKET_DISPLAY_NAME, MediaStore.Images.Media.MIME_TYPE)
    if (Build.VERSION.SDK_INT >= 29) cols += listOf(MediaStore.Images.Media.RELATIVE_PATH, MediaStore.Images.Media.IS_PENDING)
    val found = ArrayList<Triple<Long, String, Pair<String, String>>>() // id, kind, (name, mime)
    try {
      ctx.contentResolver.query(
        MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols.toTypedArray(),
        "${MediaStore.Images.Media._ID} > ?", arrayOf(mediaSeen.toString()), "${MediaStore.Images.Media._ID} ASC",
      )?.use { c ->
        var seen = mediaSeen
        while (c.moveToNext() && found.size < 5) {
          val id = c.getLong(0)
          // Still being written: look again on its next change, and nothing after it is skipped.
          if (Build.VERSION.SDK_INT >= 29 && c.getInt(5) == 1) break
          seen = id
          val rel = if (Build.VERSION.SDK_INT >= 29) c.getString(4).orEmpty() else ""
          val kind = mediaKind(rel, c.getString(2).orEmpty()) ?: continue
          if (kind in wanted) found.add(Triple(id, kind, c.getString(1).orEmpty() to c.getString(3).orEmpty()))
        }
        mediaSeen = seen
      }
    } catch (e: Exception) {
      Log.w(TAG, "media: scan failed", e)
      return
    }
    if (found.isEmpty()) return
    if (Rules.cache.isEmpty()) Rules.sync(ctx)
    for ((id, kind, meta) in found) {
      val uri = android.content.ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
      val copy = copyMedia(ctx, uri, id, meta.second) ?: continue
      val vars = mapOf("path" to copy.path, "uri" to uri.toString(), "name" to meta.first, "kind" to kind)
      Rules.signal(ctx, "media", vars) { t -> if (t.optString("kind", "screenshot") == kind) emptyMap() else null }
    }
  }

  /** A private copy Claude can read; the oldest go (at most MEDIA_KEEP, none older than a day). */
  private fun copyMedia(ctx: Context, uri: android.net.Uri, id: Long, mime: String): File? {
    val dir = mediaDir(ctx)
    val ext = when (mime) {
      "image/png" -> "png"
      "image/webp" -> "webp"
      "image/gif" -> "gif"
      else -> "jpg"
    }
    val out = File(dir, "$id.$ext")
    try {
      ctx.contentResolver.openInputStream(uri)?.use { input ->
        out.outputStream().use { o ->
          val buf = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > MEDIA_MAX_BYTES) throw java.io.IOException("picture over 20 MB")
            o.write(buf, 0, n)
          }
        }
      } ?: return null
    } catch (e: Exception) {
      Log.w(TAG, "media: cannot copy $uri", e)
      out.delete()
      return null
    }
    val now = System.currentTimeMillis()
    val files = dir.listFiles()?.sortedByDescending { it.lastModified() } ?: emptyList()
    files.forEachIndexed { i, f -> if (i >= MEDIA_KEEP || now - f.lastModified() > 86_400_000L) f.delete() }
    return out
  }

  // ---- notifications, launches, data ----------------------------------------------------------

  private fun onNotification(ctx: Context, sbn: StatusBarNotification, posted: Boolean) {
    if (!posted) {
      // Gone: the next notification under this key fires again.
      synchronized(firedFor) { firedFor.remove(sbn.key) }
      return
    }
    if (sbn.packageName == ctx.packageName) return
    val wanted = Rules.cache.any { Rules.typeOf(it) == "notification" && it.optJSONObject("when")?.optString("package") == sbn.packageName } ||
      Subs.wants("notification")
    if (!wanted) return
    val n = sbn.notification ?: return
    // Group summaries repeat their children. Ongoing ones count: a ride's ETA lives in one.
    if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    val title = n.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = (n.extras?.getCharSequence(Notification.EXTRA_TEXT) ?: n.extras?.getCharSequence(Notification.EXTRA_BIG_TEXT))?.toString() ?: ""
    val base = mapOf("title" to title, "text" to text, "package" to sbn.packageName)
    for (r in Rules.cache) {
      if (Rules.typeOf(r) != "notification") continue
      val t = r.optJSONObject("when") ?: continue
      if (t.optString("package") != sbn.packageName) continue
      val got = matchNotification(t, title, text) ?: continue
      // Posted and every update: once per notification while it shows, unless "every".
      if (!t.optBoolean("every")) {
        val first = synchronized(firedFor) {
          if (firedFor.size > 200) firedFor.clear()
          firedFor.getOrPut(sbn.key) { HashSet() }.add(Rules.keyOf(r))
        }
        if (!first) continue
      }
      Rules.fireLater(ctx, r, base + got, "notification")
    }
    Subs.signal("notification", base) { t -> if (t.optString("package") == sbn.packageName) matchNotification(t, title, text) else null }
  }

  /** Mirror of core.mjs matchNotification: {title, text, n} when it matches, else null. */
  fun matchNotification(t: JSONObject, title: String, text: String): Map<String, String>? {
    val all = "$title $text".trim()
    val contains = t.optString("contains")
    if (contains.isNotEmpty() && !all.contains(contains, ignoreCase = true)) return null
    val vars = HashMap<String, String>()
    vars["title"] = title
    vars["text"] = text
    val match = t.optString("match")
    if (match.isNotEmpty()) {
      val m = try { Regex(match, RegexOption.IGNORE_CASE).find(all) } catch (_: Exception) { null } ?: return null
      val g = m.groupValues.getOrNull(1)
      if (g != null && g.isNotEmpty()) vars["n"] = g
      val num = t.optJSONObject("number")
      if (num != null) {
        val n = g?.replace(',', '.')?.toDoubleOrNull() ?: return null
        if (!Rules.compare(n, num.optString("op"), num.optDouble("value"))) return null
      }
    }
    return vars
  }

  private fun onLaunched(ctx: Context, what: String) {
    val isHatch = what.startsWith("hatch:")
    // Usage events see this open too (it is an Android app): one signal, not two.
    if (!isHatch && usageOn) return
    val id = what.removePrefix("hatch:")
    Rules.signal(ctx, "appOpened", mapOf("package" to (if (isHatch) "" else what), "app" to (if (isHatch) id else ""))) { t ->
      val hit = if (isHatch) t.optString("app") == id else t.optString("package") == what
      if (hit) emptyMap() else null
    }
  }

  // ---- apps opened anywhere (usage access) ------------------------------------------------

  /**
   * How often usage events are read while the screen is on. Android has no
   * broadcast for "an app came to the front", so this polls; the CPU and
   * battery cost of a 2 s poll needs measuring on the S22. Off while the
   * screen is off and while no rule or live trigger wants appOpened.
   */
  private const val USAGE_POLL_MS = 2_000L
  @Volatile private var usageOn = false
  private var usageThread: HandlerThread? = null
  private var usageHandler: Handler? = null
  private var usageScreen: BroadcastReceiver? = null
  /** Events up to here were read. */
  private var usageSeen = 0L
  /** The app in front, as the events last said. */
  private var usageFront: String? = null

  private val usageTick = object : Runnable {
    override fun run() {
      val ctx = Rules.app ?: return
      if (!usageOn) return
      pollUsage(ctx)
      if (usageOn && ctx.getSystemService(PowerManager::class.java)?.isInteractive != false) usageHandler?.postDelayed(this, USAGE_POLL_MS)
    }
  }

  /** On the main thread (arm). Needs usage access; without it appOpened stays on launchObservers. */
  private fun watchUsage(ctx: Context, want: Boolean) {
    val need = want && RuleAccess.hasUsageAccess(ctx)
    if (need && !usageOn) {
      usageOn = true
      val t = HandlerThread("hatch-usage").also { it.start() }
      usageThread = t
      usageHandler = Handler(t.looper)
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
          val h = usageHandler ?: return
          h.removeCallbacks(usageTick)
          // Screen back on: start from now, so what happened while it was off does not fire.
          if (intent.action == Intent.ACTION_SCREEN_ON) h.post { usageSeen = System.currentTimeMillis(); usageTick.run() }
        }
      }
      usageScreen = r
      register(ctx, r, IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
      })
      usageHandler?.post { usageSeen = System.currentTimeMillis(); usageTick.run() }
      Log.i(TAG, "appOpened: watching usage events")
    } else if (!need && usageOn) {
      usageOn = false
      try { usageScreen?.let { ctx.unregisterReceiver(it) } } catch (_: Exception) {}
      usageScreen = null
      usageHandler?.removeCallbacks(usageTick)
      usageThread?.quitSafely()
      usageThread = null
      usageHandler = null
      usageFront = null
      Log.i(TAG, "appOpened: usage events off")
    }
  }

  /** On the usage thread: every activity that came to the front since the last read; a new app in front is an open. */
  private fun pollUsage(ctx: Context) {
    val usm = ctx.getSystemService(UsageStatsManager::class.java) ?: return
    val now = System.currentTimeMillis()
    val from = usageSeen
    val events = try {
      usm.queryEvents(from, now)
    } catch (e: Exception) {
      Log.w(TAG, "usage events failed", e)
      return
    } ?: return
    val e = UsageEvents.Event()
    var last = from
    while (events.hasNextEvent()) {
      if (!events.getNextEvent(e)) break
      if (e.timeStamp <= from) continue
      last = maxOf(last, e.timeStamp)
      if (e.eventType != UsageEvents.Event.ACTIVITY_RESUMED) continue
      val pkg = e.packageName ?: continue
      if (pkg == usageFront) continue
      val prev = usageFront
      usageFront = pkg
      if (prev != null && prev != ctx.packageName) {
        Rules.main.post {
          Rules.signal(ctx, "appClosed", mapOf("package" to prev, "app" to "")) { t -> if (t.optString("package") == prev) emptyMap() else null }
        }
      }
      // Hatch itself (home, its apps): those come from launchObservers.
      if (pkg == ctx.packageName) continue
      Rules.main.post {
        Rules.signal(ctx, "appOpened", mapOf("package" to pkg, "app" to "")) { t -> if (t.optString("package") == pkg) emptyMap() else null }
      }
    }
    usageSeen = maxOf(last, now - USAGE_POLL_MS)
  }

  // ---- sensors (orientation & shake), phone calls, network state --------------------------

  private var sensorListener: SensorEventListener? = null
  @Volatile private var wantOrientation = false
  @Volatile private var wantShake = false
  private var lastOrientation: String? = null
  private var candidateOrientation: String? = null
  private var candidateSince = 0L
  private var lastShakePeak = 0L
  private var shakeCount = 0
  private var lastShakeFire = 0L

  private fun watchSensors(ctx: Context, needOrientation: Boolean, needShake: Boolean) {
    wantOrientation = needOrientation
    wantShake = needShake
    val need = needOrientation || needShake
    val sm = ctx.getSystemService(SensorManager::class.java) ?: return
    if (need && sensorListener == null) {
      val accel = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
      lastOrientation = null
      candidateOrientation = null
      candidateSince = 0L
      shakeCount = 0
      val l = object : SensorEventListener {
        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        override fun onSensorChanged(event: SensorEvent) {
          val x = event.values[0]
          val y = event.values[1]
          val z = event.values[2]
          val now = System.currentTimeMillis()
          if (wantOrientation) {
            val next = when {
              z < -7.5f -> "faceDown"
              z > 6.5f -> "faceUp"
              else -> null
            }
            if (next != null) {
              if (next != candidateOrientation) {
                candidateOrientation = next
                candidateSince = now
              } else if (now - candidateSince >= 700L && next != lastOrientation) {
                val hadPrev = lastOrientation != null
                lastOrientation = next
                if (hadPrev) {
                  Rules.signal(ctx, "orientation", mapOf("orientation" to next)) { t ->
                    if (t.optString("on", "faceDown") == next) emptyMap() else null
                  }
                }
              }
            }
          }
          if (wantShake) {
            val g = sqrt(x * x + y * y + z * z) / SensorManager.GRAVITY_EARTH
            if (g > 2.4f && now - lastShakePeak >= 120L && now - lastShakeFire >= 1500L) {
              shakeCount = if (now - lastShakePeak <= 600L) shakeCount + 1 else 1
              lastShakePeak = now
              if (shakeCount >= 2) {
                shakeCount = 0
                lastShakeFire = now
                Rules.signal(ctx, "shake", emptyMap()) { emptyMap() }
              }
            }
          }
        }
      }
      sm.registerListener(l, accel, SensorManager.SENSOR_DELAY_NORMAL)
      sensorListener = l
    } else if (!need && sensorListener != null) {
      try { sm.unregisterListener(sensorListener) } catch (_: Exception) {}
      sensorListener = null
      lastOrientation = null
      candidateOrientation = null
    }
  }

  private var callReceiver: BroadcastReceiver? = null
  private var lastCallState: String = TelephonyManager.EXTRA_STATE_IDLE

  private fun watchCall(ctx: Context, want: Boolean) {
    val need = want && RuleAccess.has(ctx, "phone")
    if (need && callReceiver == null) {
      lastCallState = TelephonyManager.EXTRA_STATE_IDLE
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
          if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
          val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
          val prev = lastCallState
          if (state == prev) return
          lastCallState = state
          val ev = when {
            state == TelephonyManager.EXTRA_STATE_RINGING -> "ringing"
            state == TelephonyManager.EXTRA_STATE_OFFHOOK && prev == TelephonyManager.EXTRA_STATE_RINGING -> "answered"
            state == TelephonyManager.EXTRA_STATE_IDLE && prev == TelephonyManager.EXTRA_STATE_OFFHOOK -> "ended"
            state == TelephonyManager.EXTRA_STATE_IDLE && prev == TelephonyManager.EXTRA_STATE_RINGING -> "missed"
            else -> return
          }
          Rules.signal(c, "call", mapOf("call" to ev)) { t -> if (t.optString("on") == ev) emptyMap() else null }
        }
      }
      callReceiver = r
      register(ctx, r, IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED))
    } else if (!need && callReceiver != null) {
      try { ctx.unregisterReceiver(callReceiver) } catch (_: Exception) {}
      callReceiver = null
    }
  }

  private var netCallback: ConnectivityManager.NetworkCallback? = null
  private var netOnline: Boolean? = null
  private var netRoaming: Boolean? = null

  @SuppressLint("MissingPermission")
  private fun watchNetwork(ctx: Context, need: Boolean) {
    val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
    if (need && netCallback == null) {
      netOnline = null
      netRoaming = null
      val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
          val online = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
          val roaming = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)
          val wasOnline = netOnline
          val wasRoaming = netRoaming
          netOnline = online
          netRoaming = roaming
          if (wasOnline == false && online) {
            Rules.signal(ctx, "network", mapOf("network" to "online")) { t -> if (t.optString("on") == "online") emptyMap() else null }
          }
          if (wasRoaming == false && roaming) {
            Rules.signal(ctx, "network", mapOf("network" to "roaming")) { t -> if (t.optString("on") == "roaming") emptyMap() else null }
          }
        }
        override fun onLost(network: Network) {
          if (netOnline == true) {
            netOnline = false
            Rules.signal(ctx, "network", mapOf("network" to "offline")) { t -> if (t.optString("on") == "offline") emptyMap() else null }
          }
        }
      }
      try {
        cm.registerDefaultNetworkCallback(cb)
        netCallback = cb
      } catch (e: Exception) {
        Log.w(TAG, "network watcher failed", e)
      }
    } else if (!need && netCallback != null) {
      try { cm.unregisterNetworkCallback(netCallback!!) } catch (_: Exception) {}
      netCallback = null
      netOnline = null
      netRoaming = null
    }
  }

  /** DataStore appended a line (any React instance, this process). Debounced 2 s per collection. */
  /** `app` and `collection` from the engine's change event ("" collection: anything in that app). */
  private fun onData(ctx: Context, app: String, collection: String) {
    if (Rules.running.get() > 0 || app.isEmpty()) return
    fun hit(t: JSONObject?) = t != null && t.optString("app") == app && (collection.isEmpty() || t.optString("collection") == collection)
    if (Rules.cache.none { Rules.typeOf(it) == "data" && hit(it.optJSONObject("when")) } && !Subs.wants("data")) return
    val key = "$app/$collection"
    synchronized(pendingData) { if (!pendingData.add(key)) return }
    Rules.main.postDelayed({
      synchronized(pendingData) { pendingData.remove(key) }
      Rules.signal(ctx, "data", mapOf("collection" to collection, "app" to app)) { t -> if (hit(t)) emptyMap() else null }
    }, 2_000)
  }

  /** What is true now, for "if" states and hatch.automations.state(). */
  fun now(ctx: Context): JSONObject {
    val st = Rules.state(ctx)
    val battery = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val level = battery?.let { i ->
      val l = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
      val s = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
      if (l >= 0 && s > 0) l * 100 / s else null
    }
    val pm = ctx.getSystemService(android.os.PowerManager::class.java)
    val nm = ctx.getSystemService(android.app.NotificationManager::class.java)
    return JSONObject()
      .put("charging", (battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
      .put("battery", level ?: JSONObject.NULL)
      .put("wifi", ssid(ctx) ?: st.optJSONObject("wifi")?.optString("ssid")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
      .put("bluetooth", st.optJSONArray("bluetooth") ?: JSONArray())
      .put("headphones", headphonesIn(ctx))
      .put("screen", pm?.isInteractive == true)
      .put("dnd", (nm?.currentInterruptionFilter ?: 1) > 1)
      .put("places", st.optJSONArray("inside") ?: JSONArray())
      .put("time", Instant.now().atZone(Rules.zone).toLocalTime().toString().take(5))
  }
}

/** "if" states (all must hold). */
object RuleStates {
  suspend fun holds(ctx: Context, c: JSONObject, ruleApp: String): Boolean {
    val now = RuleWatchers.now(ctx)
    val on = c.optBoolean("on", true)
    return when (c.optString("type")) {
      "time" -> {
        val hm = now.optString("time")
        val from = c.optString("from")
        val to = c.optString("to")
        if (from == to) true else if (from < to) hm >= from && hm < to else hm >= from || hm < to
      }
      "day" -> {
        val days = c.optJSONArray("days") ?: JSONArray()
        val dow = Instant.now().atZone(Rules.zone).dayOfWeek.value
        (0 until days.length()).any { days.optInt(it) == dow }
      }
      "place" -> {
        val inside = now.optJSONArray("places") ?: JSONArray()
        val at = (0 until inside.length()).any { inside.optString(it) == c.optString("place") }
        at == c.optBoolean("at", true)
      }
      "wifi" -> {
        val ssid = if (now.isNull("wifi")) null else now.optString("wifi")
        val want = c.optString("ssid")
        val hit = ssid != null && (want.isEmpty() || want.equals(ssid, ignoreCase = true))
        hit == on
      }
      "bluetooth" -> {
        val list = now.optJSONArray("bluetooth") ?: JSONArray()
        val want = c.optString("device")
        val hit = (0 until list.length()).any { want.isEmpty() || list.optString(it).contains(want, ignoreCase = true) }
        hit == on
      }
      "charging" -> now.optBoolean("charging") == on
      "screen" -> now.optBoolean("screen") == on
      "dnd" -> now.optBoolean("dnd") == on
      "headphones" -> now.optBoolean("headphones") == on
      "battery" -> !now.isNull("battery") && Rules.compare(now.optDouble("battery"), c.optString("op"), c.optDouble("value"))
      "data" -> Rules.compare(Rules.measure(ctx, c, ruleApp), c.optString("op"), c.optDouble("value"))
      else -> false
    }
  }

  /** For the run log: which state did not hold. */
  fun line(c: JSONObject): String = when (c.optString("type")) {
    "data" -> "${c.optString("collection")} ${c.optString("op")} ${c.opt("value")}"
    "time" -> "between ${c.optString("from")} and ${c.optString("to")}"
    "place" -> (if (c.optBoolean("at", true)) "at " else "not at ") + c.optString("place")
    else -> c.optString("type")
  }
}

class RuleWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    if (!Backup.opened()) return Result.retry() // a restore is halfway
    val ctx = applicationContext
    when (inputData.getString("mode")) {
      "due" -> Rules.runDue(ctx, inputData.getLong("woke", 0L))
      "fire" -> {
        val key = inputData.getString("key") ?: return Result.success()
        val manual = inputData.getBoolean("manual", false)
        val r = Rules.find(ctx, key) ?: return Result.success()
        val ov = Rules.state(ctx).optJSONObject("overrides") ?: JSONObject()
        // Run now works on a rule that is off; triggers do not.
        if (!manual && !Rules.isOn(r, ov)) return Result.success()
        val vars = HashMap<String, String>()
        try {
          val j = JSONObject(inputData.getString("vars") ?: "{}")
          for (k in j.keys()) vars[k] = j.optString(k)
        } catch (_: Exception) {
        }
        Rules.fire(ctx, r, vars, JSONObject().put("why", inputData.getString("why")), inputData.getInt("depth", 0), manual)
      }
      "button" -> Rules.button(ctx, inputData.getString("key") ?: "", inputData.getInt("step", 0), inputData.getInt("button", 0))
      "undo" -> RulePhone.undo(ctx, inputData.getString("app") ?: "", inputData.getString("commit") ?: "")
    }
    return Result.success()
  }

  override suspend fun getForegroundInfo(): ForegroundInfo = Rules.foregroundInfo(applicationContext)
}

/** Hatch's own broadcasts: the alarm, a registry change, buttons, Wi-Fi, places. Not exported. */
class RuleReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      RuleWatchers.ACTION_ALARM -> RuleAlarmService.start(context)
      RuleWatchers.ACTION_CHANGED -> {
        val pending = goAsync()
        Thread({
          try { Rules.sync(context) } finally { pending.finish() }
        }, "hatch-rules-sync").start()
      }
      RuleWatchers.ACTION_BUTTON -> Rules.enqueue(
        context,
        workDataOf("mode" to "button", "key" to intent.getStringExtra("key"), "step" to intent.getIntExtra("step", 0), "button" to intent.getIntExtra("button", 0)),
        "hatch-rule-button",
      )
      RuleWatchers.ACTION_STOP -> {
        val key = intent.getStringExtra("key") ?: return
        Thread({
          Rules.setOn(context, key, false)
          context.getSystemService(android.app.NotificationManager::class.java)?.cancel(Rules.notifyId(key))
          Rules.log(context, JSONObject().put("key", key).put("app", key.substringBefore('/')).put("switched", "off").put("why", "Stop this"))
        }, "hatch-rules-stop").start()
      }
      RuleWatchers.ACTION_UNDO -> Rules.enqueue(
        context,
        workDataOf("mode" to "undo", "app" to intent.getStringExtra("app"), "commit" to intent.getStringExtra("commit")),
        "hatch-rule-undo",
      )
      RuleWatchers.ACTION_WIFI -> {
        val pending = goAsync()
        Thread({
          try {
            if (Rules.cache.isEmpty()) Rules.sync(context)
            RuleWatchers.onWifiIntent(context, intent)
          } finally {
            pending.finish()
          }
        }, "hatch-rules-wifi").start()
      }
      RuleWatchers.ACTION_PLACE -> {
        val pending = goAsync()
        Thread({
          try { RuleWatchers.onPlace(context, intent) } finally { pending.finish() }
        }, "hatch-rules-place").start()
      }
    }
  }
}

/** Bluetooth connects and disconnects. Enabled only while a rule needs it (RuleWatchers.watchBluetooth). */
class RuleBluetoothReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    Thread({
      try { RuleWatchers.onBluetooth(context, intent) } finally { pending.finish() }
    }, "hatch-rules-bt").start()
  }
}

/** Boot, app update, clock and time-zone changes, exact-alarm permission: re-arm, and run what was due. */
class RuleSystemReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    Thread({
      try { Rules.sync(context) } finally { pending.finish() }
    }, "hatch-rules-sync").start()
  }
}

/** adb only (the sender needs android.permission.DUMP): run one rule now, what is due, or a fake notification match. */
class RuleTestReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      "dev.hatch.RULE_RUN" -> Rules.runNow(context, intent.getStringExtra("key") ?: return)
      "dev.hatch.RULE_DUE" -> Rules.enqueueDue(context)
    }
  }
}
