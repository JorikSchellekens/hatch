package dev.hatch.personal

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import dev.hatch.runtime.Foreground
import dev.hatch.runtime.Grants
import dev.hatch.runtime.Instances
import dev.hatch.runtime.MiniAppActivity
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * The gate every personal-data call goes through, in native code (SPEC 13).
 *
 * The React instance is read from the module's own AppContext, never from JS.
 * For a received app the app id is the one its instance belongs to, whatever
 * JS passes; for the owner's own apps (one shared instance) it is the id the
 * app's `hatch` facade passes. See dev.hatch.runtime.Grants.checkFor.
 */
object Access {
  fun instanceId(appContext: AppContext): String = Instances.idOf(appContext.reactContext)

  /**
   * Asks the owner on first use (per app) and throws ERR_HATCH_NOT_ALLOWED on
   * "No". Returns the app id the call is for.
   */
  suspend fun require(appContext: AppContext, claimedAppId: String, capability: String, alsoAsk: Collection<String> = emptyList()): String {
    val inst = instanceId(appContext)
    val appId = Grants.appIdFor(inst, claimedAppId) ?: throw notAllowed(capability)
    if (!Grants.checkFor(inst, claimedAppId, capability, alsoAsk)) throw notAllowed(capability)
    return appId
  }

  /** No prompt: true if already allowed. */
  fun has(appContext: AppContext, claimedAppId: String, capability: String): Boolean =
    Grants.isGrantedFor(instanceId(appContext), claimedAppId, capability)

  fun notAllowed(capability: String) =
    CodedException("ERR_HATCH_NOT_ALLOWED", "The person did not allow this app to use $capability", null)

  fun context(appContext: AppContext): Context =
    appContext.reactContext?.applicationContext ?: Foreground.application
      ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  /** The screen to ask on: the app's own if it is in front, else whatever Hatch screen is. */
  fun activityFor(appContext: AppContext, appId: String): Activity? {
    val own = MiniAppActivity.running[appId]?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
    val cur = Foreground.current()
    return when {
      own != null && cur === own -> own
      cur != null -> cur
      else -> appContext.currentActivity
    }
  }

  fun hasAndroid(ctx: Context, vararg permissions: String) =
    permissions.all { ctx.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

  /**
   * Hatch's own Android runtime permission (contacts, calendar), asked through
   * Expo's permission manager if missing. Throws [code] if refused.
   */
  suspend fun requireAndroid(appContext: AppContext, code: String, what: String, vararg permissions: String) {
    val ctx = context(appContext)
    if (hasAndroid(ctx, *permissions)) return
    val pm = appContext.permissions ?: throw CodedException(code, "Android did not allow Hatch to read $what", null)
    val done = CompletableDeferred<Boolean>()
    withContext(Dispatchers.Main) {
      pm.askForPermissions({ _ -> done.complete(hasAndroid(ctx, *permissions)) }, *permissions)
    }
    if (!done.await()) throw CodedException(code, "Android did not allow Hatch to read $what", null)
  }

  private val seq = AtomicInteger()

  /**
   * Runs an activity-result contract (the Health Connect permission sheet, the
   * photo picker) on [activity] and returns its result.
   */
  suspend fun <I, O> launch(activity: ComponentActivity, contract: ActivityResultContract<I, O>, input: I): O =
    withContext(Dispatchers.Main) {
      suspendCancellableCoroutine { cont ->
        val ref = AtomicReference<ActivityResultLauncher<I>?>(null)
        val launcher = activity.activityResultRegistry.register("hatch-personal-${seq.incrementAndGet()}", contract) { out ->
          ref.get()?.unregister()
          if (cont.isActive) cont.resume(out)
        }
        ref.set(launcher)
        cont.invokeOnCancellation { activity.runOnUiThread { launcher.unregister() } }
        try {
          launcher.launch(input)
        } catch (e: Exception) {
          launcher.unregister()
          if (cont.isActive) cont.resumeWithException(e)
        }
      }
    }

  fun componentActivity(appContext: AppContext, appId: String, code: String): ComponentActivity =
    activityFor(appContext, appId) as? ComponentActivity
      ?: throw CodedException(code, "Open the app first: Android needs a screen to ask on", null)
}
