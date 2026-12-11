package dev.hatch.launcher;

import com.reandroid.apkeditor.Main;
import com.reandroid.apkeditor.compile.BuildOptions;
import java.io.File;
import java.io.IOException;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/** The APK toolchain (APKEditor). Runs in the :apkcopy process (ApkCopyService); also runs on the JVM. */
final class ApkCopyProject {
  private static final String ANDROID = "http://schemas.android.com/apk/res/android";

  private ApkCopyProject() {}

  static void checkArchive(File apk) throws IOException {
    try (ZipFile archive = new ZipFile(apk)) {
      Set<String> entries = new HashSet<>();
      Enumeration<? extends ZipEntry> all = archive.entries();
      while (all.hasMoreElements()) {
        String name = all.nextElement().getName();
        if (name.startsWith("/") || name.contains("\\") || !entries.add(name)) {
          throw new IOException("The app has an unsupported APK file layout.");
        }
        for (String part : name.split("/")) {
          if (part.isEmpty() || part.equals(".") || part.equals("..")) {
            throw new IOException("The app has an unsupported APK file layout.");
          }
        }
      }
    }
  }

  static void merge(File inputs, File output) throws IOException {
    run("These parts couldn't be combined into one app.", "m", "-i", inputs.getPath(),
        "-o", output.getPath(), "-validate-modules", "-clean-meta");
  }

  /**
   * Smali through "jf" (the smali/baksmali library in the jar), not "internal": decoding
   * AntennaPod 3.13.0 (16 MB) needed about 311 MiB of Java heap with "internal" and about
   * 78 MiB with "jf" (JVM, -XX:+UseSerialGC, smallest -Xmx that worked, 2026-12-11). The
   * copier's heap is 256 MiB on the S23 (the large-heap request is refused), so "internal"
   * could not decode it there. Both give the same 8427 classes after a rebuild.
   */
  static final String DEX_LIB = "jf";

  static void decode(File input, File project) throws IOException {
    run("This app couldn't be opened for editing.", "d", "-i", input.getPath(),
        "-o", project.getPath(), "-t", "xml", "-dex-lib", DEX_LIB, "-load-dex", "1");
  }

  static void build(File project, File apk, String copyId) throws Exception {
    Element manifest = readManifest(project).getDocumentElement();
    if (!copyId.equals(manifest.getAttribute("package"))) {
      throw new IOException("Set the package in AndroidManifest.xml back to " + copyId + ".");
    }
    rejectSharedUser(manifest);
    // Small Android ZIP writer aligns resources. Compressed native libraries are extracted on
    // install, so the APK does not need page-aligned .so entries on 16 KB devices.
    BuildOptions options = new BuildOptions();
    options.inputFile = project;
    options.outputFile = apk;
    options.type = "xml";
    options.dexLib = DEX_LIB;
    options.noCache = true;
    options.extractNativeLibs = "true";
    try {
      options.validate();
      options.runCommand();
    } catch (OutOfMemoryError e) {
      throw memoryError(e);
    } catch (Exception e) {
      String detail = e.getMessage();
      if (detail == null || detail.isEmpty()) throw new IOException("Couldn't build the copy.", e);
      detail = detail.replace(project.getPath() + File.separator, "");
      throw new IOException("Couldn't build the copy: " + detail.substring(0, Math.min(detail.length(), 1500)), e);
    }
  }

  static void setCopyIdentity(File project, String original, String copyId) throws Exception {
    Document xml = readManifest(project);
    Element manifest = xml.getDocumentElement();
    if (!original.equals(manifest.getAttribute("package"))) {
      throw new IOException("The app's package name couldn't be read.");
    }
    rejectSharedUser(manifest);
    manifest.setAttribute("package", copyId);
    rewriteReceiverPermission(manifest, original, copyId);
    rewriteComponents(manifest, original, copyId);
    // The label stays the original's: the copy stands in for the original (CopyCatalog).
    Files.write(new File(project, "AndroidManifest.xml").toPath(), write(xml).getBytes(StandardCharsets.UTF_8));
  }

  static String write(Document xml) throws Exception {
    java.io.StringWriter out = new java.io.StringWriter();
    TransformerFactory.newInstance().newTransformer().transform(new DOMSource(xml), new StreamResult(out));
    return out.toString();
  }

