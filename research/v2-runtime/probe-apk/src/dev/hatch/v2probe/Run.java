package dev.hatch.v2probe;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Map;

/**
 * Runs one shell command from a real app process (untrusted_app SELinux domain,
 * app seccomp filter, app uid), the same context Hatch would run its engine in.
 * am start -n dev.hatch.v2probe/.Run --es cmd '...' --es tag t1
 * Output goes to files/<tag>.out, then files/<tag>.done holds the exit code.
 * The command sees NLD (nativeLibraryDir), HOME and TMPDIR (inside app storage).
 */
public class Run extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    final String cmd = getIntent().getStringExtra("cmd");
    final String tag = getIntent().getStringExtra("tag") == null ? "run" : getIntent().getStringExtra("tag");
    final File files = getFilesDir();
    final String nld = getApplicationInfo().nativeLibraryDir;
    new Thread(() -> {
      File out = new File(files, tag + ".out");
      int code = -1;
      try (FileOutputStream os = new FileOutputStream(out)) {
        File home = new File(files, "home"); home.mkdirs();
        File tmp = new File(getCacheDir(), "tmp"); tmp.mkdirs();
        ProcessBuilder pb = new ProcessBuilder("/system/bin/sh", "-c", cmd);
        Map<String, String> env = pb.environment();
        env.put("NLD", nld);
        env.put("HOME", home.getAbsolutePath());
        env.put("TMPDIR", tmp.getAbsolutePath());
        env.put("FILES", files.getAbsolutePath());
        pb.directory(home);
        pb.redirectErrorStream(true);
        Process p = pb.start();
        p.getOutputStream().close();
        InputStream in = p.getInputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) { os.write(buf, 0, n); os.flush(); }
        code = p.waitFor();
      } catch (Exception e) {
        Log.e("v2probe", "run failed", e);
      }
      try (FileOutputStream d = new FileOutputStream(new File(files, tag + ".done"))) {
        d.write(String.valueOf(code).getBytes());
      } catch (Exception e) { Log.e("v2probe", "done failed", e); }
      Log.i("v2probe", tag + " exit " + code);
    }).start();
  }
}
