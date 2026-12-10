package dev.hatch.launcher

import java.io.StringReader
import java.security.MessageDigest
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Document
import org.w3c.dom.Element
import org.xml.sax.InputSource

/**
 * What an edit adds to a copy's AndroidManifest.xml that the person should see
 * before Hatch builds it (ApkCopies.build): new permissions, components other
 * apps can reach, new providers, receivers and services, a shared user ID and
 * looser app settings. Each line is plain language. Hatch's own Ask Hatch hook
 * (ApkCopyHook) is left out. Pure JVM code: unit tested in ManifestDiffTest.
 */
internal object ManifestDiff {
  const val ANDROID = "http://schemas.android.com/apk/res/android"
  private val COMPONENTS = listOf("activity", "activity-alias", "service", "receiver", "provider")

  /** The lines for the person, in a stable order. Empty when nothing needs a yes. */
  fun changes(before: String, after: String): List<String> {
    val old = parse(before).documentElement
    val new = parse(after).documentElement
    ApkCopyHook.strip(old)
    ApkCopyHook.strip(new)
    val out = ArrayList<String>()

    if (old.getAttribute("package") != new.getAttribute("package")) {
      out += "Changes the app's package name to ${new.getAttribute("package")}"
    }
    val shared = new.getAttributeNS(ANDROID, "sharedUserId")
    if (shared.isNotEmpty() && shared != old.getAttributeNS(ANDROID, "sharedUserId")) {
      out += "Shares its data with other apps that use the ID $shared"
    }

    val oldPerms = permissions(old)
    for (p in permissions(new) - oldPerms) out += "New permission: ${permissionText(p)}"
    val oldDeclared = children(old, "permission").map { it.getAttributeNS(ANDROID, "name") }.toSet()
    for (p in children(new, "permission").map { it.getAttributeNS(ANDROID, "name") }) {
      if (p !in oldDeclared) out += "Declares a new permission for other apps: $p"
    }

    val oldApp = children(old, "application").firstOrNull()
    val newApp = children(new, "application").firstOrNull()
    if (newApp != null) {
      fun turnedOn(attr: String) = newApp.getAttributeNS(ANDROID, attr) == "true" && oldApp?.getAttributeNS(ANDROID, attr) != "true"
      if (turnedOn("debuggable")) out += "Lets a computer debug the app and read its data"
      if (turnedOn("usesCleartextTraffic")) out += "Allows unencrypted internet connections"
      if (turnedOn("allowBackup")) out += "Lets Android back up the app's data"
      if (turnedOn("testOnly")) out += "Marks the app as a test build"
      val nsc = newApp.getAttributeNS(ANDROID, "networkSecurityConfig")
      if (nsc != (oldApp?.getAttributeNS(ANDROID, "networkSecurityConfig") ?: "")) out += "Changes which network connections the app trusts"
    }

    val pkg = new.getAttribute("package")
    val oldComponents = components(oldApp, pkg)
    for ((key, element) in components(newApp, pkg)) {
      val (tag, name) = key
      val short = name.substringAfterLast('.')
      val previous = oldComponents[key]
      if (previous == null) {
        val what = when (tag) {
          "activity", "activity-alias" -> "screen"
          "service" -> "background service"
          "receiver" -> "receiver of system events"
          else -> "data provider"
        }
        out += "New $what $short" + if (exported(element)) ", which other apps can open" else ""
        actions(element).forEach { out += "$short responds to ${actionText(it)}" }
        continue
      }
      if (exported(element) && !exported(previous)) out += "$short can now be opened by other apps"
      val guard = element.getAttributeNS(ANDROID, "permission")
      val oldGuard = previous.getAttributeNS(ANDROID, "permission")
      if (exported(element) && oldGuard.isNotEmpty() && guard != oldGuard) {
        out += if (guard.isEmpty()) "$short no longer needs a permission to open" else "$short now needs $guard instead of $oldGuard"
      }
      for (action in actions(element) - actions(previous)) out += "$short now responds to ${actionText(action)}"
      if (tag == "provider") {
        if (element.getAttributeNS(ANDROID, "grantUriPermissions") == "true" &&
          previous.getAttributeNS(ANDROID, "grantUriPermissions") != "true") out += "$short can now share its files with other apps"
        val authorities = element.getAttributeNS(ANDROID, "authorities")
        if (authorities != previous.getAttributeNS(ANDROID, "authorities")) out += "$short now uses the address $authorities"
      }
    }

    val oldQueries = queries(old)
    for (q in queries(new) - oldQueries) out += "Can now see $q on this phone"
    return out.distinct()
  }

  /** Ties a "yes" to the exact list the person saw. */
  fun fingerprint(changes: List<String>): String =
    MessageDigest.getInstance("SHA-256").digest(changes.joinToString("\n").toByteArray()).joinToString("") { "%02x".format(it) }

  fun parse(text: String): Document {
    require(!text.contains("<!DOCTYPE")) { "The app manifest uses an unsupported XML format." }
    val factory = DocumentBuilderFactory.newInstance()
    factory.isNamespaceAware = true
    val doc = factory.newDocumentBuilder().parse(InputSource(StringReader(text)))
    require(doc.documentElement.tagName == "manifest") { "AndroidManifest.xml is missing its manifest element." }
    return doc
  }

  fun children(parent: Element?, tag: String): List<Element> {
    if (parent == null) return emptyList()
    val out = ArrayList<Element>()
    var node = parent.firstChild
    while (node != null) {
      if (node is Element && node.tagName == tag) out += node
      node = node.nextSibling
    }
    return out
  }

  fun permissions(manifest: Element): Set<String> =
    (children(manifest, "uses-permission") + children(manifest, "uses-permission-sdk-23"))
      .map { it.getAttributeNS(ANDROID, "name") }.filter { it.isNotEmpty() }.toSet()

