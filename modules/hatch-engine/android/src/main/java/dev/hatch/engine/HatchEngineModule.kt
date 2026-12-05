package dev.hatch.engine

import android.content.Context
import dev.hatch.runtime.Instances
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS face of the v2 engine (app/src/engine/hatchEngine.ts, types in types.ts).
 * Host only: received apps get ERR_HATCH_NOT_ALLOWED, like the other engine calls.
 */
class HatchEngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val listener: (Map<String, Any?>) -> Unit = { s -> sendEvent("onStatus", s) }

  private fun hatchOnly() {
    if (Instances.isLocked(Instances.idOf(appContext.reactContext))) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot do that", null)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HatchEngine")
    Events("onStatus")

    OnStartObserving { EngineV2.addListener(listener) }
    OnStopObserving { EngineV2.removeListener(listener) }

    Function("status") { hatchOnly(); EngineV2.init(context); EngineV2.status }
    Function("start") { hatchOnly(); EngineV2.start(context) }
    Function("restart") { hatchOnly(); EngineV2.restart(context) }
    Function("mode") { hatchOnly(); EngineV2.init(context); EngineV2.mode() }
    Function("setMode") { mode: String -> hatchOnly(); EngineV2.setMode(context, mode) }
    Function("claudeVersion") { EngineV2.CLAUDE_VERSION }
  }
}
