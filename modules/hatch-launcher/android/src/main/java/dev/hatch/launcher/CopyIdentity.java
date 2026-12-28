package dev.hatch.launcher;

import java.io.File;
import java.io.IOException;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;

/**
 * The names Android lets only one package on the phone have, made the copy's own.
 * Two apps can't both declare a provider authority, a permission, a permission
 * group or an account type: the copy would fail to install
 * (INSTALL_FAILED_CONFLICTING_PROVIDER, phone test 2026-12-11: AntennaPod's
 * authority is a string resource) or its account would be ignored.
 *
 * Every such name the copy declares, written in the manifest or in a string
 * resource it points at, gets a new name under the copy's package:
 *   original.rest -> copyId.rest       anything else -> copyId.anything
 * and every place that names it is changed with it: manifest attributes, string
 * resources (all values* folders), attributes in res/xml (sync adapters,
 * searchable) and, when [code] is set, const-string literals in smali (a
 * ${applicationId}-derived value the build baked into the code).
 * Running it again changes nothing. Pure JVM code: unit tested in CopyIdentityTest.
 */
final class CopyIdentity {
  private static final String ANDROID = "http://schemas.android.com/apk/res/android";
  private static final String AUTHENTICATOR = "android.accounts.AccountAuthenticator";

  private CopyIdentity() {}

  /** Names the copy declares that only one package may have. */
  static final class Names {
    final Set<String> authorities = new LinkedHashSet<>();
    final Set<String> permissions = new LinkedHashSet<>();
    final Set<String> permissionGroups = new LinkedHashSet<>();
    final Set<String> accountTypes = new LinkedHashSet<>();

    List<String> all() {
      List<String> out = new ArrayList<>();
      out.addAll(authorities);
      out.addAll(permissions);
      out.addAll(permissionGroups);
      out.addAll(accountTypes);
      return out;
    }
  }

  /** The new name for [old], or null when it is already the copy's. */
  static String rename(String old, String original, String copyId) {
    if (old.isEmpty() || old.equals(copyId) || old.startsWith(copyId + ".")) return null;
    if (old.equals(original) || old.startsWith(original + ".")) return copyId + old.substring(original.length());
    return copyId + "." + old;
  }

  /**
   * Renames every unique name in [tree] (its manifest already says copyId). [beforeWrite]
   * hears each file before it is changed (the build's journal). Returns old -> new.
   */
  static Map<String, String> apply(File tree, String original, String copyId, boolean code, Consumer<File> beforeWrite) throws Exception {
    File manifestFile = new File(tree, "AndroidManifest.xml");
    Document xml = parse(read(manifestFile));
    Resources res = new Resources(tree);
    Names names = declared(xml.getDocumentElement(), res);
    Map<String, String> map = new LinkedHashMap<>();
    for (String old : names.all()) {
      String renamed = rename(old, original, copyId);
      if (renamed != null) map.put(old, renamed);
    }
    if (map.isEmpty()) return map;

    if (rewriteManifest(xml.getDocumentElement(), map)) {
      beforeWrite.accept(manifestFile);
      Files.write(manifestFile.toPath(), ApkCopyProject.write(xml).getBytes(StandardCharsets.UTF_8));
    }
    for (File file : res.valuesFiles()) {
      rewriteText(file, map, old -> Pattern.compile("(<string\\b[^>]*>)\\s*" + Pattern.quote(old) + "\\s*(</string>)"), beforeWrite);
    }
    for (File file : res.xmlFiles()) {
      rewriteText(file, map, old -> Pattern.compile("(\\b[A-Za-z]+:[A-Za-z]+=\")" + Pattern.quote(old) + "(\")"), beforeWrite);
    }
    if (code) {
      for (File file : smali(tree)) {
        rewriteText(file, map, old -> Pattern.compile("(const-string(?:/jumbo)? [vp][0-9]+, \")" + Pattern.quote(old) + "(\")"), beforeWrite);
      }
    }
    return map;
  }

