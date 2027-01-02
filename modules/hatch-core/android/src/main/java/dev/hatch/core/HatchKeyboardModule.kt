package dev.hatch.core

import android.content.Context
import android.util.Log
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** <HatchKeyboard onKeyboard />: the keyboard in this view's own window (packages/kit/src/keyboard.tsx). */
class HatchKeyboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HatchKeyboard")
    View(HatchKeyboardView::class) {
      Events("onKeyboard")
    }
  }
}

/**
 * Says what the keyboard is in the window it sits in, read from that window's insets each time:
 * when Android hands the window new insets (also when no layout follows), after a layout, when the
 * window gains or loses focus, when focus moves between views, and when it is attached. While a text field
 * waits for its keyboard it also looks by itself: a word from Android that does not reach this view must
 * not leave the field behind the keys. It draws nothing, sends only changes, and takes no insets from anyone.
 *
 * React Native's own keyboard events cannot do this: they go to every window of the React
 * instance, and a window that stops or closes with the keyboard up never sends its "hide".
 */
class HatchKeyboardView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onKeyboard by EventDispatcher<Map<String, Any>>()

  private data class Facts(val shown: Boolean, val height: Int, val focused: Boolean, val editing: Boolean)

  private var last = Facts(shown = false, height = 0, focused = false, editing = false)

  private var looks = 0
  private val look = Runnable { report(rootView.findFocus(), by = "looking") }

  private val onLayoutDone = ViewTreeObserver.OnGlobalLayoutListener { report(rootView.findFocus()) }
  private val onWindowFocus = ViewTreeObserver.OnWindowFocusChangeListener { report(rootView.findFocus(), it) }
  private val onViewFocus = ViewTreeObserver.OnGlobalFocusChangeListener { _, now -> report(now) }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnGlobalLayoutListener(onLayoutDone)
    viewTreeObserver.addOnWindowFocusChangeListener(onWindowFocus)
    viewTreeObserver.addOnGlobalFocusChangeListener(onViewFocus)
    report(rootView.findFocus())
  }

  override fun dispatchApplyWindowInsets(insets: WindowInsets): WindowInsets {
    report(rootView.findFocus())
    return super.dispatchApplyWindowInsets(insets)
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(look)
    viewTreeObserver.removeOnGlobalLayoutListener(onLayoutDone)
    viewTreeObserver.removeOnWindowFocusChangeListener(onWindowFocus)
    viewTreeObserver.removeOnGlobalFocusChangeListener(onViewFocus)
    super.onDetachedFromWindow()
  }

  private fun report(field: View?, focused: Boolean = hasWindowFocus(), by: String = "Android") {
    val insets = ViewCompat.getRootWindowInsets(this) ?: return
    val shown = insets.isVisible(WindowInsetsCompat.Type.ime())
    // From the window's bottom edge, so the navigation bar under the keys is in it.
    val height = if (shown) insets.getInsets(WindowInsetsCompat.Type.ime()).bottom else 0
    val now = Facts(shown, height, focused, field?.onCheckIsTextEditor() == true)
    removeCallbacks(look)
    if (!shown && now.editing && focused) {
      if (looks++ < LOOKS) postDelayed(look, LOOK_MS)
    } else {
      looks = 0
    }
    if (now == last) return
    if (now.shown != last.shown) Log.i("HatchKeyboard", "${if (shown) "up" else "gone"}, $height px, said by $by")
    last = now
    onKeyboard(
      mapOf(
        "shown" to now.shown,
        "height" to (now.height / resources.displayMetrics.density).toDouble(),
        "focused" to now.focused,
        "editing" to now.editing,
      )
    )
  }

  private companion object {
    const val LOOK_MS = 100L
    /** Ten seconds; real keys never bring a keyboard. */
    const val LOOKS = 100
  }
}
