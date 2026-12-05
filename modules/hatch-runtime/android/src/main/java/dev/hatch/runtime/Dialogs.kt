package dev.hatch.runtime

import android.app.Activity
import android.app.AlertDialog
import android.content.res.Configuration
import android.widget.Toast

/** Native dialogs in the system's own style, light or dark to match the phone. */
object Dialogs {
  fun builder(activity: Activity): AlertDialog.Builder {
    val night = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    val theme = if (night) android.R.style.Theme_DeviceDefault_Dialog_Alert else android.R.style.Theme_DeviceDefault_Light_Dialog_Alert
    return AlertDialog.Builder(activity, theme)
  }

  fun toast(activity: Activity, text: String) {
    Toast.makeText(activity.applicationContext, text, Toast.LENGTH_LONG).show()
  }
}
