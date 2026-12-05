package dev.hatch.launcher

import android.appwidget.AppWidgetHostView
import android.content.Context
import android.graphics.Outline
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.RemoteViews
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * <HatchWidget widgetId cornerRadius /> (SPEC 3.1). The AppWidgetHostView is
 * owned by Widgets and only borrowed here, so a JS reload hands the same live
 * widget to the new view. The size React gives this view is passed to the
 * widget (updateAppWidgetSize) so it can choose a layout.
 */
class HatchWidgetView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var widgetId: Int = -1
  private var radiusPx = 0f
  private var child: AppWidgetHostView? = null
  private var lastSize = Pair(0, 0)

  // The widget lays itself out (Android layout), inside the frame Yoga gives this view.
  override val shouldUseAndroidLayout: Boolean = true

  init {
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, radiusPx)
      }
    }
  }

  fun setWidgetId(id: Int) {
    if (id == widgetId) return
    widgetId = id
    attach()
  }

  fun setCornerRadius(dp: Float) {
    radiusPx = dp * resources.displayMetrics.density
    invalidateOutline()
  }

  private fun attach() {
    child?.let { if (it.parent === this) removeView(it) }
    child = null
    if (widgetId < 0) return
    // The activity context gives widgets the right theme and launch behaviour.
    val v = Widgets.viewFor(HomeActivity.current?.get() ?: context, widgetId) ?: return
    (v.parent as? ViewGroup)?.removeView(v)
    addView(v, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    child = v
    lastSize = Pair(0, 0)
    requestLayout()
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val w = r - l
    val h = b - t
    child?.let {
      it.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
      it.layout(0, 0, w, h)
    }
    if (w > 0 && h > 0 && Pair(w, h) != lastSize && widgetId >= 0) {
      lastSize = Pair(w, h)
      val d = resources.displayMetrics.density
      Widgets.resize(widgetId, w / d, h / d)
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    // Leave the host view in Widgets; the next <HatchWidget> with this id takes it.
  }
}

/**
 * <HatchWidgetPreview provider user /> for the widget picker: draws an Android
 * 12+ previewLayout (a RemoteViews) live. Widgets without one use the preview
 * image from widgets.preview() instead.
 */
class HatchWidgetPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var provider: String? = null
  private var user: Number? = null
  override val shouldUseAndroidLayout: Boolean = true

  fun setProvider(p: String?) {
    if (p == provider) return
    provider = p
    render()
  }

  fun setUser(u: Number?) {
    if (u == user) return
    user = u
    render()
  }

  private fun render() {
    removeAllViews()
    val p = provider ?: return
    val info = Widgets.providerInfo(context, p, user) ?: return
    if (Build.VERSION.SDK_INT < 31 || info.previewLayout == 0) return
    try {
      val host = AppWidgetHostView(context)
      host.setAppWidget(-1, info)
      host.updateAppWidget(RemoteViews(info.provider.packageName, info.previewLayout))
      addView(host, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    } catch (_: Exception) {
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (i in 0 until childCount) {
      val c = getChildAt(i)
      c.measure(MeasureSpec.makeMeasureSpec(r - l, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(b - t, MeasureSpec.EXACTLY))
      c.layout(0, 0, r - l, b - t)
    }
  }
}
