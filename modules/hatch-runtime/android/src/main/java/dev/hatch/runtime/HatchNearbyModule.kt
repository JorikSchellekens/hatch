package dev.hatch.runtime

import android.content.Context
import android.util.Base64
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CompletableDeferred

/**
 * hatch.nearby (SPEC 7): Nearby Connections, P2P_CLUSTER, auto-accept.
 * One module per React instance; everything it opens closes when its instance
 * is destroyed. Received apps need the "nearby" grant for every call.
 * Bytes cross the bridge as base64; the JS facade turns them into Uint8Array.
 */
class HatchNearbyModule : Module(), NearbyHub.Owner {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val instanceId: String get() = Instances.idOf(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("HatchNearby")

    Events("nearby:found", "nearby:lost", "nearby:connected", "nearby:disconnected", "nearby:payload", "nearby:stopped")

    OnDestroy { NearbyHub.stopAll(this@HatchNearbyModule) }

    /** Largest byte array send() takes (Nearby's BYTES payload limit). */
    Constant("maxBytes") { ConnectionsClient.MAX_BYTES_DATA_SIZE }

    AsyncFunction("advertise") Coroutine { serviceId: String, name: String? ->
      gate(serviceId)
      NearbyHub.advertise(context, this@HatchNearbyModule, serviceId, name?.takeIf { it.isNotBlank() } ?: NearbyHub.localName(context))
    }

    AsyncFunction("discover") Coroutine { serviceId: String ->
      gate(serviceId)
      NearbyHub.discover(context, this@HatchNearbyModule, serviceId)
    }

    AsyncFunction("stopAdvertising") { NearbyHub.stopAdvertising(this@HatchNearbyModule) }
    AsyncFunction("stopDiscovery") { NearbyHub.stopDiscovery(this@HatchNearbyModule) }

    AsyncFunction("connect") Coroutine { endpointId: String, name: String? ->
      gate(null)
      val ok = NearbyHub.connect(context, this@HatchNearbyModule, endpointId, name?.takeIf { it.isNotBlank() } ?: NearbyHub.localName(context))
      if (!ok) throw CodedException("ERR_NEARBY_CONNECT", "Could not connect to $endpointId", null)
    }

    AsyncFunction("send") Coroutine { endpointId: String, base64: String ->
      gate(null)
      val bytes = Base64.decode(base64, Base64.NO_WRAP)
      if (bytes.size > ConnectionsClient.MAX_BYTES_DATA_SIZE) {
        throw CodedException("ERR_NEARBY_TOO_BIG", "send() takes at most ${ConnectionsClient.MAX_BYTES_DATA_SIZE} bytes; split the data", null)
      }
      try {
        NearbyHub.send(context, this@HatchNearbyModule, endpointId, Payload.fromBytes(bytes))
      } catch (e: IllegalArgumentException) {
        throw CodedException("ERR_NEARBY_NOT_CONNECTED", e.message, e)
      }
    }

    AsyncFunction("disconnect") { endpointId: String -> NearbyHub.disconnect(this@HatchNearbyModule, endpointId) }

    AsyncFunction("stopAll") { NearbyHub.stopAll(this@HatchNearbyModule) }
  }

  /** Grants check (received apps), the reserved share service, and Android runtime permissions. */
  private suspend fun gate(serviceId: String?) {
    if (!Grants.checkGrant(instanceId, Grants.NEARBY)) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed to use nearby phones", null)
    }
    if (serviceId == NearbyHub.SHARE_SERVICE) {
      throw CodedException("ERR_RESERVED", "${NearbyHub.SHARE_SERVICE} is reserved for Send to nearby phone", null)
    }
    if (!ensurePermissions(appContext.permissions, context)) {
      throw CodedException("ERR_NO_PERMISSION", "Hatch needs the Nearby devices permission", null)
    }
  }

  private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

  // ---- NearbyHub.Owner ----
  override fun onFound(endpointId: String, name: String, serviceId: String) =
    sendEvent("nearby:found", mapOf("endpointId" to endpointId, "name" to name, "serviceId" to serviceId))

  override fun onLost(endpointId: String) = sendEvent("nearby:lost", mapOf("endpointId" to endpointId))

  override fun onConnected(endpointId: String, name: String) =
    sendEvent("nearby:connected", mapOf("endpointId" to endpointId, "name" to name))

  override fun onDisconnected(endpointId: String) = sendEvent("nearby:disconnected", mapOf("endpointId" to endpointId))

  override fun onPayload(endpointId: String, payload: Payload) {
    if (payload.type != Payload.Type.BYTES) return // hatch.nearby sends bytes only
    val bytes = payload.asBytes() ?: return
    sendEvent("nearby:payload", mapOf("endpointId" to endpointId, "bytes" to b64(bytes)))
  }

  override fun onTransfer(endpointId: String, update: PayloadTransferUpdate) {}

  override fun onPreempted(what: String) = sendEvent("nearby:stopped", mapOf("what" to what))

  companion object {
    /** Asks for Nearby's Android permissions if missing. True when all are granted. */
    suspend fun ensurePermissions(permissions: Permissions?, context: Context): Boolean {
      if (NearbyHub.hasPermissions(context)) return true
      val pm = permissions ?: return false
      val done = CompletableDeferred<Boolean>()
      pm.askForPermissions({ _ -> done.complete(NearbyHub.hasPermissions(context)) }, *NearbyHub.permissions())
      return done.await()
    }
  }
}
