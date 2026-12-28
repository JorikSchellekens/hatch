package dev.hatch.core

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * hatch.net (SPEC 7): TCP, UDP (with multicast), HTTP without CORS, mDNS and
 * local addresses. Bytes cross the bridge as base64; the JS facade turns them
 * into Uint8Array. Every handle belongs to this module instance, which is one
 * per React instance, so OnDestroy closes everything the instance opened.
 */
class HatchNetModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val pool: ExecutorService = Executors.newCachedThreadPool()
  private val resolver: ExecutorService = Executors.newSingleThreadExecutor()
  private val nextId = AtomicInteger(1)
  private val handles = ConcurrentHashMap<Int, Res>()
  private val http by lazy { OkHttpClient.Builder().build() }

  private var multicastLock: WifiManager.MulticastLock? = null
  private var multicastSockets = 0

  private abstract inner class Res(val id: Int) {
    private val closed = AtomicBoolean(false)
    val isClosed get() = closed.get()
    private val resumed = AtomicBoolean(false)
    /** Starts reading or accepting. The facade calls it once it owns the handle, so no event is lost. */
    fun resume() {
      if (resumed.compareAndSet(false, true) && !isClosed) start()
    }
    protected open fun start() {}
    /** Closes once; emits net:close unless [quiet]. */
    fun close(error: String? = null, quiet: Boolean = false) {
      if (!closed.compareAndSet(false, true)) return
      handles.remove(id)
      try { release() } catch (_: Throwable) {}
      if (!quiet) emit("net:close", mapOf("handle" to id, "error" to error))
    }
    protected abstract fun release()
  }

  private inner class TcpConn(id: Int, val socket: Socket) : Res(id) {
    private val out: OutputStream = socket.getOutputStream()
    override fun start() = pool.execute {
      val buf = ByteArray(64 * 1024)
      var error: String? = null
      try {
        val input = socket.getInputStream()
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          if (n > 0) emit("net:data", mapOf("handle" to id, "data" to b64(buf, n)))
        }
      } catch (e: Throwable) {
        if (!isClosed) error = e.message ?: e.toString()
      }
      close(error)
    }
    fun write(bytes: ByteArray) = synchronized(out) { out.write(bytes); out.flush() }
    override fun release() = socket.close()
  }

  private inner class TcpServer(id: Int, val server: ServerSocket) : Res(id) {
    override fun start() = pool.execute {
      var error: String? = null
      try {
        while (true) {
          val s = server.accept()
          s.tcpNoDelay = true
          val conn = TcpConn(nextId.getAndIncrement(), s)
          handles[conn.id] = conn
          emit(
            "net:accept",
            mapOf(
              "handle" to id,
              "connection" to conn.id,
              "remoteHost" to s.inetAddress?.hostAddress?.substringBefore('%'),
              "remotePort" to s.port,
            )
          )
        }
      } catch (e: Throwable) {
        if (!isClosed) error = e.message ?: e.toString()
      }
      close(error)
    }
    override fun release() = server.close()
  }

  private inner class Udp(id: Int, val socket: DatagramSocket, val group: InetAddress?, val iface: NetworkInterface?) : Res(id) {
    override fun start() = pool.execute {
      val buf = ByteArray(65535)
      val packet = DatagramPacket(buf, buf.size)
      var error: String? = null
      try {
        while (true) {
          packet.setLength(buf.size)
          socket.receive(packet)
          emit(
            "net:data",
            mapOf(
              "handle" to id,
              "data" to b64(packet.data, packet.length),
              "host" to packet.address?.hostAddress?.substringBefore('%'),
              "port" to packet.port,
            )
          )
        }
      } catch (e: Throwable) {
        if (!isClosed) error = e.message ?: e.toString()
      }
      close(error)
    }
    override fun release() {
      try {
        if (group != null && socket is MulticastSocket) socket.leaveGroup(InetSocketAddress(group, 0), iface)
      } catch (_: Throwable) {}
      socket.close()
      if (group != null) multicastRelease()
    }
  }

  private inner class MdnsReg(id: Int, val listener: NsdManager.RegistrationListener) : Res(id) {
    override fun release() = nsd().unregisterService(listener)
  }

  private inner class MdnsDisc(id: Int, val listener: NsdManager.DiscoveryListener) : Res(id) {
    private val pending = ArrayList<NsdServiceInfo>()
    private var live = false
    fun found(info: NsdServiceInfo) = synchronized(this) { if (live) resolveLater(id, info) else pending.add(info) }
    fun lost(info: NsdServiceInfo) = synchronized(this) {
      if (live) emit("net:mdnsLost", mapOf("handle" to id, "name" to info.serviceName, "type" to info.serviceType))
      else pending.removeAll { it.serviceName == info.serviceName }
    }
    override fun start() = synchronized(this) {
      live = true
      pending.forEach { resolveLater(id, it) }
      pending.clear()
    }
    override fun release() = nsd().stopServiceDiscovery(listener)
  }

  override fun definition() = ModuleDefinition {
    Name("HatchNet")

    Events("net:accept", "net:data", "net:close", "net:mdnsFound", "net:mdnsLost")

    AsyncFunction("tcpConnect") { host: String, port: Int, timeoutMs: Int?, promise: Promise ->
      Grants.require(appContext, "net.socket")
      background(promise) {
        val s = Socket()
        try {
          s.connect(InetSocketAddress(host, port), timeoutMs ?: 0)
          s.tcpNoDelay = true
        } catch (e: Throwable) {
          s.close()
          throw e
        }
        val conn = TcpConn(nextId.getAndIncrement(), s)
        handles[conn.id] = conn
        conn.id
      }
    }

    AsyncFunction("tcpListen") { port: Int, promise: Promise ->
      Grants.require(appContext, "net.socket")
      background(promise) {
        val server = ServerSocket()
        server.reuseAddress = true
        server.bind(InetSocketAddress(port))
        val res = TcpServer(nextId.getAndIncrement(), server)
        handles[res.id] = res
        mapOf("handle" to res.id, "port" to server.localPort)
      }
    }

    AsyncFunction("udpBind") { port: Int, multicastGroup: String?, promise: Promise ->
      Grants.require(appContext, "net.socket")
      background(promise) {
        val res = if (multicastGroup == null) {
          val s = DatagramSocket(null as java.net.SocketAddress?)
          s.reuseAddress = true
          s.broadcast = true
          s.bind(InetSocketAddress(port))
          Udp(nextId.getAndIncrement(), s, null, null)
        } else {
          val group = InetAddress.getByName(multicastGroup)
          if (!group.isMulticastAddress) throw CodedException("ERR_NET_ARGS", "$multicastGroup is not a multicast address", null)
          val iface = lanInterface()
          multicastAcquire()
          try {
            val s = MulticastSocket(null as java.net.SocketAddress?)
            s.reuseAddress = true
            s.broadcast = true
            s.bind(InetSocketAddress(port))
            if (iface != null) s.networkInterface = iface
            s.joinGroup(InetSocketAddress(group, 0), iface)
            Udp(nextId.getAndIncrement(), s, group, iface)
          } catch (e: Throwable) {
            multicastRelease()
            throw e
          }
        }
        handles[res.id] = res
        mapOf("handle" to res.id, "port" to res.socket.localPort)
      }
    }

    AsyncFunction("send") { h: Int, data: String, host: String?, port: Int?, promise: Promise ->
      Grants.require(appContext, "net.socket")
      background(promise) {
        val bytes = Base64.decode(data, Base64.NO_WRAP)
        when (val r = handles[h]) {
          is TcpConn -> r.write(bytes)
          is Udp -> {
            if (host == null || port == null) throw CodedException("ERR_NET_ARGS", "UDP send needs {host, port}", null)
            r.socket.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(host), port))
          }
          null -> throw CodedException("ERR_NET_CLOSED", "Handle $h is closed", null)
          else -> throw CodedException("ERR_NET_ARGS", "Handle $h cannot send", null)
        }
        null
      }
    }

    AsyncFunction("resume") { h: Int ->
      handles[h]?.resume()
      Unit
    }

    AsyncFunction("close") { h: Int ->
      handles[h]?.close()
      Unit
    }

    AsyncFunction("http") { req: Map<String, Any?>, promise: Promise ->
      Grants.require(appContext, "net.http")
      background(promise) { doHttp(req) }
    }

    AsyncFunction("mdnsRegister") { name: String, type: String, port: Int, promise: Promise ->
      Grants.require(appContext, "net.mdns")
      val id = nextId.getAndIncrement()
      val listener = object : NsdManager.RegistrationListener {
        override fun onServiceRegistered(info: NsdServiceInfo) {
          promise.resolve(mapOf("handle" to id, "name" to info.serviceName))
        }
        override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {
          handles.remove(id)
          promise.reject(CodedException("ERR_MDNS", "mDNS register failed (code $code)", null))
        }
        override fun onServiceUnregistered(info: NsdServiceInfo) {}
        override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
      }
      handles[id] = MdnsReg(id, listener)
      val info = NsdServiceInfo().apply {
        serviceName = name
        serviceType = type
        setPort(port)
      }
      nsd().registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
    }

    AsyncFunction("mdnsDiscover") { type: String, promise: Promise ->
      Grants.require(appContext, "net.mdns")
      val id = nextId.getAndIncrement()
      val started = AtomicBoolean(false)
      val listener = object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(t: String) {
          if (started.compareAndSet(false, true)) promise.resolve(id)
        }
        override fun onStartDiscoveryFailed(t: String, code: Int) {
          handles.remove(id)
          if (started.compareAndSet(false, true)) {
            promise.reject(CodedException("ERR_MDNS", "mDNS discovery failed (code $code)", null))
          }
        }
        override fun onDiscoveryStopped(t: String) {}
        override fun onStopDiscoveryFailed(t: String, code: Int) {}
        override fun onServiceFound(info: NsdServiceInfo) {
          (handles[id] as? MdnsDisc)?.found(info)
        }
        override fun onServiceLost(info: NsdServiceInfo) {
          (handles[id] as? MdnsDisc)?.lost(info)
        }
      }
      handles[id] = MdnsDisc(id, listener)
      nsd().discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
    }

    AsyncFunction("localAddresses") {
      Grants.require(appContext, "net.info")
      val list = ArrayList<Map<String, Any?>>()
      for (iface in NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList()) {
        if (!iface.isUp) continue
        for (addr in iface.inetAddresses.toList()) {
          list.add(
            mapOf(
              "interface" to iface.name,
              "address" to addr.hostAddress?.substringBefore('%'),
              "family" to if (addr is Inet4Address) "ipv4" else "ipv6",
              "internal" to addr.isLoopbackAddress,
            )
          )
        }
      }
      list
    }

    OnDestroy {
      for (r in handles.values.toList()) r.close(quiet = true)
      synchronized(this@HatchNetModule) {
        multicastLock?.let { if (it.isHeld) it.release() }
        multicastSockets = 0
      }
      pool.shutdownNow()
      resolver.shutdownNow()
    }
  }

  // ---- helpers ----

  private fun emit(name: String, body: Map<String, Any?>) {
    try { sendEvent(name, body) } catch (_: Throwable) {}
  }

  private fun b64(buf: ByteArray, n: Int): String = Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)

  private fun background(promise: Promise, work: () -> Any?) {
    pool.execute {
      try {
        promise.resolve(work())
      } catch (e: CodedException) {
        promise.reject(e)
      } catch (e: Throwable) {
        promise.reject(CodedException("ERR_NET", e.message ?: e.toString(), e))
      }
    }
  }

  private fun nsd() = context.getSystemService(Context.NSD_SERVICE) as NsdManager

  /** The Wi-Fi (or other LAN) interface for multicast, so it does not go out over mobile data. */
  private fun lanInterface(): NetworkInterface? {
    val all = NetworkInterface.getNetworkInterfaces()?.toList() ?: return null
    val candidates = all.filter { i ->
      i.isUp && !i.isLoopback && i.supportsMulticast() && i.inetAddresses.toList().any { it is Inet4Address }
    }
    return candidates.firstOrNull { it.name.startsWith("wlan") } ?: candidates.firstOrNull()
  }

  @Synchronized
  private fun multicastAcquire() {
    if (multicastLock == null) {
      val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      multicastLock = wifi.createMulticastLock("hatch.net").apply { setReferenceCounted(false) }
    }
    multicastSockets += 1
    if (multicastLock?.isHeld == false) multicastLock?.acquire()
  }

  @Synchronized
  private fun multicastRelease() {
    multicastSockets = (multicastSockets - 1).coerceAtLeast(0)
    if (multicastSockets == 0) multicastLock?.let { if (it.isHeld) it.release() }
  }

  /** NsdManager.resolveService allows one resolve at a time on older Android, so resolves are queued. */
  @Suppress("DEPRECATION")
  private fun resolveLater(id: Int, found: NsdServiceInfo) {
    resolver.execute {
      if (handles[id] == null) return@execute
      val done = CountDownLatch(1)
      nsd().resolveService(found, object : NsdManager.ResolveListener {
        override fun onServiceResolved(info: NsdServiceInfo) {
          val txt = HashMap<String, String>()
          for ((k, v) in info.attributes) txt[k] = v?.let { String(it, Charsets.UTF_8) } ?: ""
          emit(
            "net:mdnsFound",
            mapOf(
              "handle" to id,
              "name" to info.serviceName,
              "type" to found.serviceType,
              "host" to info.host?.hostAddress?.substringBefore('%'),
              "port" to info.port,
              "txt" to txt,
            )
          )
          done.countDown()
        }
        override fun onResolveFailed(info: NsdServiceInfo, code: Int) {
          done.countDown()
        }
      })
      // Bounded so one stuck resolve cannot block the queue for ever.
      done.await(RESOLVE_WAIT_S, TimeUnit.SECONDS)
    }
  }

  private fun doHttp(req: Map<String, Any?>): Map<String, Any?> {
    val url = req["url"] as? String ?: throw CodedException("ERR_NET_ARGS", "http needs a url", null)
    val method = (req["method"] as? String ?: "GET").uppercase()
    @Suppress("UNCHECKED_CAST")
    val headers = req["headers"] as? Map<String, Any?> ?: emptyMap()
    val body = (req["body"] as? String)?.let { Base64.decode(it, Base64.NO_WRAP) }
    val timeoutMs = (req["timeoutMs"] as? Number)?.toLong()

    val b = Request.Builder().url(url)
    for ((k, v) in headers) if (v != null) b.header(k, v.toString())
    val contentType = headers.entries.firstOrNull { it.key.equals("content-type", true) }?.value?.toString()
    val reqBody = when {
      body != null -> body.toRequestBody(contentType?.toMediaTypeOrNull())
      method == "POST" || method == "PUT" || method == "PATCH" -> ByteArray(0).toRequestBody(null)
      else -> null
    }
    b.method(method, reqBody)
    val client = if (timeoutMs != null) http.newBuilder().callTimeout(timeoutMs, TimeUnit.MILLISECONDS).build() else http
    client.newCall(b.build()).execute().use { res ->
      val outHeaders = HashMap<String, String>()
      for (name in res.headers.names()) outHeaders[name.lowercase()] = res.headers(name).joinToString(", ")
      val bytes = res.body?.bytes() ?: ByteArray(0)
      return mapOf(
        "status" to res.code,
        "headers" to outHeaders,
        "body" to Base64.encodeToString(bytes, Base64.NO_WRAP),
        "url" to res.request.url.toString(),
      )
    }
  }

  private companion object {
    const val RESOLVE_WAIT_S = 30L
  }
}