  /** What [tree] declares now. */
  static Names declared(File tree) throws Exception {
    return declared(parse(read(new File(tree, "AndroidManifest.xml"))).getDocumentElement(), new Resources(tree));
  }

  /**
   * Names in [names] that still belong to [original] (its package or under it): the copy
   * would clash with the original. Empty when the copy is safe to install next to it.
   */
  static List<String> stillOriginal(Names names, String original) {
    List<String> out = new ArrayList<>();
    for (String name : names.all()) {
      if (name.equals(original) || name.startsWith(original + ".")) out.add(name);
    }
    return out;
  }

  // ---- reading -------------------------------------------------------------

  private static Names declared(Element manifest, Resources res) throws IOException {
    Names names = new Names();
    for (Element child : children(manifest)) {
      switch (child.getTagName()) {
        case "permission":
          names.permissions.addAll(res.resolve(android(child, "name")));
          break;
        case "permission-group":
          names.permissionGroups.addAll(res.resolve(android(child, "name")));
          break;
        case "application":
          for (Element component : children(child)) {
            if (component.getTagName().equals("provider")) {
              for (String part : android(component, "authorities").split(";")) {
                names.authorities.addAll(res.resolve(part.trim()));
              }
            }
            if (component.getTagName().equals("service")) {
              for (Element meta : children(component)) {
                if (meta.getTagName().equals("meta-data") && AUTHENTICATOR.equals(android(meta, "name"))) {
                  for (String type : res.attributeIn(android(meta, "resource"), "accountType")) {
                    names.accountTypes.addAll(res.resolve(type));
                  }
                }
              }
            }
          }
          break;
        default:
          break;
      }
    }
    names.authorities.remove("");
    names.permissions.remove("");
    names.permissionGroups.remove("");
    names.accountTypes.remove("");
    return names;
  }

  /** Tags whose android:name is a unique name (or a use of one); every other android:name is a class. */
  private static final Set<String> NAMED = new LinkedHashSet<>(Arrays.asList(
      "permission", "permission-group", "uses-permission", "uses-permission-sdk-23"));

  private static boolean rewriteManifest(Element element, Map<String, String> map) {
    boolean changed = false;
    // Packages the app asks to see (<queries>) are other apps' names: never the copy's.
    if (element.getTagName().equals("queries")) return false;
    NamedNodeMap attrs = element.getAttributes();
    for (int i = 0; i < attrs.getLength(); i++) {
      Node attr = attrs.item(i);
      if (!ANDROID.equals(attr.getNamespaceURI())) continue;
      String local = attr.getLocalName();
      if (local.equals("name") && !NAMED.contains(element.getTagName())) continue;
      String value = attr.getNodeValue();
      String next;
      if (local.equals("authorities")) {
        String[] parts = value.split(";", -1);
        for (int p = 0; p < parts.length; p++) parts[p] = map.getOrDefault(parts[p], parts[p]);
        next = String.join(";", parts);
      } else {
        next = map.getOrDefault(value, value);
      }
      if (!next.equals(value)) {
        attr.setNodeValue(next);
        changed = true;
      }
    }
    for (Element child : children(element)) changed |= rewriteManifest(child, map);
    return changed;
  }

  private interface PatternFor {
    Pattern of(String old);
  }

  private static void rewriteText(File file, Map<String, String> map, PatternFor patterns, Consumer<File> beforeWrite) throws IOException {
    String text = read(file);
    String next = text;
    for (Map.Entry<String, String> e : map.entrySet()) {
      if (!next.contains(e.getKey())) continue;
      next = patterns.of(e.getKey()).matcher(next).replaceAll("$1" + Matcher.quoteReplacement(e.getValue()) + "$2");
    }
    if (next.equals(text)) return;
    beforeWrite.accept(file);
    Files.write(file.toPath(), next.getBytes(StandardCharsets.UTF_8));
  }

