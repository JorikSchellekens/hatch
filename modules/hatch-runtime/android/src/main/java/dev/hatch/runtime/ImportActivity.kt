package dev.hatch.runtime

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle

/**
 * Opens a .hatch file (SPEC 6.5 "Share as file"): from a file manager, a chat
 * app's "Open with", or the share sheet. Asks "Add <App>?" and installs it
 * locked. Transparent: only the dialog shows.
 */
class ImportActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState != null) return
    val uri = uriFrom(intent)
    if (uri == null) {
      finish()
      return
    }
    Share.importUri(this, uri) { id ->
      if (id != null) {
        // Show the new app on the home screen.
        packageManager.getLaunchIntentForPackage(packageName)?.let {
          it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(it)
        }
      }
      finish()
    }
  }

  private fun uriFrom(intent: Intent?): Uri? {
    intent ?: return null
    return when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND ->
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
      else -> null
    }
  }
}
