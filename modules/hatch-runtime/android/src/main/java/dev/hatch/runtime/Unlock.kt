package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.view.ViewTreeObserver
import android.widget.Button
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicBoolean

/**
 * "Change it" on an app from someone else (SPEC 6.5, 13): Hatch asks, and with the person's yes
 * the app is their own copy. The question is Android's own dialog, never drawn by an app. Where it
 * is asked from (home's menu, the bar under the app) opens the app again after a yes.
 */
object Unlock {
  /** How long the question is in front before its yes can be tapped: a tap meant for what was there a moment ago is no answer. */
  private const val ARM_MS = 600L
  private const val NAME_MAX = 40
  private val hidden = Regex("[\\p{Cc}\\p{Zl}\\p{Zp}\\s\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]+")
  private val asking = AtomicBoolean(false)

  /** True when the app is the person's own, now or already. */
  suspend fun ask(activity: Activity, appId: String): Boolean {
    if (!HatchPaths.isValidId(appId)) return false
    val info = ReceivedApps.info(activity, appId) ?: return true
    if (!asking.compareAndSet(false, true)) return false
    try {
      val answer = CompletableDeferred<Boolean>()
      withContext(Dispatchers.Main) {
        if (activity.isFinishing || activity.isDestroyed) {
          answer.complete(false)
        } else {
          val dialog = Dialogs.builder(activity)
            .setTitle(Copy.unlockTitle(plain(info.name)))
            .setMessage(Copy.unlockBody(plain(info.from)))
            .setPositiveButton(Copy.UNLOCK_YES) { _, _ -> answer.complete(true) }
            .setNegativeButton(Copy.UNLOCK_NO) { _, _ -> answer.complete(false) }
            .setOnDismissListener { answer.complete(false) }
            .show()
          arm(dialog.getButton(AlertDialog.BUTTON_POSITIVE))
        }
      }
      if (!answer.await()) return false
    } finally {
      asking.set(false)
    }
    withContext(Dispatchers.IO) {
      SharedApps.leaveMaker(activity.applicationContext, appId)
      ReceivedApps.unlock(activity.applicationContext, appId)
    }
    Share.emitAppsChanged(appId)
    return true
  }

  /** A name from someone else, as one short line: it cannot add lines or turn the question's own words around. */
  internal fun plain(text: String): String =
    text.replace(hidden, " ").trim().let { if (it.length > NAME_MAX) it.take(NAME_MAX - 1).trimEnd() + "…" else it }

  /** The yes works only while the question is the window in front, uncovered, and has been for a moment. */
  private fun arm(yes: Button) {
    yes.filterTouchesWhenObscured = true
    yes.isEnabled = false
    val on = Runnable { yes.isEnabled = true }
    val focus = ViewTreeObserver.OnWindowFocusChangeListener { front ->
      yes.removeCallbacks(on)
      yes.isEnabled = false
      if (front) yes.postDelayed(on, ARM_MS)
    }
    yes.viewTreeObserver.addOnWindowFocusChangeListener(focus)
    if (yes.hasWindowFocus()) yes.postDelayed(on, ARM_MS)
  }
}
