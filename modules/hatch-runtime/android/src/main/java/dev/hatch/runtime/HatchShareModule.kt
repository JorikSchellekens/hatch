package dev.hatch.runtime

import android.content.Context
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Share (a link) and Share as file (SPEC 6.5). Local instances only. */
private const val TAG = "HatchShare"

class HatchShareModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is gone", null)

  private var unsubscribe: (() -> Unit)? = null
  private var unsubscribeHome: (() -> Unit)? = null
  private var unsubscribeInvite: (() -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("HatchShare")

    Events("onAppsChanged", "onHomeShared", "onInvite")

    OnCreate {
      unsubscribe = Share.onAppsChanged { id -> sendEvent("onAppsChanged", mapOf("appId" to id)) }
      // The owner chose to try a home screen someone sent (SPEC 6.5): HomeHost tells hatchd.
      unsubscribeHome = Share.onHomeShared { sendEvent("onHomeShared", mapOf("appId" to "home")) }
      unsubscribeInvite = Invites.onChanged { if (!locked()) sendEvent("onInvite", emptyMap<String, Any>()) }
    }
    OnDestroy {
      unsubscribe?.invoke()
      unsubscribeInvite?.invoke()
      unsubscribeHome?.invoke()
    }

    /** Serves the app on its link and opens the share sheet with the text. Resolves "shared" or "failed". */
    AsyncFunction("shareLink") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine "failed"
      withContext(Dispatchers.Main) { SharedApps.shareLink(activity, appId) }
    }

    /**
     * The app's share link as text (hatch.share.link): serves it exactly like
     * Share does (the same link, made or reused), without the share sheet.
     * [callerId] is the asking app; it must be allowed "shareLinks" (asked once
     * per app, never given to received apps).
     */
    AsyncFunction("link") Coroutine { callerId: String, appId: String ->
      try {
        requireLocal(appId)
        if (!Grants.checkFor(Instances.idOf(appContext.reactContext), callerId, Grants.SHARE_LINKS)) {
          throw CodedException("ERR_HATCH_NOT_ALLOWED", "Not allowed to share apps as links", null)
        }
        SharedApps.link(context, appId).also { Log.i(TAG, "link for $appId (asked by $callerId)") }
      } catch (e: Exception) {
        // Never silent: the app shows its own line, logcat has the cause.
        Log.w(TAG, "link for $appId (asked by $callerId) failed", e)
        throw e
      }
    }

    /**
     * Opens a Hatch link (an app or a place in a group) in Hatch's own
     * receive flow ("Sam shared Chores"), whatever Android would pick
     * for the URL. Never installs anything by itself. False if it is not a Hatch link.
     */
    Function("openLink") { link: String ->
      val target = Share.linkActivity(link) ?: return@Function false
      val ctx = appContext.currentActivity ?: Foreground.current() ?: context
      val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(link)).setClass(ctx, target)
      if (ctx !is android.app.Activity) intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      true
    }

    /** This app's active direct link: [{at}] or [] (read without the engine). */
    Function("links") { appId: String ->
      requireLocal(appId)
      SharedApps.directLink(context, appId)?.let { listOf(mapOf("at" to it.optLong("at"))) } ?: emptyList()
    }

    /** Shared links: when, and Stop sharing. Resolves "stopped", "kept" or "none". */
    AsyncFunction("manageLinks") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current() ?: return@Coroutine "none"
      SharedApps.manageLinks(activity, appId)
    }

    /** Is this app, from someone else, getting its maker's changes? */
    Function("follows") { appId: String ->
      requireLocal(appId)
      SharedApps.follows(appId)
    }

    /** Stop updates: the app stays as it is now. */
    AsyncFunction("stopUpdates") Coroutine { appId: String ->
      requireLocal(appId)
      SharedApps.stopUpdates(context, appId)
    }

    /** First run: what the link tapped before Hatch was set up says ({name, from, group}), or null. */
    Function("waitingLink") {
      if (locked()) null else WaitingLink.about(context)
    }

    /** First run is done: opens the waiting link in Hatch's receive flow. False when there is none. */
    Function("openWaitingLink") {
      if (locked()) return@Function false
      WaitingLink.open(appContext.currentActivity ?: Foreground.current() ?: return@Function false)
    }

    /** The invitation or shared app home shows (Invites.kt), as JSON, or null. "onInvite" when it changes. */
    Function("invite") {
      if (locked()) null else Invites.current(context)
    }
    AsyncFunction("inviteJoin") { name: String -> if (!locked()) Invites.join(context, name) }.runOnQueue(Queues.MAIN)
    AsyncFunction("inviteTry") { if (!locked()) Invites.fetch(context) }.runOnQueue(Queues.MAIN)
    AsyncFunction("inviteLater") { if (!locked()) Invites.later(context) }.runOnQueue(Queues.MAIN)
    AsyncFunction("inviteEnter") { if (!locked()) Invites.enter(context) }.runOnQueue(Queues.MAIN)

    AsyncFunction("shareFile") Coroutine { appId: String ->
      requireLocal(appId)
      val activity = appContext.currentActivity ?: Foreground.current()
        ?: throw CodedException("ERR_NO_ACTIVITY", "Hatch is not on screen", null)
      withContext(Dispatchers.Main) { Share.shareFile(activity, appId) }
    }
  }

  private fun locked() = Instances.isLocked(Instances.idOf(appContext.reactContext))

  private fun requireLocal(appId: String) {
    if (locked()) {
      throw CodedException("ERR_HATCH_NOT_ALLOWED", "Apps from other people cannot share apps", null)
    }
    if (!HatchPaths.isValidId(appId)) throw CodedException("ERR_BAD_ID", "Not a valid app id: $appId", null)
  }
}
