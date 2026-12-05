"""Measures raw and deflate (zlib level 6, what an APK zip uses for compressed entries)
sizes of each component in the probe APK's lib dir. Usage: python3 -I sizes.py <lib-dir>"""
import os, sys, zlib
d = sys.argv[1]
groups = {
  "claude (musl)": ["libclaudemusl.so"],
  "claude (glibc, not viable)": ["libclaude.so"],
  "route used: patched musl loader": ["libclaudeexe.so"],
  "alt: stock musl loader + launcher + shim": ["libldmusl.so", "libclaudelaunch.so", "libexeshim.so"],
  "glibc loader + libs (not viable)": [f for f in os.listdir(d) if f.startswith("libg_")],
  "esbuild": ["libesbuild.so"],
  "node (Termux) + libs": ["libtnode.so", "libz.so.1.so", "libcares.so", "libsqlite3.so", "libcrypto.so.3.so",
      "libssl.so.3.so", "libicui18n.so.79.so", "libicuuc.so.79.so", "libicudata.so.79.so", "libc++_shared.so"],
  "bun (official android build)": ["libbun.so"],
  "git (Termux) + own libs": ["libtgit.so", "libpcre2-8.so", "libiconv.so"],
  "bash (Termux) + own libs": ["libtbash.so", "libandroid-support.so", "libreadline.so.8.so", "libncursesw.so.6.so"],
  "rg (Termux, optional)": ["libtrg.so"],
}
tot = {}
print(f"{'component':36} {'raw bytes':>12} {'deflate-6 bytes':>16}")
for g, fs in groups.items():
    raw = comp = 0
    for f in fs:
        if not os.path.exists(os.path.join(d, f)): continue
        b = open(os.path.join(d, f), "rb").read()
        raw += len(b); comp += len(zlib.compress(b, 6))
    tot[g] = (raw, comp)
    print(f"{g:36} {raw:12d} {comp:16d}")
