package dev.hatch.runtime

import android.app.Application
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.ReactPackage
import com.facebook.react.ReactPackageTurboModuleManagerDelegate
import com.facebook.react.bridge.JSBundleLoader
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.defaults.DefaultComponentsRegistry
import com.facebook.react.defaults.DefaultTurboModuleManagerDelegate
import com.facebook.react.fabric.ComponentFactory
import com.facebook.react.runtime.BindingsInstaller
import com.facebook.react.runtime.JSRuntimeFactory
import com.facebook.react.runtime.ReactHostDelegate
import com.facebook.react.runtime.ReactHostImpl
import com.facebook.react.runtime.hermes.HermesInstance
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactNativeHostHandler

/**
 * React instances for apps from other people (SPEC 6.4, 13).
 *
 * Each received app runs in its own ReactHost, loading the same host bundle as
 * the shared instance. The native grants check identifies the caller by the
 * ReactContext its module belongs to, so a received app cannot pass itself off
 * as a local app: its JS never runs in the shared instance.
 *
 * While Hatch is visible, one spare instance is kept warm once there is a received app, so
 * opening a received app does not pay for a cold Hermes start. A spare is
 * already "received" (locked for everything) before it is assigned to an app.
 *
 * Libraries behind a permission are left out of an instance until its app is
 * allowed them (GatedModules). A spare has none, so an app that was allowed
 * one starts cold, and a new Allow starts the app's instance again.
 *
 * Built like expo's ExpoReactHostFactory, minus its process-wide singleton
 * (the same approach as hatch-launcher's HomeHost).
 */
@OptIn(UnstableReactNativeAPI::class)
object Instances {
  private const val TAG = "HatchInstances"
  private const val SPARE_WARM_DELAY_MS = 5_000L
  private val main = Handler(Looper.getMainLooper())
  private val warmSpareTask = Runnable { Foreground.application?.let(::warmSpare) }

  /** appId -> its own host. */
  private val byApp = HashMap<String, ReactHost>()
  private var spare: ReactHost? = null
  private var spareSeq = 0
  /** Every host this object made, with its instance id ("received:<appId>" or "spare:<n>"). */
  private val ids = HashMap<ReactHost, String>()
  /** host -> what its libraries take for the application: the app's own folders (AppStores.Box). */
  private val boxes = HashMap<ReactHost, AppStores.Box>()
  /** host -> the capabilities whose libraries it was built with. */
  private val built = HashMap<ReactHost, Set<String>>()
  /** Every ReactContext one of those hosts ever made. Weak, so dead contexts go away. */
  private val contexts = java.util.WeakHashMap<ReactContext, ReactHost>()

  const val LOCAL = "local"
  const val RECEIVED_PREFIX = "received:"

  /**
   * Instance id of the React instance a module belongs to.
   * "received:<appId>" for a received app, "spare:<n>" for a warm spare not yet
   * given to an app, and "local" for every instance Hatch itself trusts (the
   * shared instance and home).
   */
  @Synchronized
  fun idOf(reactContext: Context?): String {
    if (reactContext != null) {
      for ((host, id) in ids) {
        if (host.currentReactContext === reactContext) return id
      }
      // A context from a received host that is being torn down stays locked.
      if (reactContext is ReactContext && contexts.containsKey(reactContext)) {
        return ids[contexts[reactContext]] ?: "${RECEIVED_PREFIX}"
      }
    }
    return LOCAL
  }

  fun appIdOf(instanceId: String): String? =
    if (instanceId.startsWith(RECEIVED_PREFIX)) instanceId.removePrefix(RECEIVED_PREFIX).ifEmpty { null } else null

  fun isLocked(instanceId: String) = instanceId != LOCAL

  /** The host for a received app, taking the warm spare if there is one. Main thread. */
  @Synchronized
  fun hostFor(app: Application, appId: String): ReactHost {
    byApp[appId]?.let { return it }
    val allowed = GatedModules.CAPABILITIES.filterTo(HashSet()) { Grants.isGranted(RECEIVED_PREFIX + appId, it) }
    val host = (if (allowed.isEmpty()) spare?.also { spare = null } else null) ?: create(app, allowed)
    ids[host] = RECEIVED_PREFIX + appId
    boxes[host]?.id = appId
    byApp[appId] = host
    Log.i(TAG, "received app $appId runs in its own instance")
    // Let the arriving app paint before preparing the next spare.
    scheduleSpare()
    return host
  }

  /** Destroys a received app's instance (its activity finished). Its handles close with it. */
  @Synchronized
  fun release(appId: String) {
    val host = byApp.remove(appId) ?: return
    retire(host, "received app closed")
  }

  /**
   * The app's answer for [capability] changed. If its running instance has the library and may
   * not any more, or may have it and was built without, the app starts again in a new one:
   * true then. Its "Allow once" answers stay, because the new instance has the same id.
   */
  fun allowChanged(appId: String, capability: String, allowed: Boolean): Boolean {
    if (capability !in GatedModules.CAPABILITIES) return false
    val old = synchronized(this) {
      val host = byApp[appId] ?: return false
      if ((capability in built[host].orEmpty()) == allowed) return false
      byApp.remove(appId)
      // Locked with no app behind it from here on, so its teardown ends nobody's answers.
      ids[host] = RECEIVED_PREFIX
      host
    }
    main.post {
      val screen = MiniAppActivity.running[appId]?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
      if (screen == null) retire(old, "permission changed") else screen.restart { retire(old, "permission changed") }
    }
    Log.i(TAG, "received app $appId starts again: $capability ${if (allowed) "allowed" else "taken back"}")
    return true
  }

