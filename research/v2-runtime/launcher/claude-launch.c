// libclaudelaunch.so: a tiny bionic executable that lives in nativeLibraryDir and runs
// the musl claude binary through the bundled musl loader. A symlink named "claude" in
// app storage points here, so other processes can spawn "claude" by name (scripts in
// app storage cannot be exec'd on targetSdk 29+). It also preloads libexeshim.so.
#include <libgen.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv) {
  char self[PATH_MAX], dir[PATH_MAX], ld[PATH_MAX], bin[PATH_MAX], shim[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", self, sizeof self - 1);
  if (n < 0) { perror("readlink"); return 127; }
  self[n] = 0;
  strcpy(dir, dirname(self));
  snprintf(ld, sizeof ld, "%s/libldmusl.so", dir);
  // HATCH_CLAUDE_BIN points at a claude binary downloaded into app storage. The loader
  // may map it (mmap PROT_EXEC of app_data_file is allowed); only execve of it is not.
  const char *dl = getenv("HATCH_CLAUDE_BIN");
  if (dl && *dl) snprintf(bin, sizeof bin, "%s", dl);
  else snprintf(bin, sizeof bin, "%s/libclaudemusl.so", dir);
  snprintf(shim, sizeof shim, "%s/libexeshim.so", dir);
  // ld.so --preload <shim> --argv0 <our argv[0]> <claude> <args...>
  // --argv0 keeps the caller's argv[0], so ARGV0=ugrep style multi-call still works.
  char **args = calloc(argc + 6, sizeof *args);
  int k = 0;
  args[k++] = ld; args[k++] = "--preload"; args[k++] = shim;
  args[k++] = "--argv0"; args[k++] = argv[0]; args[k++] = bin;
  for (int i = 1; i < argc; i++) args[k++] = argv[i];
  execv(ld, args);
  perror("execv");
  return 127;
}
