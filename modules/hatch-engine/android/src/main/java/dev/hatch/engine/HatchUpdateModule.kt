package dev.hatch.engine

import android.content.Context
import dev.hatch.runtime.Instances
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS face of Hatch's self-update (SelfUpdate.kt, SPEC 10): the rescue screen's
 * version row and the bar's one-time "Hatch updated" note. Host code only
 * (modules/hatch-engine/update.ts). Apps from other people get
 * ERR_HATCH_NOT_ALLOWED; no mini-app API reaches it.
 */
class HatchUpdateModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val listener: (Map<String, Any?>) -> Unit = { s -> sendEvent("onStatus", s) }

  private fun hatchOnly() {
    if (Instances.isLocked(Instances.idOf(appContext.reactContext))) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot do that", null)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HatchUpdate")
    Events("onStatus")

    OnCreate { appContext.reactContext?.applicationContext?.let { SelfUpdate.init(it) } }
    // Hatch in front: check, at most once an hour (UpdatePolicy.foregroundCheckDue).
    OnActivityEntersForeground { appContext.reactContext?.applicationContext?.let { SelfUpdate.onForeground(it) } }
    OnActivityEntersBackground { SelfUpdate.foreground = false }
    OnStartObserving { SelfUpdate.addListener(listener) }
    OnStopObserving { SelfUpdate.removeListener(listener) }

    Function("status") { hatchOnly(); SelfUpdate.status(context) }
    /** Check now; downloads on Wi-Fi; installs only when idle with the screen off. */
    Function("checkNow") { hatchOnly(); SelfUpdate.enqueue(context, "check", false); Unit }
    /** Update now: check, download on any network, install as soon as no change runs. */
    Function("installNow") { hatchOnly(); SelfUpdate.enqueue(context, "check", true); Unit }
    /** Settings > Install unknown apps > Hatch. The owner turns it on; Hatch never does. */
    Function("openAllowSettings") { hatchOnly(); SelfUpdate.openAllowSettings(context); Unit }
    /** The version Hatch was just updated to, once; null otherwise. */
    Function("takeUpdatedNote") { hatchOnly(); SelfUpdate.takeUpdatedNote(context)?.toDouble() }
  }
}
