package dev.hatch.runtime

import com.facebook.fbreact.specs.NativeImageLoaderAndroidSpec
import com.facebook.react.BaseReactPackage
import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.ModuleSpec
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.NetworkingModule
import com.facebook.react.modules.websocket.WebSocketModule
import com.facebook.react.shell.MainReactPackage
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.image.ReactCallerContextFactory
import com.facebook.react.views.image.ReactImageManager
import expo.modules.kotlin.services.AppGuard

/**
 * React Native's own ways to a file: Image, Image.getSize and prefetch, and fetch and uploads
 * (XMLHttpRequest). They follow the same rule as every other library (AppStores.kt), in every
 * React instance. React Native comes compiled, so this wraps its package instead of patching it.
 * gates.test.ts checks the names used here against React Native's source.
 */
class ReactDoors private constructor(private val react: MainReactPackage) : BaseReactPackage(), ViewManagerOnDemandReactPackage {
  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = react.getReactModuleInfoProvider()
  override fun getViewManagers(reactContext: ReactApplicationContext): List<ModuleSpec> =
    getViewManagerNames(reactContext).map { name -> ModuleSpec.viewManagerSpec { createViewManager(reactContext, name)!! } }
  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> = react.getViewManagerNames(reactContext)

  override fun createViewManager(reactContext: ReactApplicationContext, viewManagerName: String): ViewManager<*, *>? =
    if (viewManagerName == ReactImageManager.REACT_CLASS) ReactImageManager(PictureDoor.of(reactContext), null, null as ReactCallerContextFactory?) else react.createViewManager(reactContext, viewManagerName)

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    // Hands out the bytes of any address, and nothing in Hatch uses it.
    if (name == "ImageStoreManager") return null
    val module = react.getModule(name, reactContext)
    when (module) {
      is NetworkingModule -> {
        RequestDoors.on(module, reactContext)
        cookies(module, reactContext)
      }
      is WebSocketModule -> cookies(module, reactContext)
      is NativeImageLoaderAndroidSpec -> return Sizes(reactContext, module)
    }
    return module
  }

  private fun cookies(module: NativeModule, context: ReactApplicationContext) {
    val field = module.javaClass.getDeclaredField("cookieHandler").apply { isAccessible = true }
    AppStores.ownCookies(context, field.get(module) as ForwardingCookieHandler)
  }

  private class Sizes(context: ReactApplicationContext, private val images: NativeImageLoaderAndroidSpec) : NativeImageLoaderAndroidSpec(context) {
    private fun allowed(uri: String?, promise: Promise): Boolean {
      val refused = AppGuard.refuses(reactApplicationContext, uri)
      if (refused) promise.reject("ERR_HATCH_NOT_ALLOWED", REFUSED)
      return !refused
    }

    override fun getSize(uri: String?, promise: Promise) {
      if (allowed(uri, promise)) images.getSize(uri, promise)
    }

    override fun getSizeWithHeaders(uri: String?, headers: ReadableMap?, promise: Promise) {
      if (allowed(uri, promise)) images.getSizeWithHeaders(uri, headers, promise)
    }

    override fun prefetchImage(uri: String?, requestId: Double, promise: Promise) {
      if (allowed(uri, promise)) images.prefetchImage(uri, requestId, promise)
    }

    override fun queryCache(uris: ReadableArray, promise: Promise) {
      if ((0 until uris.size()).all { uris.getType(it) != ReadableType.String || allowed(uris.getString(it), promise) }) images.queryCache(uris, promise)
    }

    override fun abortRequest(requestId: Double) = images.abortRequest(requestId)
    override fun invalidate() = images.invalidate()
  }

  companion object {
    private const val REFUSED = PictureDoor.REFUSED

    /** The app's packages with React Native's own behind the rule. For every ReactHost Hatch makes. */
    @JvmStatic
    fun on(packages: List<ReactPackage>): ArrayList<ReactPackage> {
      check(packages.count { it is MainReactPackage } == 1) { "React Native's own package not found" }
      return packages.mapTo(ArrayList()) { if (it is MainReactPackage) ReactDoors(it) else it }
    }
  }
}
