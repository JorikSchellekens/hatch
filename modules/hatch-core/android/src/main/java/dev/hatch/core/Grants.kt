package dev.hatch.core

import expo.modules.kotlin.AppContext
import expo.modules.kotlin.exception.CodedException

/**
 * The grants check (SPEC 7, 13). Every hatch-core call goes through [require].
 *
 * The instance id is derived natively from the React instance's AppContext, so
 * JS cannot fake it. [checkGrant] is the single hook: it allows everything for
 * now. The grants work (received apps, `.hatch/grants.json`, the Allow prompt)
 * replaces its body; call sites stay as they are.
 *
 * Capabilities used so far: "net.socket" (TCP/UDP), "net.http", "net.mdns",
 * "net.info" (localAddresses), "ble". Closing a handle is never checked.
 */
object Grants {
  fun instanceId(appContext: AppContext): String =
    "rt-" + Integer.toHexString(System.identityHashCode(appContext))

  @JvmStatic
  fun checkGrant(instanceId: String, capability: String): Boolean = true

  fun require(appContext: AppContext, capability: String) {
    if (!checkGrant(instanceId(appContext), capability)) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "This app is not allowed to use $capability", null)
    }
  }
}
