// libexeshim.so: preloaded into the musl claude process by the launcher (musl ld.so
// --preload). When claude runs through an explicit loader, the kernel's /proc/self/exe
// is the loader, so Bun's process.execPath would be libldmusl.so. Claude Code re-runs
// process.execPath to provide grep/find (ARGV0=ugrep, ARGV0=bfs) inside its Bash tool,
// which then fails. This shim rewrites readlink("/proc/self/exe") to the launcher
// (libclaudelaunch.so in the same nativeLibraryDir), which re-enters claude correctly.
// Freestanding: no libc headers, raw syscalls, errno via musl's __errno_location.
typedef unsigned long size_t;
typedef long ssize_t;
extern int *__errno_location(void);

static long sys_readlinkat(long fd, const char *p, char *b, size_t n) {
  register long x8 __asm__("x8") = 78; /* __NR_readlinkat on aarch64 */
  register long x0 __asm__("x0") = fd;
  register long x1 __asm__("x1") = (long)p;
  register long x2 __asm__("x2") = (long)b;
  register long x3 __asm__("x3") = (long)n;
  __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3) : "memory");
  return x0;
}

static int is_self_exe(const char *p) {
  const char *s = "/proc/self/exe";
  while (*s && *p == *s) { p++; s++; }
  return *s == 0 && *p == 0;
}

ssize_t readlinkat(int fd, const char *p, char *b, size_t n) {
  long r = sys_readlinkat(fd, p, b, n);
  if (r < 0) { *__errno_location() = (int)-r; return -1; }
  if (is_self_exe(p)) {
    static const char want[] = "libclaudelaunch.so";
    long slash = -1;
    for (long i = 0; i < r; i++) if (b[i] == '/') slash = i;
    if (slash >= 0 && (size_t)(slash + 1 + sizeof want - 1) <= n) {
      for (size_t i = 0; i < sizeof want - 1; i++) b[slash + 1 + i] = want[i];
      r = slash + 1 + (long)(sizeof want - 1);
    }
  }
  return r;
}

ssize_t readlink(const char *p, char *b, size_t n) { return readlinkat(-100 /* AT_FDCWD */, p, b, n); }
