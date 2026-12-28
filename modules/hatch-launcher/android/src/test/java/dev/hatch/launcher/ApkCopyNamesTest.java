package dev.hatch.launcher;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

import com.reandroid.arsc.chunk.PackageBlock;
import com.reandroid.arsc.chunk.TableBlock;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The decoder names files after an app's resource types, so a type must not be a path out of the project. */
public class ApkCopyNamesTest {
  @Rule public TemporaryFolder tmp = new TemporaryFolder();

  private File apk(String type) throws IOException {
    TableBlock table = new TableBlock();
    PackageBlock pack = table.newPackage(0x7f, "org.example.app");
    pack.getOrCreate("", type, "name").setValueAsString("x");
    table.refresh();
    File apk = tmp.newFile();
    try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(apk))) {
      out.putNextEntry(new ZipEntry("resources.arsc"));
      out.write(table.getBytes());
      out.closeEntry();
    }
    return apk;
  }

  @Test public void ordinaryTypesPass() throws IOException {
    for (String type : new String[] {"string", "^attr-private", "a.b"}) ApkCopyProject.checkResourceNames(apk(type));
  }

  @Test public void aTypeThatIsAPathIsRefused() throws IOException {
    for (String type : new String[] {"../../../files/hatch/x", "a/b", "a\\b"}) {
      try {
        ApkCopyProject.checkResourceNames(apk(type));
      } catch (IOException e) {
        assertEquals("The app has an unsupported APK file layout.", e.getMessage());
        continue;
      }
      fail("not refused: " + type);
    }
  }
}
