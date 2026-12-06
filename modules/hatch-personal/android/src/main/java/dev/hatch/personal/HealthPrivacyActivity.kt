package dev.hatch.personal

import android.app.Activity
import android.os.Bundle
import android.util.TypedValue
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * What Hatch does with health data. Health Connect requires this screen
 * (its "privacy policy" link) before it shows its permission sheet: on
 * Android 13 and older through ACTION_SHOW_PERMISSIONS_RATIONALE, on 14 and
 * newer through the ViewPermissionUsageActivity alias (AndroidManifest.xml).
 * Strings: design/COPY.md "health.privacy.*".
 */
class HealthPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val d = resources.displayMetrics.density
    val pad = (24 * d).toInt()
    val col = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(pad, pad, pad, pad)
    }
    col.addView(TextView(this).apply {
      text = TITLE
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
    })
    for (p in BODY) {
      col.addView(TextView(this).apply {
        text = p
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        setPadding(0, (16 * d).toInt(), 0, 0)
      })
    }
    title = TITLE
    setContentView(ScrollView(this).apply { addView(col) })
  }

  companion object {
    const val TITLE = "Hatch and your health data" // health.privacy.title
    val BODY = listOf(
      // health.privacy.body1
      "Hatch reads steps, sleep, heart rate and workouts from Health Connect only for apps you allow, and only while you use them.",
      // health.privacy.body2
      "Hatch itself keeps no copy and sends nothing anywhere. An app you allowed can save what it reads, or send it, so only allow apps you trust.",
      // health.privacy.body3
      "To take access back, long-press the app, tap Permissions and untick Health Connect. You can also turn Hatch off in Health Connect.",
    )
  }
}