  /** Prepare a spare after returning to Hatch and release it when Android asks for UI memory back. */
  fun watchSpare(application: Application) {
    Foreground.onChange { visible ->
      if (visible) scheduleSpare()
      else main.removeCallbacks(warmSpareTask)
    }
    application.registerComponentCallbacks(object : ComponentCallbacks2 {
      override fun onTrimMemory(level: Int) {
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN && !Foreground.inForeground) releaseSpare()
      }

      override fun onConfigurationChanged(newConfig: Configuration) {}
      override fun onLowMemory() {}
    })
  }

  fun scheduleSpare() {
    main.post {
      main.removeCallbacks(warmSpareTask)
      if (Foreground.inForeground) main.postDelayed(warmSpareTask, SPARE_WARM_DELAY_MS)
    }
  }

  @Synchronized
  private fun releaseSpare() {
    val host = spare ?: return
    spare = null
    retire(host, "unused spare trimmed while Hatch is hidden")
    Log.i(TAG, "spare instance trimmed")
  }

  private fun retire(host: ReactHost, reason: String) {
    main.post {
      try {
        host.destroy(reason, null) { destroyed ->
          // Keep it locked through native teardown, including a host still starting.
          if (destroyed) {
            synchronized(this) {
              ids.remove(host)
              built.remove(host)
              boxes.remove(host)
            }
            host.invalidate()
          } else Log.w(TAG, "destroy did not finish: $reason")
        }
      } catch (e: Throwable) {
        Log.w(TAG, "destroy failed", e)
      }
    }
  }

  /** Starts a spare instance if received apps exist and none is warm. */
  @Synchronized
  private fun warmSpare(app: Application) {
    if (!Foreground.inForeground || spare != null || !ReceivedApps.any(app)) return
    try {
      val host = create(app, emptySet())
      spareSeq += 1
      ids[host] = "spare:$spareSeq"
      spare = host
      host.start()
      Log.i(TAG, "spare instance warming")
    } catch (e: Throwable) {
      Log.e(TAG, "could not warm a spare instance", e)
    }
  }

  @Suppress("UNCHECKED_CAST")
  private fun packages(app: Application): List<ReactPackage> {
    val cls = Class.forName("com.facebook.react.PackageList")
    val list = cls.getConstructor(Application::class.java).newInstance(app)
    return cls.getMethod("getPackages").invoke(list) as List<ReactPackage>
  }

  @Suppress("UNCHECKED_CAST")
  private fun expoPackages(): List<Package> =
    Class.forName("expo.modules.ExpoModulesPackageList").getMethod("getPackageList").invoke(null) as List<Package>

  private fun expoHostHandlers(context: Context): List<ReactNativeHostHandler> = try {
    expoPackages().flatMap { it.createReactNativeHostHandlers(context) }
  } catch (e: Throwable) {
    Log.w(TAG, "no expo host handlers", e)
    emptyList()
  }

  private fun create(app: Application, allowed: Set<String>): ReactHost {
    val context: Context = app.applicationContext
    val hostHandlers = expoHostHandlers(context)
    val componentFactory = ComponentFactory()
    DefaultComponentsRegistry.register(componentFactory)
    hostHandlers.forEach { it.onWillCreateReactInstance(false) }
    val box = AppStores.Box(app)
    val impl = ReactHostImpl(box.shell, Delegate(context, GatedModules.filter(ReactDoors.on(packages(app)), expoPackages(), allowed)), componentFactory, false, false)
    built[impl] = allowed
    boxes[impl] = box
    hostHandlers.forEach { it.onDidCreateReactHost(context, impl) }
    impl.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        synchronized(this@Instances) { contexts[context] = impl }
        hostHandlers.forEach { it.onDidCreateReactInstance(false, context) }
      }
    })
    return impl
  }

  private class Delegate(
    private val context: Context,
    private val packageList: List<ReactPackage>,
  ) : ReactHostDelegate {
    override val jsMainModulePath: String = ".expo/.virtual-metro-entry"
    override val bindingsInstaller: BindingsInstaller? = null
    override val reactPackages: List<ReactPackage> get() = packageList
    override val jsRuntimeFactory: JSRuntimeFactory = HermesInstance()
    override val jsBundleLoader: JSBundleLoader
      get() = JSBundleLoader.createAssetLoader(context, "assets://index.android.bundle", true)
    override val turboModuleManagerDelegateBuilder: ReactPackageTurboModuleManagerDelegate.Builder =
      DefaultTurboModuleManagerDelegate.Builder()

    // A received app must never take Hatch down: log and let its screen show the error.
    override fun handleInstanceException(error: Exception) {
      Log.e(TAG, "received instance error", error)
    }
  }
}
