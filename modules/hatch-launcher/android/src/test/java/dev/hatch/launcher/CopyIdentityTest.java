package dev.hatch.launcher;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** CopyIdentity on a decoded tree shaped like AntennaPod's (authority from a string resource). */
public class CopyIdentityTest {
  @Rule public TemporaryFolder tmp = new TemporaryFolder();

  private static final String ORIGINAL = "org.example.app";
  private static final String COPY = "dev.hatch.copy.c0123456789abcdef0123456789abcdef";

  private File tree;

  private void write(String rel, String text) throws Exception {
    File f = new File(tree, rel);
    f.getParentFile().mkdirs();
    Files.write(f.toPath(), text.getBytes(StandardCharsets.UTF_8));
  }

  private String read(String rel) throws Exception {
    return new String(Files.readAllBytes(new File(tree, rel).toPath()), StandardCharsets.UTF_8);
  }

  private void fixture() throws Exception {
    tree = tmp.newFolder("tree");
    // As ApkCopyProject.setCopyIdentity leaves it before CopyIdentity: only the package changed.
    write("AndroidManifest.xml",
        "<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\" package=\"" + COPY + "\">\n"
        + "  <queries><provider android:name=\"x.Y\" android:authorities=\"androidx.car.app.connection\"/></queries>\n"
        + "  <permission android:name=\"org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION\" android:protectionLevel=\"signature\"/>\n"
        + "  <permission android:name=\"org.example.PUSH\" android:protectionLevel=\"signature\"/>\n"
        + "  <permission-group android:name=\"org.example.app.group\"/>\n"
        + "  <uses-permission android:name=\"org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION\"/>\n"
        + "  <uses-permission android:name=\"org.example.PUSH\"/>\n"
        + "  <uses-permission android:name=\"android.permission.INTERNET\"/>\n"
        + "  <application android:name=\"org.example.app.App\">\n"
        + "    <provider android:name=\"androidx.core.content.FileProvider\" android:authorities=\"@string/provider_authority\"/>\n"
        + "    <provider android:name=\"androidx.startup.InitializationProvider\" android:authorities=\"org.example.app.androidx-startup\"/>\n"
        + "    <provider android:name=\"org.example.app.Files\" android:authorities=\"org.example.files;org.example.app.more\"/>\n"
        + "    <receiver android:name=\"org.example.app.Push\" android:permission=\"org.example.PUSH\"/>\n"
        + "    <service android:name=\"org.example.app.Auth\">\n"
        + "      <meta-data android:name=\"android.accounts.AccountAuthenticator\" android:resource=\"@xml/authenticator\"/>\n"
        + "    </service>\n"
        + "    <service android:name=\"org.example.app.Sync\">\n"
        + "      <meta-data android:name=\"android.content.SyncAdapter\" android:resource=\"@xml/syncadapter\"/>\n"
        + "    </service>\n"
        + "    <activity android:name=\"org.example.files\"/>\n"
        + "  </application>\n"
        + "</manifest>\n");
    write("resources/package_1/res/values/strings.xml",
        "<resources>\n  <string name=\"app_name\">Example</string>\n"
        + "  <string name=\"provider_authority\">org.example.app.provider</string>\n"
        + "  <string name=\"account_type\">org.example.app.account</string>\n</resources>\n");
    write("resources/package_1/res/values-de/strings.xml",
        "<resources>\n  <string name=\"provider_authority\">org.example.app.provider</string>\n</resources>\n");
    write("resources/package_1/res/xml/authenticator.xml",
        "<account-authenticator xmlns:android=\"http://schemas.android.com/apk/res/android\" android:accountType=\"@string/account_type\"/>\n");
    write("resources/package_1/res/xml/syncadapter.xml",
        "<sync-adapter xmlns:android=\"http://schemas.android.com/apk/res/android\" android:contentAuthority=\"org.example.app.provider\" android:accountType=\"org.example.app.account\"/>\n");
    write("smali/classes/org/example/app/Files.smali",
        ".class public Lorg/example/app/Files;\n    const-string v0, \"org.example.files\"\n    const-string v1, \"org.example.app\"\n"
        + "    const-string/jumbo v2, \"org.example.app.provider\"\n    const-string v3, \"org.example.files.not\"\n");
  }

