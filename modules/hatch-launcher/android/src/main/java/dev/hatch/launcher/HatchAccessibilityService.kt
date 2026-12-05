package dev.hatch.launcher

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Only for global actions the home screen cannot do itself: lock the screen
 * (double tap to sleep) and open the notification shade when the
 * StatusBarManager route is blocked. It reads no window content.
 * Sideloaded apps on Android 13+ need "Allow restricted settings" first.
 */
class HatchAccessibilityService : AccessibilityService() {
  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onUnbind(intent: android.content.Intent?): Boolean {
    if (instance === this) instance = null
    return super.onUnbind(intent)
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
  override fun onInterrupt() {}

  companion object {
    @Volatile var instance: HatchAccessibilityService? = null

    fun isEnabled(ctx: Context): Boolean {
      val me = ComponentName(ctx, HatchAccessibilityService::class.java).flattenToString()
      val list = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
      return list.split(':').any { it.equals(me, ignoreCase = true) }
    }

    fun perform(action: Int): Boolean = instance?.performGlobalAction(action) ?: false

    fun lockScreen(): Boolean = Build.VERSION.SDK_INT >= 28 && perform(GLOBAL_ACTION_LOCK_SCREEN)
  }
}
