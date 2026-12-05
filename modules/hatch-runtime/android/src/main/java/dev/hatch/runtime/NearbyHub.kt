package dev.hatch.runtime

import android.Manifest
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import com.google.android.gms.tasks.Task
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * One Nearby Connections client for the whole process (Google Play services),
 * shared by hatch.nearby in every React instance and by Send to nearby phone.
 *
 * Nearby allows one advertising session and one discovery session per app at a
 * time, so each has an owner. A new owner takes over (last caller wins); the
 * share receiver is the lowest priority and steps aside for any app.
 * Strategy P2P_CLUSTER, and every incoming connection is accepted (SPEC 7).
 */
object NearbyHub {
  private const val TAG = "HatchNearby"
  val STRATEGY: Strategy = Strategy.P2P_CLUSTER
  const val SHARE_SERVICE = "dev.hatch.share"

  interface Owner {
    fun onFound(endpointId: String, name: String, serviceId: String) {}
    fun onLost(endpointId: String) {}
    fun onConnected(endpointId: String, name: String) {}
    fun onDisconnected(endpointId: String) {}
    fun onPayload(endpointId: String, payload: Payload) {}
    fun onTransfer(endpointId: String, update: PayloadTransferUpdate) {}
    /** Another owner took over advertising or discovery. */
    fun onPreempted(what: String) {}
  }

  private var client: ConnectionsClient? = null
  var advertiser: Owner? = null
    private set
  var advertisingService: String? = null
    private set
  var discoverer: Owner? = null
    private set
  private val endpointOwner = HashMap<String, Owner>()
  private val endpointName = HashMap<String, String>()
  private val connecting = HashMap<String, CompletableDeferred<Boolean>>()

  fun client(context: Context): ConnectionsClient =
    client ?: Nearby.getConnectionsClient(context.applicationContext).also { client = it }

  /** Runtime permissions Nearby Connections needs on this Android version. */
  fun permissions(): Array<String> {
    val p = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
    if (Build.VERSION.SDK_INT >= 31) {
      p += Manifest.permission.BLUETOOTH_SCAN
      p += Manifest.permission.BLUETOOTH_ADVERTISE
      p += Manifest.permission.BLUETOOTH_CONNECT
    }
    if (Build.VERSION.SDK_INT >= 33) p += Manifest.permission.NEARBY_WIFI_DEVICES
    return p.toTypedArray()
  }

