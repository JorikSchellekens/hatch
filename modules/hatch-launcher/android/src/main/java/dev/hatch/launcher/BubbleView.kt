package dev.hatch.launcher

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The bubble itself: a small native view in Bubble's overlay window, so nothing
 * of React runs while it only sits there. It draws what the Hatch bar draws for
 * a change, in the same geometry and colours (the colours and words come from
 * JS, Bubble.Look, so they follow the theme and COPY.md):
 * - idle: the Hatch mark (three short wave strokes) on a round surface;
 * - working: the ring of dots that turns once every 14 s (kit MakingRing);
 * - needs you (the change asks something) and error: a 10 dp dot;
 * - done: a pill, check, "Done" and "Undo", with a line that drains over 10 s.
 * Gestures: tap, long-press, drag (Bubble snaps it to an edge on release).
 */
@SuppressLint("ViewConstructor")
internal class BubbleView(context: Context, private val listener: Listener) : View(context) {
  interface Listener {
    fun onTap()
    fun onUndo()
    fun onLongPress()
    fun onDragStart()
    fun onDrag(dx: Float, dy: Float)
    fun onDragEnd()
  }

  enum class Phase { IDLE, WORKING, NEEDS, ERROR, DONE }

  data class Look(
    val surface: Int = Color.parseColor("#E9E7EF"),
    val onSurface: Int = Color.parseColor("#1B1B21"),
    val outline: Int = Color.parseColor("#777680"),
    val primary: Int = Color.parseColor("#4F5B92"),
    val secondary: Int = Color.parseColor("#5B5D72"),
    val tertiary: Int = Color.parseColor("#77536D"),
    val attention: Int = Color.parseColor("#B26A00"),
    val error: Int = Color.parseColor("#BA1A1A"),
    val label: String = "Ask Hatch",
    val done: String = "Done",
    val undo: String = "Undo",
    val working: String = "Changing this app",
    val needs: String = "Hatch has a question",
  )

  private val d = resources.displayMetrics.density
  /** The window: 56 dp square; the round surface is 40 dp, the ring 5 dp outside it. */
  val sizePx = (56 * d).roundToInt()
  private val surfaceR = 20 * d
  private val ringR = 25 * d

  var look = Look()
    set(value) {
      field = value
      contentDescription = describe()
      requestLayout()
      invalidate()
    }
  var phase = Phase.IDLE
    private set
  /** False while its window is kept but hidden (full screen, keyboard): no frames for the ring or the drain. */
  var live = true
    set(value) {
      if (field == value) return
      field = value
      if (value) invalidate()
    }
  /** When the Done pill started draining (uptime ms). */
  private var doneAt = 0L
  private var undoMs = 10_000L
  private var canUndo = false

  fun setPhase(p: Phase, undo: Boolean = false, undoFor: Long = 10_000L) {
    val wasDone = phase == Phase.DONE
    phase = p
    canUndo = undo
    undoMs = undoFor
    if (p == Phase.DONE && !wasDone) doneAt = SystemClock.uptimeMillis()
    contentDescription = describe()
    requestLayout()
    invalidate()
  }

  /** Still in the Done pill's time; Bubble collapses it after. */
  fun doneLeft(): Long = if (phase == Phase.DONE) max(0L, undoMs - (SystemClock.uptimeMillis() - doneAt)) else 0L

  private fun describe(): String = when (phase) {
    Phase.IDLE -> look.label
    Phase.WORKING -> look.working
    Phase.NEEDS -> look.needs
    Phase.ERROR -> look.label
    Phase.DONE -> if (canUndo) "${look.done}. ${look.undo}" else look.done
  }

