# Hatch progress

## Status
- 2026-12-05: repo created. Manager session running agents per SPEC §11.
  Parallel tracks started: Design & Voice, Launcher Research, A1 engineering.
- 2026-12-05: A1 verified on the emulator (runtime loading, separate tasks, worklets, reload, crash
  screen). CI release not yet produced: commits blocked on GPG signing.

## Done
### A1: "It opens and runs apps" (2026-12-05)
- Expo SDK 58.1.1, RN 0.88.1, React 19.3.0, Hermes, New Arch (bridgeless), CNG/prebuild.
  Package dev.hatch, minSdk 29, every dependency pinned exactly, bun.lock committed.
  Full native library list in app/package.json; documented in sdk/NATIVE_LIBS.md.
- §9 permissions and <queries> via app/plugins/withHatch.js.
- Fixed keystore keystore/hatch.jks (alias hatch). Release signing reads keystore/keystore.properties.
  apksigner confirms a local release APK is signed with it
  (SHA-256 C1:B0:36:AC:CE:75:67:ED:10:99:17:05:40:68:E6:30:7F:6E:99:7C:44:66:A2:7A:77:DE:88:D8:B1:43:67:26).
- CI: .github/workflows/build.yml (push to main: prebuild, assembleRelease, upload hatch.apk to the
  rolling `latest` release, versionCode = run number, Gradle + node_modules caches). actionlint passes.
- Runtime: modules/hatch-runtime (Kotlin) + app/src/runtime (JS). One ReactHost; each mini-app is a
  MiniAppActivity in its own document task (documentLaunchMode intoExisting, data hatch://app/<id>).
  Bundles are read natively from /sdcard/Hatch/apps/<id>/dist/app.js and run with `new Function` and a
  host require map. FileObserver reload with 150 ms debounce. Per-app error boundary and crash screen.
  Intent dev.hatch.OPEN / dev.hatch.RELOAD with extra `id`.
- Kit (packages/kit): Screen, AppBar, Button, Card, List/ListItem, TextField, NumberField, Text,
  ThemeProvider (seed prop, Material You from the wallpaper, attention family), useTheme. Tokens copied
  from design/tokens.ts. hatch.app and hatch.device facades.
- Grid screen, hello and tip-splitter in apps-default/, bundled by hatchd/bundler (esbuild + externals,
  reused by A2). Copied to /sdcard/Hatch/apps on first run. MANAGE_EXTERNAL_STORAGE request flow.

### A1 risky parts: results (Android emulator, sdk_gphone64_arm64, release APK)
- Runtime bundle loading: WORKS. Log line `[hatch] open (runtime xlhty5j1): read+eval 337 ms
  (eval 11 ms, 7473 chars)`; Hello rendered with kit, theme and hatch.device.info().
  Bug found and fixed: Hermes compiles `new Function` text without per-iteration let/const bindings in
  loops. esbuild's __copyProps relies on that, so every named import resolved to the last export
  ("Object is not a function"). The bundler now lowers block scoping with Babel.
- Two mini-apps as separate tasks in one shared instance: WORKS. `dumpsys activity recents` showed
  MainActivity and one MiniAppActivity task per app (hello, tip-splitter, probe, anim, crashy), all in one
  pid (3732), and every app log shows the same runtime id (xlhty5j1). The Recents label (app name)
  was set with setTaskDescription but was not checked on screen.
- Reanimated worklets in a runtime-loaded bundle: WORKS. Hello's probe (runOnUI -> scheduleOnRN)
  logged `worklet-probe: ran on the UI thread (1042)` (1042 only when `_WORKLET` is set). A test app
  animated width 100 -> 300 with withTiming; useAnimatedReaction logged 112.8, 137.8, 165.0, 189.4,
  280.6, 287.8, and the final frame measured 788 px = 300 dp. Worklets must be built in release mode
  (Babel envName production); the dev output references `global`.
- FileObserver reload: WORKS for writes through the FUSE mount (adb shell write + mv, adb push to an
  open app). The log shows `reload (runtime xlhty5j1): read+eval 56 ms`. When a reload read a
  half-written file, the error was logged and the old bundle stayed on screen.
- Error boundary: WORKS for render errors (Hello showed "Hello hit a snag", Try again / Close, copy
  from COPY.md). Errors thrown in event handlers were not tested: the emulator became unusable first.

## Needs measuring on the S23
- Open time per app (emulator read+eval was 56 to 2048 ms under heavy host load; not meaningful).
- Memory per MiniAppActivity instance (SPEC §6).
- The S23 was not connected to adb during A1.

## Next
- Finish A1: get the staged fixes committed and pushed (blocked on GPG/SSH agent), then green CI and
  hatch.apk on the `latest` release.
- A2 (hatchd) reuses hatchd/bundler/bundle.mjs and externals.json.

## Known issues
- Release APK is about 115 MB: R8 is off (it removed WorkManager's WorkDatabase_Impl constructor and
  the app crashed at start). A keep-rules pass can bring R8 back later.
- The GitHub runner for private repos has about 7.7 GB RAM; the Gradle build was OOM-killed (exit 143).
  The workflow adds 12 GB swap and a 3 GB heap. Not yet proven in CI.
- Local emulator runs were unstable when the host was short of memory (FUSE "Transport endpoint is
  not connected", ANR dialogs while system load was 40 to 70). These came from the host, not Hatch, but this
  needs a check on the S23.
- Local Gradle builds need JAVA_HOME set to Android Studio's JBR; the zerobrew JDK lacks harfbuzz and
  lintVitalAnalyzeRelease crashes.
- hatch.app.ask and most hatch.* modules other than app/device throw "not available yet".
- Errors are attributed to an app only by the `//# sourceURL=hatch-app/<id>/app.js` marker in the stack.

## Decisions not in the spec
- Repo is private (owner, 2026-12-05). APK download on the phone needs a GitHub login in Chrome.
- Owner tests after each step; manager continues after 30 min without reply (SPEC §11).
- A1: arm64-v8a only (reactNativeArchitectures).
- A1: no R8 / resource shrinking in release (see known issues).
- A1: default app bundles are built in CI (bun run bundle:defaults) and packed into assets; dist/ is not
  committed. They are copied to /sdcard only when the app folder is missing.
- A1: Material You seed = system accent1_600, regenerated with SchemeTonalSpot (material-color-utilities),
  so kit colours match the tokens' roles. Falls back to tokens.seed.
- A1: the loader passes globalThis in as `global` (RN 0.88 Hermes has no `global`).
- A1: the bundler builds worklets in release mode and lowers let/const with Babel (see risky parts).
- A1: hatch.app.onMessage added next to broadcast.
- A1: CI ignores pushes that only touch design/**, site/** or *.md (design pushes kept cancelling builds).
- A1: the notification listener and the HOME activity are left for A4; apps.list() there must
  return category and suspended state.
- A1: uses-feature bluetooth_le required=true comes from react-native-ble-plx's plugin.
- Claude CLI login (checked before A2): Pro, Max, Ultra, Team and Enterprise plans can sign in with
  claude.ai; Free is not listed. The login has a "Paste code here if prompted" fallback.
  `claude setup-token` makes a one-year OAuth token (CLAUDE_CODE_OAUTH_TOKEN) and needs one of those
  plans. `claude auth login --console` is API billing. Source:
  https://code.claude.com/docs/en/authentication. Local CLI 2.1.337 has --session-id, --resume and
  --input-format stream-json.