  fun hasPermissions(context: Context): Boolean {
    fun has(p: String) = context.checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED
    // Approximate location is enough.
    val location = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)
    return location && permissions().filter { !it.endsWith("_LOCATION") }.all { has(it) }
  }

  /** This phone's name as other phones see it. */
  fun localName(context: Context): String =
    Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() }
      ?: Build.MODEL ?: "Hatch phone"

  private val lifecycle = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
      val owner = synchronized(this@NearbyHub) {
        val o = endpointOwner[endpointId] ?: advertiser ?: discoverer
        if (o != null) {
          endpointOwner[endpointId] = o
          endpointName[endpointId] = info.endpointName
        }
        o
      }
      val c = client ?: return
      if (owner == null) {
        c.rejectConnection(endpointId)
        return
      }
      c.acceptConnection(endpointId, payloads).addOnFailureListener { Log.w(TAG, "accept $endpointId failed", it) }
    }

    override fun onConnectionResult(endpointId: String, resolution: ConnectionResolution) {
      val ok = resolution.status.isSuccess
      val (owner, name, waiter) = synchronized(this@NearbyHub) {
        if (!ok) endpointOwner.remove(endpointId)
        Triple(endpointOwner[endpointId], endpointName[endpointId] ?: "", connecting.remove(endpointId))
      }
      waiter?.complete(ok)
      if (ok) owner?.onConnected(endpointId, name)
      else Log.i(TAG, "connection to $endpointId failed: ${resolution.status.statusCode}")
    }

    override fun onDisconnected(endpointId: String) {
      val owner = synchronized(this@NearbyHub) {
        endpointName.remove(endpointId)
        endpointOwner.remove(endpointId)
      }
      owner?.onDisconnected(endpointId)
    }
  }

  private val payloads = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      synchronized(this@NearbyHub) { endpointOwner[endpointId] }?.onPayload(endpointId, payload)
    }

    override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
      synchronized(this@NearbyHub) { endpointOwner[endpointId] }?.onTransfer(endpointId, update)
    }
  }

  private val discovery = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      discoverer?.onFound(endpointId, info.endpointName, info.serviceId)
    }

    override fun onEndpointLost(endpointId: String) {
      discoverer?.onLost(endpointId)
    }
  }

  suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { cont ->
    addOnSuccessListener { cont.resume(it) }
    addOnFailureListener { cont.resumeWithException(it) }
    addOnCanceledListener { cont.cancel() }
  }

  suspend fun advertise(context: Context, owner: Owner, serviceId: String, name: String) {
    val c = client(context)
    val previous = synchronized(this) { advertiser }
    if (previous != null) {
      c.stopAdvertising()
      if (previous !== owner) previous.onPreempted("advertise")
    }
    synchronized(this) {
      advertiser = owner
      advertisingService = serviceId
    }
    try {
      c.startAdvertising(name, serviceId, lifecycle, AdvertisingOptions.Builder().setStrategy(STRATEGY).build()).await()
    } catch (e: Exception) {
      synchronized(this) {
        if (advertiser === owner) {
          advertiser = null
          advertisingService = null
        }
      }
      throw e
    }
  }

  suspend fun discover(context: Context, owner: Owner, serviceId: String) {
    val c = client(context)
    val previous = synchronized(this) { discoverer }
    if (previous != null) {
      c.stopDiscovery()
      if (previous !== owner) previous.onPreempted("discover")
    }
    synchronized(this) { discoverer = owner }
    try {
      c.startDiscovery(serviceId, discovery, DiscoveryOptions.Builder().setStrategy(STRATEGY).build()).await()
    } catch (e: Exception) {
      synchronized(this) { if (discoverer === owner) discoverer = null }
      throw e
    }
  }

  fun stopAdvertising(owner: Owner) {
    val mine = synchronized(this) {
      (advertiser === owner).also {
        if (it) {
          advertiser = null
          advertisingService = null
        }
      }
    }
    if (mine) client?.stopAdvertising()
  }

  fun stopDiscovery(owner: Owner) {
    val mine = synchronized(this) { (discoverer === owner).also { if (it) discoverer = null } }
    if (mine) client?.stopDiscovery()
  }

  /** Connects to a found endpoint. Resolves true when the connection is up. */
  suspend fun connect(context: Context, owner: Owner, endpointId: String, localName: String): Boolean {
    val waiter = CompletableDeferred<Boolean>()
    synchronized(this) {
      endpointOwner[endpointId] = owner
      connecting[endpointId] = waiter
    }
    try {
      client(context).requestConnection(localName, endpointId, lifecycle).await()
    } catch (e: Exception) {
      synchronized(this) {
        connecting.remove(endpointId)
        endpointOwner.remove(endpointId)
      }
      throw e
    }
    return waiter.await()
  }

  fun owns(owner: Owner, endpointId: String) = synchronized(this) { endpointOwner[endpointId] === owner }

  fun nameOf(endpointId: String): String = synchronized(this) { endpointName[endpointId] ?: "" }

  suspend fun send(context: Context, owner: Owner, endpointId: String, payload: Payload) {
    require(owns(owner, endpointId)) { "Not connected to $endpointId" }
    client(context).sendPayload(endpointId, payload).await()
  }

  fun disconnect(owner: Owner, endpointId: String) {
    val mine = synchronized(this) {
      (endpointOwner[endpointId] === owner).also {
        if (it) {
          endpointOwner.remove(endpointId)
          endpointName.remove(endpointId)
        }
      }
    }
    if (mine) client?.disconnectFromEndpoint(endpointId)
  }

  /** Stops everything this owner started: advertising, discovery and its connections. */
  fun stopAll(owner: Owner) {
    stopAdvertising(owner)
    stopDiscovery(owner)
    val mine = synchronized(this) { endpointOwner.filterValues { it === owner }.keys.toList() }
    mine.forEach { disconnect(owner, it) }
  }
}