  // ---- drawing ------------------------------------------------------------

  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
  private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textSize = 14 * resources.displayMetrics.scaledDensity
    typeface = if (Build.VERSION.SDK_INT >= 28) Typeface.create(Typeface.DEFAULT, 500, false) else Typeface.DEFAULT_BOLD
  }
  private val markPath = Path()
  private val pill = RectF()
  private var undoLeft = 0f

  private fun pillWidth(): Float {
    val pad = 16 * d
    val check = 18 * d
    var w = pad + check + 8 * d + text.measureText(look.done) + pad
    if (canUndo) w += 1 * d + pad + text.measureText(look.undo)
    return w
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val w = if (phase == Phase.DONE) max(sizePx, (pillWidth() + 16 * d).roundToInt()) else sizePx
    setMeasuredDimension(w, sizePx)
  }

  override fun onDraw(canvas: Canvas) {
    val cx = width / 2f
    val cy = height / 2f
    if (phase == Phase.DONE) return drawDone(canvas, cy)
    fill.color = withAlpha(look.surface, 0.94f)
    canvas.drawCircle(cx, cy, surfaceR, fill)
    stroke.color = withAlpha(look.outline, 0.25f)
    stroke.strokeWidth = 1 * d
    canvas.drawCircle(cx, cy, surfaceR, stroke)
    drawMark(canvas, cx, cy, 22 * d, 18 * d)
    when (phase) {
      Phase.WORKING -> {
        drawRing(canvas, cx, cy)
        if (live) postInvalidateDelayed(RING_FRAME_MS)
      }
      Phase.NEEDS -> drawDot(canvas, cx, cy, look.attention)
      Phase.ERROR -> drawDot(canvas, cx, cy, look.error)
      else -> {}
    }
  }

  /** The Hatch mark: tokens.wave.mark (periods 1, amp .09, gap .3, stroke .1 of the height). */
  private fun drawMark(canvas: Canvas, cx: Float, cy: Float, w: Float, h: Float) {
    val sw = max(1f, 0.1f * h)
    val amp = 0.09f * h
    val gap = 0.3f * h
    val x0 = cx - w / 2 + sw / 2 + 1
    val span = max(1f, w - sw - 2)
    val n = max(8, span.roundToInt())
    val colours = intArrayOf(look.primary, look.tertiary, look.secondary)
    val alphas = floatArrayOf(1f, 0.8f, 0.6f)
    stroke.strokeWidth = sw
    for (i in 0..2) {
      val y0 = cy + (i - 1) * gap
      markPath.reset()
      for (j in 0..n) {
        val x = x0 + span * j / n
        val y = y0 - amp * sin(2 * PI * j / n).toFloat()
        if (j == 0) markPath.moveTo(x, y) else markPath.lineTo(x, y)
      }
      stroke.color = withAlpha(colours[i], alphas[i])
      canvas.drawPath(markPath, stroke)
    }
  }

  /** kit MakingRing: dots 2.5 dp round, about 7.6 dp apart, `primary`, one turn every 14 s. */
  private fun drawRing(canvas: Canvas, cx: Float, cy: Float) {
    val n = max(12, ((2 * PI * ringR) / (7.6 * d)).roundToInt())
    val turn = (SystemClock.uptimeMillis() % RING_TURN_MS) / RING_TURN_MS.toFloat() * 2 * PI
    fill.color = look.primary
    for (i in 0 until n) {
      val a = turn + 2 * PI * i / n
      canvas.drawCircle(cx + ringR * cos(a).toFloat(), cy + ringR * sin(a).toFloat(), 1.25f * d, fill)
    }
  }

  /** The 10 dp status dot at the top right, with a 2 dp surface ring (kit StatusMark). */
  private fun drawDot(canvas: Canvas, cx: Float, cy: Float, colour: Int) {
    val x = cx + surfaceR * 0.72f
    val y = cy - surfaceR * 0.72f
    fill.color = look.surface
    canvas.drawCircle(x, y, 7 * d, fill)
    fill.color = colour
    canvas.drawCircle(x, y, 5 * d, fill)
  }

  private fun drawDone(canvas: Canvas, cy: Float) {
    val w = pillWidth()
    val left = (width - w) / 2f
    pill.set(left, cy - surfaceR, left + w, cy + surfaceR)
    fill.color = withAlpha(look.surface, 0.96f)
    canvas.drawRoundRect(pill, surfaceR, surfaceR, fill)
    var x = left + 16 * d
    // The check (DrawnCheck): two strokes in primary.
    stroke.color = look.primary
    stroke.strokeWidth = 2.5f * d
    markPath.reset()
    markPath.moveTo(x + 2 * d, cy)
    markPath.lineTo(x + 7 * d, cy + 5 * d)
    markPath.lineTo(x + 16 * d, cy - 5 * d)
    canvas.drawPath(markPath, stroke)
    x += 18 * d + 8 * d
    val base = cy - (text.descent() + text.ascent()) / 2
    text.color = look.onSurface
    canvas.drawText(look.done, x, base, text)
    x += text.measureText(look.done) + 16 * d
    if (canUndo) {
      fill.color = withAlpha(look.outline, 0.4f)
      canvas.drawRect(x - 8 * d, cy - 10 * d, x - 7 * d, cy + 10 * d, fill)
      undoLeft = x - 8 * d
      text.color = look.primary
      canvas.drawText(look.undo, x, base, text)
    }
    // The drain line: Undo's time left.
    val left01 = doneLeft() / undoMs.toFloat()
    if (left01 > 0f) {
      fill.color = withAlpha(look.primary, 0.5f)
      val lw = (w - 2 * surfaceR) * left01
      canvas.drawRect(left + surfaceR, cy + surfaceR - 2 * d, left + surfaceR + lw, cy + surfaceR - 0.5f * d, fill)
      if (live) postInvalidateDelayed(DRAIN_FRAME_MS)
    }
  }

  private fun withAlpha(c: Int, a: Float) = Color.argb((Color.alpha(c) * a).roundToInt(), Color.red(c), Color.green(c), Color.blue(c))

  // ---- touch ----------------------------------------------------------------

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private var downX = 0f
  private var downY = 0f
  private var dragging = false
  private var longPressed = false
  private val longPress = Runnable {
    longPressed = true
    performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
    listener.onLongPress()
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = e.rawX
        downY = e.rawY
        dragging = false
        longPressed = false
        postDelayed(longPress, ViewConfiguration.getLongPressTimeout().toLong())
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = e.rawX - downX
        val dy = e.rawY - downY
        if (!dragging && !longPressed && hypot(dx, dy) > slop) {
          dragging = true
          removeCallbacks(longPress)
          listener.onDragStart()
        }
        if (dragging) listener.onDrag(dx, dy)
      }
      MotionEvent.ACTION_UP -> {
        removeCallbacks(longPress)
        when {
          dragging -> listener.onDragEnd()
          longPressed -> {}
          // Undo acts at once: not from a tap another app's window lies over. That tap opens the sheet.
          phase == Phase.DONE && canUndo && e.x >= undoLeft && e.flags and MotionEvent.FLAG_WINDOW_IS_OBSCURED == 0 -> listener.onUndo()
          else -> {
            playSoundEffect(android.view.SoundEffectConstants.CLICK)
            listener.onTap()
          }
        }
        dragging = false
      }
      MotionEvent.ACTION_CANCEL -> {
        removeCallbacks(longPress)
        if (dragging) listener.onDragEnd()
        dragging = false
      }
    }
    return true
  }

  override fun performClick(): Boolean {
    super.performClick()
    listener.onTap()
    return true
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    info.className = "android.widget.Button"
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
    info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, null))
    if (phase == Phase.DONE && canUndo) info.addAction(AccessibilityNodeInfo.AccessibilityAction(A11Y_UNDO, look.undo))
  }

  override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
    when (action) {
      A11Y_UNDO -> listener.onUndo()
      AccessibilityNodeInfo.ACTION_LONG_CLICK -> listener.onLongPress()
      AccessibilityNodeInfo.ACTION_CLICK -> listener.onTap()
      else -> return super.performAccessibilityAction(action, arguments)
    }
    return true
  }

  companion object {
    /** One degree of the 14 s turn is 39 ms: about 25 frames a second is enough, and half the cost of 60. */
    const val RING_FRAME_MS = 40L
    const val RING_TURN_MS = 14_000L
    const val DRAIN_FRAME_MS = 100L
    private val A11Y_UNDO = View.generateViewId()
  }
}
