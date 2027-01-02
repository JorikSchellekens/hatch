package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * An app asks to use something (design/next/SYSTEM.md): the solid twin of the
 * sheet, at the foot of the screen. The app's own icon and the question
 * (COPY ask.title), what it is and one line about it, then the three answers.
 *
 * Built natively on purpose: the answer must come from Hatch, never from the
 * asking app's own JS. Only the look is here: who is asked, and what an answer
 * means, is the caller's (Grants.kt, HatchDataModule.kt), and so is what
 * happens when the question is put away without one.
 */
object AskView {
  /** The sheet's numbers (app/src/sheet/tokens.ts, motion.ts). */
  private const val SIDE = 10f
  private const val RADIUS = 36f
  private const val WIDEST = 440f
  /** From this text size the third answer has a line of its own. */
  private const val LARGE_TEXT = 1.3f

  /** [row]: the name of what is asked for, and one line about it. [answer] is called once for a touch on a button. */
  fun dialog(activity: Activity, appId: String, appName: String, title: String, row: Pair<String, String>?, answer: (allowed: Boolean, always: Boolean) -> Unit): AlertDialog {
    val builder = Dialogs.builder(activity)
    val ctx = builder.context
    val dark = AppIcon.isDark(activity)
    var dialog: AlertDialog? = null
    val body = body(ctx, dark, appId, appName, title, row) { allowed, always ->
      answer(allowed, always)
      dialog?.dismiss()
    }
    // Large text on a small phone: the question scrolls, the sheet never leaves the screen.
    val made = builder.setView(ScrollView(ctx).apply { isVerticalScrollBarEnabled = false; addView(body) }).create()
    dialog = made
    made.setOnShowListener {
      val window = made.window ?: return@setOnShowListener
      val d = ctx.resources.displayMetrics
      window.setGravity(Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
      window.setLayout(minOf(d.widthPixels, dp(ctx, WIDEST + 2 * SIDE)), WindowManager.LayoutParams.WRAP_CONTENT)
    }
    made.window?.setBackgroundDrawable(ground(ctx, dark))
    return made
  }

  private fun dp(ctx: Context, v: Float) = (v * ctx.resources.displayMetrics.density).toInt()

  private fun ground(ctx: Context, dark: Boolean): Drawable {
    val side = dp(ctx, SIDE)
    val shape = GradientDrawable().apply {
      cornerRadius = dp(ctx, RADIUS).toFloat()
      setColor(if (dark) 0xFF16161B.toInt() else 0xFFF1F1EE.toInt())
      setStroke(1, if (dark) 0x24FFFFFF else 0x1A0B0C0F)
    }
    return InsetDrawable(shape, side, side, side, side)
  }

  private fun body(ctx: Context, dark: Boolean, appId: String, appName: String, title: String, row: Pair<String, String>?, answer: (Boolean, Boolean) -> Unit): View {
    fun dp(v: Float) = dp(ctx, v)
    val ink = if (dark) 0xFFFFFFFF.toInt() else 0xFF0B0C0F.toInt()
    val soft = if (dark) 0xC7FFFFFF.toInt() else 0xB80B0C0F.toInt()
    val quiet = if (dark) 0x2BFFFFFF else 0x1A0B0C0F
    fun words(text: String, size: Float, line: Float, weight: Int, color: Int) = TextView(ctx).apply {
      this.text = text
      setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
      setLineSpacing(0f, line / (size * 1.172f))
      typeface = Typeface.create(Typeface.DEFAULT, weight, false)
      setTextColor(color)
    }

    val root = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(18f), dp(22f), dp(18f), dp(18f))
    }

    val head = LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    head.addView(
      ImageView(ctx).apply {
        setImageBitmap(AppIcon.render(ctx, AppIcon.spec(appId, appName), dp(52f), dark))
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      },
      LinearLayout.LayoutParams(dp(52f), dp(52f))
    )
    head.addView(
      words(title, 20f, 26f, 600, ink).apply { isAccessibilityHeading = true },
      LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(14f) }
    )
    root.addView(head, wide())

    if (row != null) {
      val line = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        contentDescription = "${row.first}. ${row.second}"
      }
      line.addView(words(row.first, 15.5f, 20f, 500, ink))
      line.addView(words(row.second, 13f, 18f, 400, soft))
      root.addView(line, wide(dp(12f)))
    }

    fun button(word: String, first: Boolean, allowed: Boolean, always: Boolean) = Button(ctx, null, 0).apply {
      text = word
      isAllCaps = false
      gravity = Gravity.CENTER
      stateListAnimator = null
      minHeight = dp(48f)
      minimumHeight = dp(48f)
      setPadding(dp(8f), dp(6f), dp(8f), dp(6f))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
      typeface = Typeface.create(Typeface.DEFAULT, 600, false)
      setTextColor(if (!first) ink else if (dark) 0xFF0B0C0F.toInt() else 0xFFFFFFFF.toInt())
      val shape = GradientDrawable().apply { cornerRadius = dp(24f).toFloat(); setColor(if (first) ink else quiet) }
      background = RippleDrawable(ColorStateList.valueOf(if (first) 0x33808080 else quiet), shape, null)
      setOnClickListener { answer(allowed, always) }
    }
    val answers = listOf(
      button(Copy.ASK_ONCE, true, allowed = true, always = false),
      button(Copy.ASK_ALWAYS, false, allowed = true, always = true),
      button(Copy.ASK_NO, false, allowed = false, always = false)
    )
    val perLine = if (ctx.resources.configuration.fontScale > LARGE_TEXT) 2 else 3
    answers.chunked(perLine).forEachIndexed { n, group ->
      val line = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
      group.forEachIndexed { i, b ->
        line.addView(b, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) marginStart = dp(8f) })
      }
      root.addView(line, wide(dp(if (n == 0) 18f else 8f)))
    }
    return root
  }

  private fun wide(top: Int = 0) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = top }
}
