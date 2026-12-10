package dev.hatch.launcher

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ManifestDiffTest {
  private val pkg = "dev.hatch.copy.c0123456789abcdef0123456789abcdef"

  private fun manifest(top: String = "", app: String = "", appAttrs: String = "", rootAttrs: String = "") = """
    <manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$pkg" $rootAttrs>
      <uses-permission android:name="android.permission.INTERNET"/>
      $top
      <application android:label="Podcasts" $appAttrs>
        <activity android:name="org.example.Main" android:exported="true">
          <intent-filter><action android:name="android.intent.action.MAIN"/></intent-filter>
        </activity>
        <service android:name="org.example.Sync" android:exported="false"/>
        <provider android:name="org.example.Files" android:authorities="$pkg.files" android:exported="false"/>
        $app
      </application>
    </manifest>
  """.trimIndent()

  @Test fun unchangedManifestNeedsNothing() {
    assertEquals(emptyList<String>(), ManifestDiff.changes(manifest(), manifest()))
  }

  @Test fun newPermissionsAreListedInPlainWords() {
    val after = manifest(top = """<uses-permission android:name="android.permission.CAMERA"/><uses-permission android:name="org.example.CUSTOM"/>""")
    assertEquals(
      listOf("New permission: use the camera (android.permission.CAMERA)", "New permission: org.example.CUSTOM"),
      ManifestDiff.changes(manifest(), after),
    )
  }

  @Test fun newAndNewlyExportedComponentsAreListed() {
    val after = manifest(app = """
      <receiver android:name="org.example.Boot"><intent-filter><action android:name="android.intent.action.BOOT_COMPLETED"/></intent-filter></receiver>
      <provider android:name="org.example.Shared" android:authorities="$pkg.shared" android:exported="true"/>
      <service android:name=".Helper"/>
    """).replace("""<service android:name="org.example.Sync" android:exported="false"/>""",
      """<service android:name="org.example.Sync" android:exported="true"/>""")
    val changes = ManifestDiff.changes(manifest(), after)
    assertTrue(changes.toString(), "New receiver of system events Boot, which other apps can open" in changes)
    assertTrue(changes.toString(), "Boot responds to the phone starting up" in changes)
    assertTrue(changes.toString(), "New data provider Shared, which other apps can open" in changes)
    assertTrue(changes.toString(), "New background service Helper" in changes)
    assertTrue(changes.toString(), "Sync can now be opened by other apps" in changes)
  }

  @Test fun sharedUserIdLooserSettingsAndQueriesAreListed() {
    val after = manifest(
      rootAttrs = """android:sharedUserId="org.example.shared"""",
      appAttrs = """android:debuggable="true" android:usesCleartextTraffic="true"""",
      top = """<queries><package android:name="org.example.bank"/></queries>""",
    )
    assertEquals(
      listOf(
        "Shares its data with other apps that use the ID org.example.shared",
        "Lets a computer debug the app and read its data",
        "Allows unencrypted internet connections",
        "Can now see org.example.bank on this phone",
      ),
      ManifestDiff.changes(manifest(), after),
    )
  }

  @Test fun hatchsOwnHookIsNotAChange() {
    val hooked = ApkCopyHook.inject(manifest(), pkg)
    assertEquals(emptyList<String>(), ManifestDiff.changes(manifest(), hooked))
    assertEquals(emptyList<String>(), ManifestDiff.changes(hooked, manifest()))
  }

  @Test fun theFingerprintFollowsTheList() {
    val a = ManifestDiff.fingerprint(listOf("New permission: x"))
    assertEquals(a, ManifestDiff.fingerprint(listOf("New permission: x")))
    assertNotEquals(a, ManifestDiff.fingerprint(listOf("New permission: y")))
  }
}
