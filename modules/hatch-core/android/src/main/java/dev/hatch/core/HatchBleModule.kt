package dev.hatch.core

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattServer
import android.bluetooth.BluetoothGattServerCallback
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.content.Context
import android.os.Build
import android.os.ParcelUuid
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The native half of hatch.ble (SPEC 7): advertising and the GATT server.
 * Scanning and the GATT client wrap react-native-ble-plx in the JS facade,
 * which calls [check] first so those calls go through the grants hook too.
 * The JS facade asks for the runtime permissions before calling in here.
 */
@SuppressLint("MissingPermission")
@Suppress("DEPRECATION")
class HatchBleModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val worker = Executors.newSingleThreadExecutor()
  private var advertiseCallback: AdvertiseCallback? = null
  private var server: BluetoothGattServer? = null

  /** Current value per "service/characteristic" (lower-case UUIDs). */
  private val values = ConcurrentHashMap<String, ByteArray>()
  /** Devices subscribed per "service/characteristic", with whether they asked for indications. */
  private val subscribers = ConcurrentHashMap<String, ConcurrentHashMap<String, Boolean>>()
  private val connected = ConcurrentHashMap<String, BluetoothDevice>()
  private val prepared = ConcurrentHashMap<String, Pair<String, ByteArrayOutputStream>>()
  @Volatile private var notifyLatch: CountDownLatch? = null

  override fun definition() = ModuleDefinition {
    Name("HatchBle")

    Events("ble:serverRead", "ble:serverWrite", "ble:serverSubscribe", "ble:serverConnection")

    // The grants hook for the ble-plx side of hatch.ble.
    AsyncFunction("check") {
      Grants.require(appContext, "ble")
      Unit
    }

    AsyncFunction("advertise") { opts: Map<String, Any?>, promise: Promise ->
      Grants.require(appContext, "ble")
      val adapter = adapter()
      val advertiser = adapter.bluetoothLeAdvertiser
        ?: throw CodedException("ERR_BLE_UNSUPPORTED", "This phone cannot advertise over Bluetooth LE", null)
      stopAdvertising()

      @Suppress("UNCHECKED_CAST")
      val uuids = (opts["serviceUuids"] as? List<String>) ?: emptyList()
      val connectable = opts["connectable"] as? Boolean ?: false
      val includeName = opts["includeName"] as? Boolean ?: false
      val data = AdvertiseData.Builder().setIncludeDeviceName(false)
      for (u in uuids) data.addServiceUuid(ParcelUuid(parseUuid(u)))
      val manufacturer = opts["manufacturerData"] as? Map<*, *>
      manufacturer?.let { m ->
        val id = (m["companyId"] as? Number)?.toInt()
          ?: throw CodedException("ERR_BLE_ARGS", "manufacturerData needs companyId", null)
        val bytes = (m["data"] as? String)?.let { Base64.decode(it, Base64.NO_WRAP) } ?: ByteArray(0)
        data.addManufacturerData(id, bytes)
      }
      val scanResponse = AdvertiseData.Builder().setIncludeDeviceName(includeName).build()
      val settings = AdvertiseSettings.Builder()
        .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
        .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
        .setConnectable(connectable)
        .setTimeout(0)
        .build()
      val cb = object : AdvertiseCallback() {
        override fun onStartSuccess(settingsInEffect: AdvertiseSettings) = promise.resolve(null)
        override fun onStartFailure(errorCode: Int) {
          advertiseCallback = null
          promise.reject(CodedException("ERR_BLE_ADVERTISE", advertiseError(errorCode), null))
        }
      }
      advertiseCallback = cb
      guard { advertiser.startAdvertising(settings, data.build(), scanResponse, cb) }
    }

    AsyncFunction("stopAdvertise") {
      stopAdvertising()
      Unit
    }

    AsyncFunction("gattStart") { defs: List<Map<String, Any?>>, promise: Promise ->
      Grants.require(appContext, "ble")
      adapter()
      stopServer()
      worker.execute {
        try {
          val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
          val added = arrayOfNulls<CountDownLatch>(1)
          var addStatus = BluetoothGatt.GATT_SUCCESS
          val callback = serverCallback { status ->
            addStatus = status
            added[0]?.countDown()
          }
          val s = guard { manager.openGattServer(context, callback) }
            ?: throw CodedException("ERR_BLE_GATT", "Could not open the GATT server", null)
          server = s
          for (svc in buildServices(defs)) {
            val latch = CountDownLatch(1)
            added[0] = latch
            if (!guard { s.addService(svc) }) throw CodedException("ERR_BLE_GATT", "Could not add service ${svc.uuid}", null)
            if (!latch.await(WAIT_S, TimeUnit.SECONDS) || addStatus != BluetoothGatt.GATT_SUCCESS) {
              throw CodedException("ERR_BLE_GATT", "Service ${svc.uuid} was not added (status $addStatus)", null)
            }
          }
          promise.resolve(null)
        } catch (e: Throwable) {
          stopServer()
          promise.reject(e as? CodedException ?: CodedException("ERR_BLE_GATT", e.message ?: e.toString(), e))
        }
      }
    }

    AsyncFunction("gattStop") {
      stopServer()
      Unit
    }

    AsyncFunction("gattSetValue") { service: String, characteristic: String, data: String ->
      Grants.require(appContext, "ble")
      values[key(service, characteristic)] = Base64.decode(data, Base64.NO_WRAP)
      Unit
    }

    AsyncFunction("gattNotify") { service: String, characteristic: String, data: String, deviceId: String?, promise: Promise ->
      Grants.require(appContext, "ble")
      val s = server ?: throw CodedException("ERR_BLE_GATT", "Start the GATT server first", null)
      val k = key(service, characteristic)
      val bytes = Base64.decode(data, Base64.NO_WRAP)
      values[k] = bytes
      worker.execute {
        try {
          val chr = s.getService(parseUuid(service))?.getCharacteristic(parseUuid(characteristic))
            ?: throw CodedException("ERR_BLE_GATT", "No characteristic $characteristic in $service", null)
          var sent = 0
          for ((addr, indicate) in subscribers[k]?.toMap() ?: emptyMap()) {
            if (deviceId != null && !deviceId.equals(addr, true)) continue
            val device = connected[addr] ?: continue
            val latch = CountDownLatch(1)
            notifyLatch = latch
            val ok = guard {
              if (Build.VERSION.SDK_INT >= 33) {
                s.notifyCharacteristicChanged(device, chr, indicate, bytes) == BluetoothGatt.GATT_SUCCESS
              } else {
                chr.setValue(bytes)
                s.notifyCharacteristicChanged(device, chr, indicate)
              }
            }
            // Android needs onNotificationSent before the next notification to a device.
            if (ok) {
              latch.await(WAIT_S, TimeUnit.SECONDS)
              sent += 1
            }
          }
          promise.resolve(sent)
        } catch (e: Throwable) {
          promise.reject(e as? CodedException ?: CodedException("ERR_BLE_GATT", e.message ?: e.toString(), e))
        }
      }
    }

    OnDestroy {
      stopAdvertising()
      stopServer()
      worker.shutdownNow()
    }
  }

  // ---- helpers ----

  private fun adapter(): BluetoothAdapter {
    val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    val a = manager?.adapter ?: throw CodedException("ERR_BLE_UNSUPPORTED", "This phone has no Bluetooth", null)
    if (!a.isEnabled) throw CodedException("ERR_BLE_OFF", "Bluetooth is off", null)
    return a
  }

  /** Turns a missing runtime permission into a clear error. */
  private fun <T> guard(block: () -> T): T =
    try {
      block()
    } catch (e: SecurityException) {
      throw CodedException("ERR_BLE_PERMISSION", "Bluetooth permission is missing: ${e.message}", e)
    }

  private fun stopAdvertising() {
    val cb = advertiseCallback ?: return
    advertiseCallback = null
    try {
      (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
        ?.adapter?.bluetoothLeAdvertiser?.stopAdvertising(cb)
    } catch (_: Throwable) {}
  }

  private fun stopServer() {
    val s = server ?: return
    server = null
    try { s.clearServices() } catch (_: Throwable) {}
    try { s.close() } catch (_: Throwable) {}
    values.clear()
    subscribers.clear()
    connected.clear()
    prepared.clear()
  }

  private fun parseUuid(s: String): UUID {
    val t = s.trim().lowercase()
    return when (t.length) {
      4 -> UUID.fromString("0000$t-0000-1000-8000-00805f9b34fb")
      8 -> UUID.fromString("$t-0000-1000-8000-00805f9b34fb")
      else -> UUID.fromString(t)
    }
  }

  private fun key(service: String, characteristic: String) = "${parseUuid(service)}/${parseUuid(characteristic)}"
  private fun key(chr: BluetoothGattCharacteristic) = "${chr.service.uuid}/${chr.uuid}"

  private fun buildServices(defs: List<Map<String, Any?>>): List<BluetoothGattService> = defs.map { d ->
    val svcUuid = d["uuid"] as? String ?: throw CodedException("ERR_BLE_ARGS", "Each service needs a uuid", null)
    val svc = BluetoothGattService(parseUuid(svcUuid), BluetoothGattService.SERVICE_TYPE_PRIMARY)
    @Suppress("UNCHECKED_CAST")
    for (c in (d["characteristics"] as? List<Map<String, Any?>>) ?: emptyList()) {
      val chrUuid = c["uuid"] as? String ?: throw CodedException("ERR_BLE_ARGS", "Each characteristic needs a uuid", null)
      @Suppress("UNCHECKED_CAST")
      val propNames = (c["properties"] as? List<String>) ?: listOf("read")
      var props = 0
      var perms = 0
      for (p in propNames) when (p) {
        "read" -> { props = props or BluetoothGattCharacteristic.PROPERTY_READ; perms = perms or BluetoothGattCharacteristic.PERMISSION_READ }
        "write" -> { props = props or BluetoothGattCharacteristic.PROPERTY_WRITE; perms = perms or BluetoothGattCharacteristic.PERMISSION_WRITE }
        "writeWithoutResponse" -> { props = props or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE; perms = perms or BluetoothGattCharacteristic.PERMISSION_WRITE }
        "notify" -> props = props or BluetoothGattCharacteristic.PROPERTY_NOTIFY
        "indicate" -> props = props or BluetoothGattCharacteristic.PROPERTY_INDICATE
        else -> throw CodedException("ERR_BLE_ARGS", "Unknown characteristic property \"$p\"", null)
      }
      val chr = BluetoothGattCharacteristic(parseUuid(chrUuid), props, perms)
      if (props and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0) {
        chr.addDescriptor(
          BluetoothGattDescriptor(CCCD, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE)
        )
      }
      svc.addCharacteristic(chr)
      values["${svc.uuid}/${chr.uuid}"] = (c["value"] as? String)?.let { Base64.decode(it, Base64.NO_WRAP) } ?: ByteArray(0)
    }
    svc
  }

  private fun respond(device: BluetoothDevice, requestId: Int, status: Int, offset: Int, value: ByteArray?) {
    try { server?.sendResponse(device, requestId, status, offset, value) } catch (_: Throwable) {}
  }

  private fun emit(name: String, body: Map<String, Any?>) {
    try { sendEvent(name, body) } catch (_: Throwable) {}
  }

  private fun serverCallback(onAdded: (Int) -> Unit) = object : BluetoothGattServerCallback() {
    override fun onServiceAdded(status: Int, service: BluetoothGattService) = onAdded(status)

    override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
      val up = newState == BluetoothGatt.STATE_CONNECTED
      if (up) connected[device.address] = device else {
        connected.remove(device.address)
        prepared.remove(device.address)
        subscribers.values.forEach { it.remove(device.address) }
      }
      emit("ble:serverConnection", mapOf("deviceId" to device.address, "connected" to up))
    }

    override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, chr: BluetoothGattCharacteristic) {
      val v = values[key(chr)] ?: ByteArray(0)
      if (offset > v.size) {
        respond(device, requestId, BluetoothGatt.GATT_INVALID_OFFSET, offset, null)
        return
      }
      respond(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, v.copyOfRange(offset, v.size))
      if (offset == 0) {
        emit(
          "ble:serverRead",
          mapOf("deviceId" to device.address, "service" to chr.service.uuid.toString(), "characteristic" to chr.uuid.toString())
        )
      }
    }

    override fun onCharacteristicWriteRequest(
      device: BluetoothDevice, requestId: Int, chr: BluetoothGattCharacteristic,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?
    ) {
      val bytes = value ?: ByteArray(0)
      if (preparedWrite) {
        val (_, buf) = prepared.getOrPut(device.address) { key(chr) to ByteArrayOutputStream() }
        buf.write(bytes)
        if (responseNeeded) respond(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, bytes)
        return
      }
      commitWrite(device, chr.service.uuid.toString(), chr.uuid.toString(), bytes)
      if (responseNeeded) respond(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, null)
    }

    override fun onExecuteWrite(device: BluetoothDevice, requestId: Int, execute: Boolean) {
      val p = prepared.remove(device.address)
      if (execute && p != null) {
        val (k, buf) = p
        val (svc, chr) = k.split('/')
        commitWrite(device, svc, chr, buf.toByteArray())
      }
      respond(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null)
    }

    override fun onDescriptorReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, descriptor: BluetoothGattDescriptor) {
      val value = if (descriptor.uuid == CCCD) {
        when (subscribers[key(descriptor.characteristic)]?.get(device.address)) {
          true -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
          false -> BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
          null -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
        }
      } else ByteArray(0)
      respond(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value)
    }

    override fun onDescriptorWriteRequest(
      device: BluetoothDevice, requestId: Int, descriptor: BluetoothGattDescriptor,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?
    ) {
      if (descriptor.uuid == CCCD) {
        val chr = descriptor.characteristic
        val k = key(chr)
        val subs = subscribers.getOrPut(k) { ConcurrentHashMap() }
        val on = value != null && value.isNotEmpty() && value[0].toInt() != 0
        val indicate = value != null && value.isNotEmpty() && (value[0].toInt() and 0x02) != 0
        if (on) subs[device.address] = indicate else subs.remove(device.address)
        emit(
          "ble:serverSubscribe",
          mapOf(
            "deviceId" to device.address,
            "service" to chr.service.uuid.toString(),
            "characteristic" to chr.uuid.toString(),
            "subscribed" to on,
          )
        )
      }
      if (responseNeeded) respond(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, null)
    }

    override fun onNotificationSent(device: BluetoothDevice, status: Int) {
      notifyLatch?.countDown()
    }
  }

  private fun commitWrite(device: BluetoothDevice, service: String, characteristic: String, bytes: ByteArray) {
    values[key(service, characteristic)] = bytes
    emit(
      "ble:serverWrite",
      mapOf(
        "deviceId" to device.address,
        "service" to service,
        "characteristic" to characteristic,
        "value" to Base64.encodeToString(bytes, Base64.NO_WRAP),
      )
    )
  }

  private fun advertiseError(code: Int) = when (code) {
    AdvertiseCallback.ADVERTISE_FAILED_DATA_TOO_LARGE -> "Advertising data is too large (31 bytes at most)"
    AdvertiseCallback.ADVERTISE_FAILED_TOO_MANY_ADVERTISERS -> "Too many apps are advertising"
    AdvertiseCallback.ADVERTISE_FAILED_ALREADY_STARTED -> "Already advertising"
    AdvertiseCallback.ADVERTISE_FAILED_FEATURE_UNSUPPORTED -> "This phone cannot advertise over Bluetooth LE"
    else -> "Advertising failed (code $code)"
  }

  private companion object {
    val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    /** Upper bound on waiting for one Android GATT callback, so a lost callback cannot hang a call. */
    const val WAIT_S = 5L
  }
}