  @Test public void everyUniqueNameBecomesTheCopys() throws Exception {
    fixture();
    List<File> touched = new ArrayList<>();
    Map<String, String> map = CopyIdentity.apply(tree, ORIGINAL, COPY, true, touched::add);

    assertEquals(COPY + ".provider", map.get("org.example.app.provider"));
    assertEquals(COPY + ".org.example.files", map.get("org.example.files"));
    String manifest = read("AndroidManifest.xml");
    // The authority stays a reference: the resource behind it changes, in every locale.
    assertTrue(manifest.contains("android:authorities=\"@string/provider_authority\""));
    assertTrue(read("resources/package_1/res/values/strings.xml").contains(">" + COPY + ".provider<"));
    assertTrue(read("resources/package_1/res/values-de/strings.xml").contains(">" + COPY + ".provider<"));
    assertTrue(read("resources/package_1/res/values/strings.xml").contains(">" + COPY + ".account<"));
    assertTrue(read("resources/package_1/res/values/strings.xml").contains(">Example<"));
    assertTrue(manifest.contains(COPY + ".androidx-startup"));
    assertTrue(manifest.contains(COPY + ".org.example.files;" + COPY + ".more"));
    assertTrue(manifest.contains(COPY + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"));
    assertTrue(manifest.contains("android:permission=\"" + COPY + ".org.example.PUSH\""));
    assertTrue(manifest.contains(COPY + ".group"));
    assertFalse(manifest.contains("\"org.example.PUSH\""));
    // Other apps' names and class names stay.
    assertTrue(manifest.contains("androidx.car.app.connection"));
    assertTrue(manifest.contains("android.permission.INTERNET"));
    assertTrue(manifest.contains("<activity android:name=\"org.example.files\""));
    // Sync adapter and code follow.
    String sync = read("resources/package_1/res/xml/syncadapter.xml");
    assertTrue(sync.contains("contentAuthority=\"" + COPY + ".provider\""));
    assertTrue(sync.contains("accountType=\"" + COPY + ".account\""));
    String code = read("smali/classes/org/example/app/Files.smali");
    assertTrue(code.contains("const-string v0, \"" + COPY + ".org.example.files\""));
    assertTrue(code.contains("const-string v1, \"org.example.app\""));
    assertTrue(code.contains("const-string/jumbo v2, \"" + COPY + ".provider\""));
    assertTrue(code.contains("\"org.example.files.not\""));
    assertTrue(touched.contains(new File(tree, "AndroidManifest.xml")));

    // The pre-install check: nothing of the original's is left.
    CopyIdentity.Names names = CopyIdentity.declared(tree);
    assertTrue(names.authorities.contains(COPY + ".provider"));
    assertEquals(Arrays.asList(COPY + ".account"), new ArrayList<>(names.accountTypes));
    assertEquals(new ArrayList<String>(), CopyIdentity.stillOriginal(names, ORIGINAL));

    // Again (every build runs it): nothing changes.
    List<File> again = new ArrayList<>();
    assertTrue(CopyIdentity.apply(tree, ORIGINAL, COPY, true, again::add).isEmpty());
    assertTrue(again.isEmpty());
  }

  @Test public void checkListsWhatStillBelongsToTheOriginal() throws Exception {
    fixture();
    CopyIdentity.Names names = CopyIdentity.declared(tree);
    List<String> left = CopyIdentity.stillOriginal(names, ORIGINAL);
    assertTrue(left.contains("org.example.app.provider"));
    assertTrue(left.contains("org.example.app.androidx-startup"));
    assertTrue(left.contains("org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"));
    assertTrue(left.contains("org.example.app.account"));
  }

  @Test public void renameRule() {
    assertEquals(COPY, CopyIdentity.rename(ORIGINAL, ORIGINAL, COPY));
    assertEquals(COPY + ".x", CopyIdentity.rename("org.example.app.x", ORIGINAL, COPY));
    assertEquals(COPY + ".org.example.appx", CopyIdentity.rename("org.example.appx", ORIGINAL, COPY));
    assertEquals(null, CopyIdentity.rename(COPY + ".askhatch", ORIGINAL, COPY));
  }
}
