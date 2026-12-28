package dev.hatch.launcher

/**
 * When the Hatch bubble shows over another app (design/COPY_UX_AUDIT.md, "The
 * Hatch bubble"), and where it sits. Pure JVM code: unit tested in
 * BubbleRulesTest. Bubble.kt gathers the inputs; nothing here touches Android.
 */
internal object BubbleRules {
  /** Why the bubble shows or not, first reason wins. */
  enum class Why {
    SHOW,
    /** The person has not turned it on (or turned it off). */
    OFF,
    /** "Display over other apps" is not allowed. */
    NO_OVERLAY,
    /** "Usage access" is not allowed: Hatch cannot tell which app is in front. */
    NO_USAGE,
    SCREEN_OFF,
    LOCKED,
    /** Nothing known in front yet. */
    NO_APP,
    /** Hatch itself: home, a Hatch app or the bar's sheet, which all have the real bar. */
    HATCH,
    /** Another home screen app (or Recents). */
    HOME,
    /** A phone or video call, or the dialer's in-call screen. */
    CALL,
    /** The person hid it for this app. */
    HIDDEN_HERE,
    /** Hatch is still checking whether it may change this app. */
    CHECKING,
    /** Hatch won't change this app (banking, checks for copies, system app: ApkCopies.refusal). */
    REFUSED,
    /** Full-screen video or a game: the status bar is hidden. */
    IMMERSIVE,
    /** The app's own keyboard is up. */
    KEYBOARD,
  }

  data class Input(
    val on: Boolean,
    val canDraw: Boolean,
    val usage: Boolean,
    val screenOn: Boolean,
    val locked: Boolean,
    /** The package in front (an original, a copy or anything else). */
    val front: String?,
    val hatch: String,
    val homeApps: Set<String> = emptySet(),
    /** The dialer and in-call screens. */
    val callApps: Set<String> = emptySet(),
    /** AudioManager says a call is on (phone or VoIP). */
    val inCall: Boolean = false,
    /** [front] is one of Hatch's copies (it was changed already, so it may be changed again). */
    val isCopy: Boolean = false,
    /** For an original: true may change, false refused, null still checking. */
    val changeable: Boolean? = null,
    val hiddenHere: Boolean = false,
    val immersive: Boolean = false,
    val keyboard: Boolean = false,
  )

  fun decide(i: Input): Why = when {
    !i.on -> Why.OFF
    !i.canDraw -> Why.NO_OVERLAY
    !i.usage -> Why.NO_USAGE
    !i.screenOn -> Why.SCREEN_OFF
    i.locked -> Why.LOCKED
    i.front.isNullOrBlank() -> Why.NO_APP
    i.front == i.hatch -> Why.HATCH
    i.front in i.homeApps -> Why.HOME
    i.inCall || i.front in i.callApps -> Why.CALL
    i.hiddenHere -> Why.HIDDEN_HERE
    !i.isCopy && i.changeable == null -> Why.CHECKING
    !i.isCopy && i.changeable == false -> Why.REFUSED
    i.immersive -> Why.IMMERSIVE
    i.keyboard -> Why.KEYBOARD
    else -> Why.SHOW
  }

  /**
   * The bubble's window stays on screen (invisible and untouchable) when only
   * the app's own state hides it: the window has to stay to hear the status bar
   * and the keyboard come back (its insets).
   */
  fun keepsWindow(why: Why) = why == Why.SHOW || why == Why.IMMERSIVE || why == Why.KEYBOARD

  // ---- where it sits ------------------------------------------------------

  /** A side of the screen and the bubble's top as a fraction of the screen height. */
  data class Spot(val right: Boolean, val y: Float) {
    fun encode() = "${if (right) "R" else "L"}:$y"
  }

  /** The first time: the right edge, low, clear of the gesture area (Bubble adds its inset). */
  val DEFAULT_SPOT = Spot(right = true, y = 0.72f)

  fun parseSpot(s: String?): Spot? {
    val parts = s?.split(':') ?: return null
    if (parts.size != 2 || (parts[0] != "L" && parts[0] != "R")) return null
    val y = parts[1].toFloatOrNull()?.takeIf { it.isFinite() } ?: return null
    return Spot(parts[0] == "R", y.coerceIn(0f, 1f))
  }

  /**
   * After a drag: the nearer edge, and the top kept inside [minTop, maxTop] (px),
   * so the bubble never sits under the status bar or in the gesture area.
   */
  fun snap(centerX: Float, top: Float, screenW: Int, screenH: Int, minTop: Int, maxTop: Int): Spot {
    val right = centerX >= screenW / 2f
    val clamped = top.coerceIn(minTop.toFloat(), maxOf(minTop, maxTop).toFloat())
    return Spot(right, if (screenH > 0) clamped / screenH else DEFAULT_SPOT.y)
  }

  /** A remembered spot back in px for this screen, kept inside the same limits. */
  fun topPx(spot: Spot, screenH: Int, minTop: Int, maxTop: Int): Int =
    (spot.y * screenH).toInt().coerceIn(minTop, maxOf(minTop, maxTop))
}
