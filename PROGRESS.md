# Hatch progress

## Status
- 2026-12-05: repo created. Manager session running agents per SPEC §11.
  Parallel tracks started: Design & Voice, Launcher Research, A1 engineering.
- 2026-12-05: A1 verified on the emulator (runtime loading, separate tasks, worklets, reload, crash
  screen). CI release not yet produced: commits blocked on GPG signing.

- 2026-12-05: A1 accepted by the owner on the S23 (A1 release installed 2026-12-05): Hatch opens,
  Hello and Tip Splitter work, and they show as separate, correctly named cards in Recents
  (setTaskDescription works on device). Hello's animation is smooth and apps open quickly from
  the grid. That is a subjective report: no measured ms or MB yet (adb measurement still needed).
  The Recents cards showed Hatch's own icon, not the app's. Addressed in A2 (see below).
- 2026-12-05: A2 started. The owner did not reply within 30 minutes of the A1 link, so work
  continued (SPEC §11).
- 2026-12-05: website (SPEC §14) written: site/index.html (explainer, light/dark, animated bar wave)
  and site/card.html (mempoolsurfer.com card). Status line: early, step A2. Home reshaping and
  phone-to-phone are marked "coming". Not deployed: Caddy, copying and adding the card are the owner's.

- 2026-12-05: website files added (SPEC §14): site/index.html (explainer for hatch.mempoolsurfer.com,
  status line: early, step A2) and site/card.html (card for the mempoolsurfer.com landing page).
  Not deployed: Caddy config, copying the files and adding the card are the owner's job.

