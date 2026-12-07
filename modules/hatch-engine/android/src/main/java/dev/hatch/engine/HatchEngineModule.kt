package dev.hatch.engine

import android.content.Context
import dev.hatch.runtime.Instances
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS face of the v2 engine (app/src/engine/hatchEngine.ts, types in types.ts).
 * Host only: received apps get ERR_HATCH_NOT_ALLOWED, like the other engine calls.
 * EngineV2 itself runs in the ":engine" process; this module reaches it through EngineClient.
 */
class HatchEngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private val listener: (Map<String, Any?>) -> Unit = { s -> sendEvent("onStatus", s) }

  /** The engine runs in its own process (EngineService, ":engine"); errors become ERR_ENGINE_UNREACHABLE. */
  private fun <T> engine(block: () -> T): T = try {
    block()
  } catch (e: IllegalStateException) {
    throw CodedException("ERR_ENGINE_UNREACHABLE", e.message ?: "The engine is not reachable", e)
  }

  private fun hatchOnly() {
    if (Instances.isLocked(Instances.idOf(appContext.reactContext))) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot do that", null)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HatchEngine")
    Events("onStatus", "onMorning")

    // Overnight improvements (SPEC 4.4): the hourly job checks the window itself.
    OnCreate { appContext.reactContext?.applicationContext?.let { Nightly.schedule(it) } }
    // The morning notification opens Hatch with the app whose history to show.
    OnNewIntent { intent -> intent.getStringExtra(Nightly.EXTRA_MORNING)?.let { intent.removeExtra(Nightly.EXTRA_MORNING); sendEvent("onMorning", mapOf("json" to it)) } }
    Function("takeMorning") {
      val intent = appContext.currentActivity?.intent
      val json = intent?.getStringExtra(Nightly.EXTRA_MORNING)
      if (json != null) intent.removeExtra(Nightly.EXTRA_MORNING)
      json
    }

    OnStartObserving { EngineClient.addListener(listener); EngineClient.bind(context) }
    OnStopObserving { EngineClient.removeListener(listener) }

    Function("status") { hatchOnly(); engine { EngineClient.status(context) } }
    Function("start") { hatchOnly(); engine { EngineClient.call(context, "start") }; Unit }
    Function("restart") { hatchOnly(); engine { EngineClient.call(context, "restart") }; Unit }
    Function("mode") { hatchOnly(); engine { EngineClient.call(context, "mode") } }
    Function("setMode") { mode: String -> hatchOnly(); engine { EngineClient.call(context, "setMode", mode) }; Unit }
    Function("claudeVersion") { EngineV2.CLAUDE_VERSION }
    /** The headless task "HatchAutomation" ran an action for a rule (Rules.runAction). Kept for older JS; HatchRules.result is the same. */
    Function("automationResult") { callId: String, json: String -> hatchOnly(); Rules.result(callId, json) }
  }
}