  private static void rewriteReceiverPermission(Element manifest, String original, String copyId) {
    // AndroidX derives this private permission from Context.getPackageName().
    // Keep its signature protection and scope the declaration and lookup to this copy.
    String suffix = ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION";
    String oldName = original + suffix;
    NodeList declarations = manifest.getElementsByTagName("permission");
    boolean ownsPermission = false;
    for (int i = 0; i < declarations.getLength(); i++) {
      Element declaration = (Element) declarations.item(i);
      if (declaration.getParentNode() == manifest && oldName.equals(declaration.getAttributeNS(ANDROID, "name"))) {
        ownsPermission = true;
        break;
      }
    }
    if (!ownsPermission) return;
    for (Node node = manifest.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (!(node instanceof Element)) continue;
      Element element = (Element) node;
      String tag = element.getTagName();
      if ((tag.equals("permission") || tag.equals("uses-permission") || tag.equals("uses-permission-sdk-23")) &&
          oldName.equals(element.getAttributeNS(ANDROID, "name"))) {
        setAndroid(element, "name", copyId + suffix);
      }
    }
  }

  private static void rewriteComponents(Element parent, String original, String copyId) {
    for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (!(node instanceof Element)) continue;
      Element element = (Element) node;
      switch (element.getTagName()) {
        case "application":
          qualify(element, original, "name", "backupAgent", "manageSpaceActivity",
              "appComponentFactory", "zygotePreloadName");
          rewriteComponents(element, original, copyId);
          break;
        case "activity":
          qualify(element, original, "name", "parentActivityName");
          break;
        case "activity-alias":
          qualify(element, original, "name", "targetActivity");
          break;
        case "provider":
          qualify(element, original, "name");
          rewriteAuthorities(element, original, copyId);
          break;
        case "service":
        case "receiver":
        case "instrumentation":
          qualify(element, original, "name");
          if (original.equals(element.getAttributeNS(ANDROID, "targetPackage"))) {
            setAndroid(element, "targetPackage", copyId);
          }
          break;
        default:
          break;
      }
    }
  }

  private static void qualify(Element element, String original, String... attributes) {
    for (String attr : attributes) {
      String value = element.getAttributeNS(ANDROID, attr);
      if (value.isEmpty() || value.startsWith("@")) continue;
      if (value.startsWith(".")) {
        setAndroid(element, attr, original + value);
      } else if (!value.contains(".")) {
        setAndroid(element, attr, original + "." + value);
      }
    }
  }

  private static void rewriteAuthorities(Element provider, String original, String copyId) {
    if (!provider.hasAttributeNS(ANDROID, "authorities")) return;
    String[] values = provider.getAttributeNS(ANDROID, "authorities").split(";", -1);
    for (int i = 0; i < values.length; i++) {
      if (values[i].equals(original) || values[i].startsWith(original + ".")) {
        values[i] = copyId + values[i].substring(original.length());
      }
    }
    setAndroid(provider, "authorities", String.join(";", values));
  }

  private static void setAndroid(Element element, String attr, String value) {
    element.setAttributeNS(ANDROID, "android:" + attr, value);
  }

  private static void rejectSharedUser(Element manifest) throws IOException {
    if (manifest.hasAttributeNS(ANDROID, "sharedUserId")) {
      throw new IOException("Apps that share an Android user ID can't be copied.");
    }
  }

  private static Document readManifest(File project) throws Exception {
    File manifest = new File(project, "AndroidManifest.xml");
    if (manifest.length() > 2 * 1024 * 1024) throw new IOException("The app manifest is too large.");
    String text = new String(Files.readAllBytes(manifest.toPath()), StandardCharsets.UTF_8);
    if (text.contains("<!DOCTYPE")) throw new IOException("The app manifest uses an unsupported XML format.");
    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
    factory.setNamespaceAware(true);
    Document xml = factory.newDocumentBuilder().parse(new InputSource(new StringReader(text)));
    if (!"manifest".equals(xml.getDocumentElement().getTagName())) {
      throw new IOException("AndroidManifest.xml is missing its manifest element.");
    }
    return xml;
  }

  private static void run(String failure, String... args) throws IOException {
    try {
      if (Main.execute(args) != 0) throw new IOException(failure);
    } catch (OutOfMemoryError e) {
      throw memoryError(e);
    }
  }

  private static IOException memoryError(OutOfMemoryError cause) {
    return new IOException("This app needs more memory than this phone can provide for copying.", cause);
  }
}