## Done
### A2: "Ask for an app" (2026-12-05)
- **hatchd** (hatchd/src, Node, ws 8.23.1). Protocol header in index.mjs:
  - Connects on ws://127.0.0.1:7457. Hello token auth against /sdcard/Hatch/.token (timingSafeEqual;
    close 4001 on failure).
  - Messages: prompt, cancel, history, restore, chat, newConversation, login, loginCode, open, close,
    rendered, ping, status.
  - One turn at a time per app (a promise queue). At most 2 apps work at once ("Two apps are being
    made. Yours is next.").
  - Git repo at apps/ (core.fileMode false, safe.directory=*, .hatch/ dist/ node_modules/ ignored).
    One commit per turn, with the prompt as the message.
  - Classification: rules first, then Haiku with --json-schema. When unsure, it sends `choose` with
    two options. Slug ids are picked and a placeholder app.json is written before Claude runs.
  - Bundling: live while Claude edits, and in watch mode while an app is open. A smoke check
    evaluates the bundle in node:vm before it is written, so a failed bundle never replaces a
    working one.
  - Auto-fix: one per turn, on a bundle error or a render error reported by the app. It uses the
    error plus the tail of logs/<id>.log. If the fix fails, the change is discarded and the app
    stays as it was.
  - Also: undo/restore, cancel, `needs` for login and for usage limits, a login check on start,
    and the Termux wake lock while working.
- **Claude wiring** (claude.mjs). Verified against CLI 2.1.337 on the Mac:
  - Flags: `-p --input-format stream-json --output-format stream-json --verbose`
    `--session-id <uuid>` / `--resume <uuid>`, `--dangerously-skip-permissions`,
    `--append-system-prompt`. stdin takes `{"type":"user","message":{"role":"user","content":...}}`.
  - Warm streaming processes: one per app, at most 3, closed after 10 min idle. A warm process
    keeps context across turns. A fresh `--resume` process recalls earlier turns.
  - Classifier: `--model haiku --output-format json --json-schema ... --tools "" --no-session-persistence`.
    The answer is in `structured_output`.
  - Signals: logged out shows `error: "authentication_failed"` with is_error. Limits come from
    `rate_limit_event.rate_limit_info.status == "rejected"` plus `resetsAt` (unix s).
  - Login check: `claude auth status --json`. An `api_key` authMethod counts as not logged in.
  - The child env drops every ANTHROPIC_* key and every CLAUDE* key except CLAUDE_CONFIG_DIR.
  - The command prefix is configurable: HATCH_CLAUDE (JSON), else ~/.hatch/claude.json, else
    ["claude"]. `{cwd}` is substituted.
- **Headless sign-in:** hatchd runs `claude auth login --claudeai` with BROWSER=true.
  - The CLI prints "If the browser didn't open, visit: https://claude.ai/oauth/authorize?..."
    (hatchd sends it as `login` stage `url`). It listens for the OAuth callback on a random
    127.0.0.1 port (seen with lsof). It also accepts the code on stdin ("Paste code here if
    prompted"), which hatchd forwards with `loginCode`.
  - The app opens the URL in a Custom Tab (expo-web-browser). On exit, hatchd re-runs auth status
    and sends `done` or `failed`.
- **sdk/miniapp-CLAUDE.md** (copied to /sdcard/Hatch/apps/CLAUDE.md on every start, and hatchd
  writes it into the repo):
  - It covers the contract, native libs, the kit, the hatch API, the house style, app.json first,
    NOTES.md + ../PREFERENCES.md, useShared vs useStore, home, theme.json, and logs.
  - sdk/kit.d.ts and sdk/hatch.d.ts are copied to /sdcard/Hatch/sdk. `bun run check` (also in CI)
    fails if their export names drift from packages/kit or app/src/runtime/hatch.ts. It also
    typechecks apps-default against the d.ts files alone.
- **Kit:** useShared, useSharedList and useSharedText on Yjs 13.6.33, plus useStore. Local
  persistence is an append-only base64 update log per app in app-private storage
  (files/hatch/shared/<id>.log, compacted above 200 lines; torn last lines are skipped). Wave
  (Skia), Switch, FAB, Chip, Dialog, Toast, Slider, SegmentedButtons and more. hatch.store and
  hatch.shared.doc() now work. Bun tests: 4 pass.
- **Engine setup** (app/src/engine/EngineSetup.tsx, Engine.kt, hatchd/termux/setup.sh and start.sh):
  - Detects Termux. A Play build (versionName "googleplay...") gets the swap screen.
  - Get it opens the GitHub v0.118.3 arm64 APK.
  - Asks for the RUN_COMMAND permission.
  - Copies the one-line paste to the clipboard and opens Termux.
  - Shows progress from engine/status.json. "Not now" leaves it.
  - Then sign-in.
  - hatchd is started and restarted with RUN_COMMAND (bash ~/.hatch/start.sh). The client
    restarts it after repeated failed connects (at most once a minute). Ping every 10 s; no pong
    within 5 s closes the socket.
- **Hatch bar** (app/src/bar/HatchBar.tsx), drawn by the host on the grid and over every mini-app,
  outside its tree:
  - Text input; Working with the Skia wave (kicks per tool step) and the live status line;
    Stop; Done, then a 10 s Undo chip that restores `<commit>^`.
  - Needs (attention colours): sign in, limit with the reset time, engine down.
  - Error, and Choosing (two chips).
  - Strings come from COPY.md. A few are marked PLACEHOLDER where COPY.md has no key.
  - A new app asked for on the grid opens automatically on `appReady` (app.json plus first
    bundle), with the bar still Working.
- **Recents icons** (owner report, after A1): AppIcon.kt draws the DESIGN §8 icon:
  - The system adaptive-icon mask (AdaptiveIconDrawable). Background is the app colour at tone
    90/30. Foreground is the app.json `icon` glyph at 50 %, or the first letter.
  - MiniAppActivity sets it, plus the primary colour, as the TaskDescription. It re-applies on
    onResume and onNewIntent when app.json changes.
  - Finding: `TaskDescription.Builder.setIcon(Icon)` only exists from API 37. The API 33 to 36
    SDK jars have only setIcon(int resId). So below 37 Hatch uses the bitmap constructor, and on
    37+ it uses the Builder through reflection.
  - The A1 code already passed a letter bitmap through that constructor, yet the S23 showed
    Hatch's icon. One Samsung hypothesis: One UI's Recents may ignore task icons. **Not verified
    on the emulator or the S23**; needs the owner to look again.
  - The same PNG is exposed to the grid as HatchRuntime.appIcon(id, px), for A4. The grid
    already uses it.
- Metro: `lib0/webcrypto` is aliased to app/shims/lib0-webcrypto.js (expo-crypto
  getRandomValues). Under the react-native condition lib0 asks for isomorphic-webcrypto, which is
  not installed. `expo export` (android) bundles 2459 modules with no isomorphic-webcrypto.

### A2 tests (Mac, hatchd against /tmp/hatch-root, real Claude)
- Auth: the right token gets hello; a bad token gets close 4001. The repo initialises; ping,
  status and history answer.
- "make me a tip splitter" on home:
  - Rules classified it as new; id `tip-splitter`; `started` and `appCreated` at 34 ms.
  - Claude read NOTES/PREFERENCES and kit.d.ts and wrote app.json, then index.tsx (kit only,
    useShared/useStore, no hex colours), then NOTES.md.
  - Bundled (5299 B), `appReady` at 27.7 s, `done` at 29.0 s with commit "make me a tip
    splitter". One session id in .hatch/session.json.
- Change turn with a forced render error (the driver reported `rendered ok:false` once):
  - Claude made the change; hatchd sent "Fixing a small problem…" and ran one fix turn in the
    same session (all three prompts in one transcript).
  - The fix rendered ok; `done` at 47.3 s; one commit.
- Undo: restore `38a9006^` made commit "Go back to 38a9006^"; the code returned and dist was
  rebuilt.
- Watch mode: a hand edit with a syntax error sent `bundleError`, and dist/app.js kept its
  previous hash. The next good edit rebuilt it.
- Cancel mid-turn: `cancelled`, then `done stopped`, no commit, clean tree, no claude process
  left.
- Latency on the Mac (n=1 each, trivial prompt, default model): cold process time to first text
  1934 ms (result 2252 ms); warm second turn 1320 ms (result 2069 ms). Haiku classification:
  7.6 s (n=1).
- Typecheck (app, kit, sdk) passes; `bun run check` passes.
- **Not tested on a device:** no emulator run (host swap 25.4 of 26.6 GB used) and no S23 run of A2.
  The Kotlin changes (Engine, LocalState, AppIcon, MiniAppActivity) are only proven by the CI build.

### A2 engine on the phone: findings and decision
- Finding: the npm @anthropic-ai/claude-code package is now a native-binary wrapper.
  - Its installer has a linux-arm64-android key, but that package is not published (404).
  - 2.1.112 (2026-04-16) is the last pure-JS release. Running it was blocked here, and the
    manager decided not to pin it (unsupported old CLIs can stop working server-side).
- **Decision (manager):** proot-distro Debian (debian:trixie-slim) plus the official native
  installer (`curl -fsSL https://claude.ai/install.sh | bash -s stable`) as user `hatch`.
  - hatchd calls `proot-distro login debian --user hatch -- /usr/local/bin/hatch-claude {cwd}`.
    That wrapper cds into the app folder and strips the four env vars.
  - Warm streaming processes stay the default, so proot start-up is paid once per app, not per
    turn.
- **v2 consequence (SPEC §11):** the bundled runtime now has to ship a glibc claude binary plus a
  loader (or proot), not a JS package.
- Measured download sizes (OrbStack arm64 container, Mac network):
  - debian:trixie-slim via proot-distro: 28 MiB, 3.1 s.
  - apt curl + ca-certificates: 19 MiB.
  - claude stable install: 528 MiB downloaded in 13 s (368 MB on disk, v2.1.332).
  - Total: about 575 MiB on top of Termux's own packages.
  - **This likely breaks the SPEC §5 target of setup in under 3 minutes on Wi-Fi.** On the Mac
    network the download alone took about 16 s, so a phone on typical home Wi-Fi may take
    several minutes. Needs measuring on the S23.
- proot itself segfaults (signal 11) on the OrbStack kernel, even with no arguments. So setup.sh
  end to end, first-turn latency through proot vs warm, and whether Chrome can reach the
  login callback on 127.0.0.1 inside proot are **untested**. proot shares the network
  namespace, so it should work, but this is not verified.
- Termux cleaner route (investigated): none found. RUN_COMMAND needs allow-external-apps=true in
  ~/.termux/termux.properties, and the Termux wiki gives no way to set that from outside Termux.
  Android 10+ also blocks starting foreground sessions from the background. So the one paste
  stays. It sets the property, gets storage access, waits for the engine files and runs setup.sh.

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
- A2: setup.sh total time on Wi-Fi (target under 3 min, SPEC §5). The download is about
  575 MiB (see above).
- A2: first-turn latency through proot (cold) vs a warm turn, and hatchd start time in Termux.
- A2: the claude login callback on 127.0.0.1 reached from Chrome while claude runs inside proot.
- A2: does One UI Recents show the TaskDescription bitmap icon?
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
- hatch.app.ask, ble, nearby, wifiDirect, net, fs and shell throw "not available yet" (app, device,
  store and shared work).
- A2: the app.json `icon` uses Material Symbols names, drawn with the Material Icons font (classic
  names). Symbols added after Material Icons froze fall back to the letter.
- A2: Claude sometimes writes files through Bash heredocs instead of Write/Edit. hatchd parses the
  command to show "Changing the main screen…" and re-bundles after Bash steps too.
- Errors are attributed to an app only by the `//# sourceURL=hatch-app/<id>/app.js` marker in the stack.

## Decisions not in the spec
- A2: the login check uses `claude auth status --json` (no turn spent).
- A2: a placeholder app.json (guessed name, palette colour) is written before Claude runs, so the
  icon can appear at once.
- A2: before a bundle is written, a node:vm smoke check stubs the externals and requires a default
  export.
- A2: classification is heuristic rules first, then Haiku only when the rules don't decide.
- A2: the engine setup screen shows on the grid until the engine is ready, with "Not now".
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
