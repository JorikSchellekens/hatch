package dev.hatch.runtime

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import expo.modules.adapters.react.ModuleRegistryAdapter
import expo.modules.adapters.react.ReactModuleRegistryProvider
import expo.modules.core.interfaces.Package
import expo.modules.kotlin.ExpoModulesHelper
import expo.modules.kotlin.ModulesProvider
import expo.modules.kotlin.modules.Module

/**
 * Libraries that reach what an app from someone else must be allowed first (SPEC 13). Its
 * React instance (Instances.kt) is built without the ones it was not allowed, so no
 * JavaScript in it can reach them, whatever it calls. Allowing one starts that instance
 * again with it. app/src/runtime/gates.ts asks by library name; gates.test.ts keeps the two
 * lists the same.
 */
object GatedModules {
  /** Expo module class -> the capability it needs. */
  val EXPO = mapOf(
    "expo.modules.location.LocationModule" to Grants.LOCATION,
    "expo.modules.location.next.LocationModuleNext" to Grants.LOCATION,
    "expo.modules.camera.CameraViewModule" to Grants.CAMERA,
    "expo.modules.audio.AudioModule" to Grants.MIC,
    "expo.modules.contacts.ContactsModule" to Grants.CONTACTS,
    "expo.modules.contacts.next.ContactsNextModule" to Grants.CONTACTS,
    "expo.modules.calendar.CalendarModule" to Grants.CALENDAR,
    "expo.modules.calendar.next.CalendarNextModule" to Grants.CALENDAR,
    "expo.modules.filesystem.FileSystemModule" to Grants.FILES,
    "expo.modules.filesystem.legacy.FileSystemLegacyModule" to Grants.FILES,
    "expo.modules.medialibrary.MediaLibraryModule" to Grants.FILES,
    "expo.modules.medialibrary.next.MediaLibraryNextModule" to Grants.FILES,
    "expo.modules.intentlauncher.IntentLauncherModule" to Grants.START_INTENT,
  )
  /** React Native package class -> the capability it needs. */
  val PACKAGES = mapOf("com.bleplx.BlePlxPackage" to Grants.BLE)

  val CAPABILITIES: Set<String> = EXPO.values.toSet() + PACKAGES.values

  /** [packages] without what needs a capability that is not in [allowed]. */
  fun filter(packages: List<ReactPackage>, expoPackages: List<Package>, allowed: Set<String>): List<ReactPackage> =
    packages.filter { p -> PACKAGES[p.javaClass.name].let { it == null || it in allowed } }
      .map { if (it.javaClass.name == "expo.modules.ExpoModulesPackage") ExpoPackage(expoPackages, allowed) else it }

  /** Expo's own ExpoModulesPackage, with a shorter module list. */
  private class ExpoPackage(expoPackages: List<Package>, allowed: Set<String>) : ReactPackage {
    private val adapter = ModuleRegistryAdapter(ReactModuleRegistryProvider(expoPackages, null), Only(allowed))

    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = adapter.createNativeModules(reactContext)

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = adapter.createViewManagers(reactContext)
  }

  private class Only(private val allowed: Set<String>) : ModulesProvider {
    private val all = checkNotNull(ExpoModulesHelper.modulesProvider) { "no Expo module list" }

    override fun getModulesMap(): Map<Class<out Module>, String?> {
      val map = all.getModulesMap()
      // A library update that renames a module would leave it open without a word: stop instead.
      val missing = EXPO.keys - map.keys.map { it.name }.toSet()
      check(missing.isEmpty()) { "gated modules not found: $missing" }
      return map.filterKeys { m -> EXPO[m.name].let { it == null || it in allowed } }
    }

    override fun getServices() = all.getServices()
  }
}