  private static List<File> smali(File tree) {
    List<File> out = new ArrayList<>();
    File root = new File(tree, "smali");
    if (!root.isDirectory()) return out;
    List<File> stack = new ArrayList<>(Collections.singletonList(root));
    while (!stack.isEmpty()) {
      File dir = stack.remove(stack.size() - 1);
      File[] list = dir.listFiles();
      if (list == null) continue;
      for (File f : list) {
        if (f.isDirectory()) stack.add(f);
        else if (f.getName().endsWith(".smali")) out.add(f);
      }
    }
    return out;
  }

  /** The decoded resources (APKEditor's layout: resources/package_N/res/<type>[-qualifiers]/). */
  private static final class Resources {
    private final List<File> resDirs = new ArrayList<>();

    Resources(File tree) {
      File[] packages = new File(tree, "resources").listFiles();
      if (packages == null) return;
      Arrays.sort(packages);
      for (File p : packages) {
        File res = new File(p, "res");
        if (res.isDirectory()) resDirs.add(res);
      }
    }

    private List<File> filesIn(String type) {
      List<File> out = new ArrayList<>();
      for (File res : resDirs) {
        File[] dirs = res.listFiles();
        if (dirs == null) continue;
        Arrays.sort(dirs);
        for (File dir : dirs) {
          if (!dir.isDirectory() || !(dir.getName().equals(type) || dir.getName().startsWith(type + "-"))) continue;
          File[] files = dir.listFiles();
          if (files == null) continue;
          Arrays.sort(files);
          for (File f : files) if (f.isFile() && f.getName().endsWith(".xml")) out.add(f);
        }
      }
      return out;
    }

    List<File> valuesFiles() {
      return filesIn("values");
    }

    List<File> xmlFiles() {
      return filesIn("xml");
    }

    /** A literal stays as it is; "@string/x" is every value x has (each qualifier). */
    List<String> resolve(String value) throws IOException {
      if (!value.startsWith("@")) return Collections.singletonList(value);
      if (!value.startsWith("@string/")) return Collections.emptyList();
      String name = value.substring("@string/".length());
      Pattern p = Pattern.compile("<string\\s+name=\"" + Pattern.quote(name) + "\"[^>]*>\\s*([^<]*?)\\s*</string>");
      List<String> out = new ArrayList<>();
      for (File f : valuesFiles()) {
        Matcher m = p.matcher(read(f));
        while (m.find()) if (!out.contains(m.group(1))) out.add(m.group(1));
      }
      return out;
    }

    /** android:[attr] values in the res/xml file a "@xml/name" reference points at. */
    List<String> attributeIn(String reference, String attr) throws IOException {
      List<String> out = new ArrayList<>();
      if (!reference.startsWith("@xml/")) return out;
      String name = reference.substring("@xml/".length()) + ".xml";
      Pattern p = Pattern.compile("\\bandroid:" + Pattern.quote(attr) + "=\"([^\"]*)\"");
      for (File f : xmlFiles()) {
        if (!f.getName().equals(name)) continue;
        Matcher m = p.matcher(read(f));
        while (m.find()) out.add(m.group(1));
      }
      return out;
    }
  }

  // ---- XML -----------------------------------------------------------------

  private static String android(Element element, String attr) {
    return element.getAttributeNS(ANDROID, attr);
  }

  private static List<Element> children(Element parent) {
    List<Element> out = new ArrayList<>();
    for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
      if (n instanceof Element) out.add((Element) n);
    }
    return out;
  }

  private static String read(File file) throws IOException {
    return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
  }

  private static Document parse(String text) throws Exception {
    if (text.contains("<!DOCTYPE")) throw new IOException("The app manifest uses an unsupported XML format.");
    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
    factory.setNamespaceAware(true);
    return factory.newDocumentBuilder().parse(new InputSource(new StringReader(text)));
  }
}
