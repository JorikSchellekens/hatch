package dev.hatch.runtime

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The body of the first-use ask (DESIGN 6 "Ask dialogs"): the app's own icon
 * at 48 dp, the title (COPY ask.title), and, for personal data, the permission
 * drawn like a row of the onboarding list (app/src/onboarding/PermissionList):
 * a glyph on a tonal tile, the name, and a one-line reason.
 *
 * Built natively on purpose: the answer must come from Hatch, never from the
 * asking app's own JS.
 */
object AskView {
  fun build(ctx: Context, appId: String, appName: String, capability: String): View {
    val d = ctx.resources.displayMetrics.density
    fun dp(v: Float) = (v * d).toInt()
    val dark = AppIcon.isDark(ctx)
    val spec = AppIcon.spec(appId, appName)
    val (tileBg, tileFg) = AppIcon.colors(spec, dark)
    val primary = themeColor(ctx, android.R.attr.textColorPrimary)
    val secondary = themeColor(ctx, android.R.attr.textColorSecondary)

    val root = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24f), dp(24f), dp(24f), dp(8f))
    }

    val icon = ImageView(ctx).apply {
      setImageBitmap(AppIcon.render(ctx, spec, dp(48f), dark))
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    root.addView(icon, LinearLayout.LayoutParams(dp(48f), dp(48f)).apply { gravity = Gravity.CENTER_HORIZONTAL })

    val title = TextView(ctx).apply {
      text = Copy.askTitle(appName, Copy.thing(ctx, capability))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f) // DESIGN type role `title`: 22 / 28
      setLineSpacing(0f, 28f / 22f)
      gravity = Gravity.CENTER_HORIZONTAL
      primary?.let { setTextColor(it) }
    }
    root.addView(title, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16f) })

    val row = Copy.row(ctx, capability) ?: return root
    val rowView = LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      minimumHeight = dp(48f)
      setPadding(dp(16f), dp(8f), dp(16f), dp(8f))
      background = GradientDrawable().apply {
        cornerRadius = dp(16f).toFloat() // radius md, like the onboarding card
        setColor(if (dark) 0x14FFFFFF else 0x0A000000)
      }
      contentDescription = "${row.first}. ${row.second}"
    }
    val tile = TextView(ctx).apply {
      gravity = Gravity.CENTER
      background = GradientDrawable().apply { cornerRadius = dp(10f).toFloat(); setColor(tileBg) }
      setTextColor(tileFg)
      val g = AppIcon.glyph(ctx, Copy.glyph(capability))
      if (g != null) {
        typeface = g.first
        text = g.second
        setTextSize(TypedValue.COMPLEX_UNIT_DIP, 20f)
      }
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    rowView.addView(tile, LinearLayout.LayoutParams(dp(36f), dp(36f)))
    val words = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
    words.addView(TextView(ctx).apply {
      text = row.first
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f) // `label`
      typeface = Typeface.create(Typeface.DEFAULT, 500, false)
      maxLines = 1
      primary?.let { setTextColor(it) }
    })
    words.addView(TextView(ctx).apply {
      text = row.second
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f) // `small`
      maxLines = 2
      secondary?.let { setTextColor(it) }
    })
    rowView.addView(words, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(16f) })
    root.addView(rowView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16f) })
    return root
  }

  private fun themeColor(ctx: Context, attr: Int): Int? {
    val tv = TypedValue()
    if (!ctx.theme.resolveAttribute(attr, tv, true)) return null
    return try {
      if (tv.resourceId != 0) ctx.getColorStateList(tv.resourceId).defaultColor else tv.data
    } catch (_: Exception) {
      null
    }
  }
}
