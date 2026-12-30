package dev.hatch.launcher

import android.app.Application
import android.content.Context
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
import dev.hatch.runtime.ReactDoors
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactNativeHostHandler

/**
 * The home screen's own React instance (SPEC 6.4): a second ReactHost that
 * loads the same host bundle as the shared instance, so a misbehaving mini-app
 * cannot take the launcher down with it, and safe mode only has to watch this
 * one. It is created once per process and never destroyed.
 *
 * Built like expo's ExpoReactHostFactory, minus its process-wide singleton.
 * The package list comes from the generated com.facebook.react.PackageList by
 * reflection, because the module cannot see the app's generated sources.
 *
 * Fatal JS errors in this instance do not crash the process: they are counted
 * (SafeState) and the instance reloads; the host JS then sees the crash count
 * and opens safe mode.
 */
@OptIn(UnstableReactNativeAPI::class)
object HomeHost {
  private const val TAG = "HatchHome"
  private var host: ReactHost? = null
  private var failed = false
  private val main = Handler(Looper.getMainLooper())

  /** Null when the separate instance is turned off or could not be built; the caller falls back to the shared host. */
  @Synchronized
  fun get(app: Application): ReactHost? {
    host?.let { return it }
    if (failed || !SafeState.separateInstance(app)) return null
    return try {
      create(app).also { host = it }
    } catch (e: Throwable) {
      Log.e(TAG, "could not build the home instance; using the shared one", e)
      failed = true
      null
    }
  }

  fun current(): ReactHost? = host

  /** Home will be wanted soon (Android asks which home app to use): its instance starts now, behind the question. */
  fun warm(app: Application) {
    main.post {
      try {
        get(app)?.start()
      } catch (e: Throwable) {
        Log.w(TAG, "could not start home early", e)
      }
    }
  }

  /** Reloads the home JS (P1 "restart launcher", and after a crash). */
  fun reload(reason: String) {
    main.post {
      try {
        host?.reload(reason)
      } catch (e: Throwable) {
        Log.e(TAG, "reload failed", e)
      }
    }
  }

  @Suppress("UNCHECKED_CAST")
  private fun packages(app: Application): List<ReactPackage> {
    val cls = Class.forName("com.facebook.react.PackageList")
    val list = cls.getConstructor(Application::class.java).newInstance(app)
    return cls.getMethod("getPackages").invoke(list) as List<ReactPackage>
  }

  /** Same as ExpoModulesPackage.packageList (generated ExpoModulesPackageList), read by reflection. */
  @Suppress("UNCHECKED_CAST")
  private fun expoHostHandlers(context: Context): List<ReactNativeHostHandler> = try {
    val cls = Class.forName("expo.modules.ExpoModulesPackageList")
    val list = cls.getMethod("getPackageList").invoke(null) as List<Package>
    list.flatMap { it.createReactNativeHostHandlers(context) }
  } catch (e: Throwable) {
    Log.w(TAG, "no expo host handlers", e)
    emptyList()
  }

  private fun create(app: Application): ReactHost {
    val context: Context = app.applicationContext
    val hostHandlers = expoHostHandlers(context)
    val delegate = Delegate(context, ReactDoors.on(packages(app)))
    val componentFactory = ComponentFactory()
    DefaultComponentsRegistry.register(componentFactory)
    hostHandlers.forEach { it.onWillCreateReactInstance(false) }
    val impl = ReactHostImpl(context, delegate, componentFactory, false, false)
    hostHandlers.forEach { it.onDidCreateReactHost(context, impl) }
    impl.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(context: ReactContext) {
        hostHandlers.forEach { it.onDidCreateReactInstance(false, context) }
      }
    })
    Log.i(TAG, "home instance created")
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

    override fun handleInstanceException(error: Exception) {
      Log.e(TAG, "home instance error", error)
      val state = SafeState.recordCrash(context, "native: ${error.message ?: error.javaClass.simpleName}")
      // Reload so the host JS can come back in safe mode; stop if it keeps dying at start-up.
      if (state.recentCount <= SafeState.MAX_RELOADS) reload("crash")
    }
  }
}
