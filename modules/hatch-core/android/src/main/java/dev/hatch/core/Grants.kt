package dev.hatch.core

import android.os.Looper
import dev.hatch.runtime.Instances
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.runBlocking
import dev.hatch.runtime.Grants as RuntimeGrants

/**
 * The grants check (SPEC 7, 13). Every hatch-core call goes through [require].
 *
 * The instance id is derived natively from the React instance the module
 * belongs to (dev.hatch.runtime.Instances), so JS cannot fake it: "local" for
 * Hatch's own instances (everything passes), "received:<appId>" for an app
 * from someone else (locked until the owner allows it).
 *
 * Capabilities used here: "net.socket", "net.mdns" (both the "net" grant,
 * raw sockets), "net.http" and "net.info" (open: SPEC 13 locks raw sockets
 * only), "ble".
 */
object Grants {
  fun instanceId(appContext: AppContext): String = Instances.idOf(appContext.reactContext)

  /** hatch-core capability -> the grant it needs, or null when it needs none. */
  private fun grantFor(capability: String): String? = when (capability) {
    "net.http", "net.info" -> null
    "net.socket", "net.mdns" -> RuntimeGrants.NET
    else -> capability.substringBefore('.')
  }

  /**
   * True if allowed. For a received app this may show the first-use prompt
   * and wait for the answer, so it blocks: call it off the main thread (Expo
   * AsyncFunction bodies are). On the main thread it never waits: it answers
   * from what was already allowed and asks in the background.
   */
  @JvmStatic
  fun checkGrant(instanceId: String, capability: String): Boolean {
    val grant = grantFor(capability) ?: return true
    if (!Instances.isLocked(instanceId)) return true
    if (Looper.myLooper() == Looper.getMainLooper()) {
      if (RuntimeGrants.isGranted(instanceId, grant)) return true
      RuntimeGrants.checkGrantAsync(instanceId, grant) {}
      return false
    }
    return runBlocking { RuntimeGrants.checkGrant(instanceId, grant) }
  }

  fun require(appContext: AppContext, capability: String) {
    if (!checkGrant(instanceId(appContext), capability)) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "This app is not allowed to use $capability", null)
    }
  }
}