  private fun components(app: Element?, pkg: String): Map<Pair<String, String>, Element> {
    val out = LinkedHashMap<Pair<String, String>, Element>()
    for (tag in COMPONENTS) for (e in children(app, tag)) {
      val raw = e.getAttributeNS(ANDROID, "name")
      val name = when {
        raw.startsWith(".") -> pkg + raw
        !raw.contains('.') -> "$pkg.$raw"
        else -> raw
      }
      out[tag to name] = e
    }
    return out
  }

  private fun exported(e: Element): Boolean {
    val attr = e.getAttributeNS(ANDROID, "exported")
    if (attr.isNotEmpty()) return attr == "true"
    return e.tagName != "provider" && children(e, "intent-filter").isNotEmpty()
  }

  private fun actions(e: Element): Set<String> =
    children(e, "intent-filter").flatMap { children(it, "action") }.map { it.getAttributeNS(ANDROID, "name") }.filter { it.isNotEmpty() }.toSet()

  private fun queries(manifest: Element): Set<String> =
    children(manifest, "queries").flatMap { q -> children(q, "package") + children(q, "provider") }
      .map { it.getAttributeNS(ANDROID, "name").ifEmpty { it.getAttributeNS(ANDROID, "authorities") } }
      .filter { it.isNotEmpty() }.toSet() +
      children(manifest, "queries").flatMap { q -> children(q, "intent") }.flatMap { children(it, "action") }
        .map { "apps that handle ${actionText(it.getAttributeNS(ANDROID, "name"))}" }

  private val PLAIN = mapOf(
    "android.permission.CAMERA" to "use the camera",
    "android.permission.RECORD_AUDIO" to "use the microphone",
    "android.permission.ACCESS_FINE_LOCATION" to "see your precise location",
    "android.permission.ACCESS_COARSE_LOCATION" to "see your approximate location",
    "android.permission.ACCESS_BACKGROUND_LOCATION" to "see your location while you're not using the app",
    "android.permission.READ_CONTACTS" to "read your contacts",
    "android.permission.WRITE_CONTACTS" to "change your contacts",
    "android.permission.GET_ACCOUNTS" to "see the accounts on this phone",
    "android.permission.READ_SMS" to "read your text messages",
    "android.permission.SEND_SMS" to "send text messages",
    "android.permission.RECEIVE_SMS" to "receive your text messages",
    "android.permission.READ_CALL_LOG" to "read your call history",
    "android.permission.CALL_PHONE" to "make phone calls",
    "android.permission.READ_PHONE_STATE" to "see your phone number and calls",
    "android.permission.READ_CALENDAR" to "read your calendar",
    "android.permission.WRITE_CALENDAR" to "change your calendar",
    "android.permission.INTERNET" to "use the internet",
    "android.permission.POST_NOTIFICATIONS" to "show notifications",
    "android.permission.READ_EXTERNAL_STORAGE" to "read your files and photos",
    "android.permission.WRITE_EXTERNAL_STORAGE" to "change your files and photos",
    "android.permission.MANAGE_EXTERNAL_STORAGE" to "read and change all your files",
    "android.permission.READ_MEDIA_IMAGES" to "see your photos",
    "android.permission.READ_MEDIA_VIDEO" to "see your videos",
    "android.permission.READ_MEDIA_AUDIO" to "see your music and recordings",
    "android.permission.BODY_SENSORS" to "read body sensors such as heart rate",
    "android.permission.ACTIVITY_RECOGNITION" to "see your physical activity",
    "android.permission.BLUETOOTH_CONNECT" to "connect to Bluetooth devices",
    "android.permission.BLUETOOTH_SCAN" to "find Bluetooth devices nearby",
    "android.permission.NEARBY_WIFI_DEVICES" to "find Wi-Fi devices nearby",
    "android.permission.SYSTEM_ALERT_WINDOW" to "draw over other apps",
    "android.permission.REQUEST_INSTALL_PACKAGES" to "install other apps",
    "android.permission.REQUEST_DELETE_PACKAGES" to "ask to uninstall other apps",
    "android.permission.QUERY_ALL_PACKAGES" to "see every app on this phone",
    "android.permission.PACKAGE_USAGE_STATS" to "see which apps you use",
    "android.permission.RECEIVE_BOOT_COMPLETED" to "start when the phone starts",
    "android.permission.FOREGROUND_SERVICE" to "keep running in the background",
    "android.permission.WAKE_LOCK" to "keep the phone awake",
    "android.permission.USE_BIOMETRIC" to "use your fingerprint or face unlock",
    "android.permission.USE_FULL_SCREEN_INTENT" to "show full-screen alerts",
    "android.permission.SCHEDULE_EXACT_ALARM" to "set exact alarms",
    "android.permission.WRITE_SETTINGS" to "change system settings",
    "android.permission.BIND_ACCESSIBILITY_SERVICE" to "act as an accessibility service",
    "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" to "read all your notifications",
    "com.android.vending.CHECK_LICENSE" to "check its Google Play licence",
  )

  fun permissionText(name: String): String = PLAIN[name]?.let { "$it ($name)" } ?: name

  private fun actionText(action: String): String = when (action) {
    "android.intent.action.BOOT_COMPLETED" -> "the phone starting up"
    "android.intent.action.VIEW" -> "links and files other apps open"
    "android.intent.action.SEND", "android.intent.action.SEND_MULTIPLE" -> "things shared from other apps"
    "android.provider.Telephony.SMS_RECEIVED" -> "incoming text messages"
    "android.intent.action.PACKAGE_ADDED", "android.intent.action.PACKAGE_REMOVED" -> "apps being installed or removed"
    else -> action
  }
}
