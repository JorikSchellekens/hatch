# Hatch progress

## Status
- 2027-01-02: Four faults found on an emulator with rc37 (branch glass/next). Home's glass froze after one of Hatch's own apps: Skia kept
  its canvases in one table for the process, by ids that start at 1000 in every React instance; the table now belongs to the instance
  (patches/@shopify/react-native-skia). Home's field goes up at the tap, to where the keyboard stood last time (`bar/keyboardSoon.ts`).
  Home is copied again soon while its icons arrive. Settings' glass leaves home out on the UI thread. Kotlin, Java and the C++ header
  compile on the Mac; no build and no device has run any of it.
- 2027-01-02: Glass and its solid twin (branch glass/next; SPEC 3.5, `app/src/glass/pace.ts`). Solid keeps the tone of the glass, changes only
  with the sheet down, does not count openings while Hatch is busy, and gives glass back after 30 minutes, 4 hours, then daily. Seen in the browser
  stage with late frames played. Home's picture is no longer drawn while the main thread waits (HomeCamera.kt): it compiles against
  the Android jars, and nothing has run it. What it holds the main thread for now is to be measured.
- 2027-01-02: A smaller React bundle (branch fix/bundle-size). Compiled with the flags of the release build: 6,290,636 to 5,903,368
  bytes. UI-thread code strings are shortened (app/build-tools/shortWorklets.js, 166 kB), the code that joins modules is there once
  (app/build-tools/moduleJoin.js and a patch of @expo/metro-config, 153 kB), two modules that only development calls are left out
  (app/metro.config.js, 69 kB). Mini-apps have the same 62 modules with the same exports: all modules of the bundle before and after
  were loaded in Node with a stand-in for native code and compared. No Gradle build, nothing run on a phone: start time is to be measured.
  To measure the size without Gradle: `expo export:embed --platform android --dev false --minify false`, then `hermesc -O -output-source-map
  -emit-binary`. That gives the file of a CI build to the byte.
- 2027-01-02: A thing's place, everywhere (branch glass/next; SPEC 3.5, 4.1). In an app, a swipe up on the field or the mark pulls its
  place up under the finger, in that app's window. What is being made has its place from the first touch on "Working on", with hatchd's own
  steps. "Add someone" in any app opens the People page; the kit's own dialog is gone, and so are bar/Sheet.tsx, the old history, its
  zoomed cards and the "before" pictures of overnight changes. TalkBack goes back to the line that opened a page on home, and to the field when the pages go.
  At 200 % text buttons and values go under the words. Found on an emulator and changed: a solid block over the field on glass, home copied on the main thread while
  a finger moves, letters instead of made icons after a start, a solid field before the glass. All seen in the browser stage only:
  the Kotlin is not built here, and how long a copy holds the main thread is to be measured (logcat HatchGlass).
- 2026-12-30: The first minute, invitations and shared apps on the sheet (branch glass/c; SPEC 5, 6.5, 6.10; asks to the other
  parts in design/next/ASKS-C.md). One sheet over the phone's wallpaper asks for the wish, the folder and the sign-in; it is
  solid until Hatch may read the wallpaper, then clears to glass. What a link brings is kept by Invites.kt and asked on home in
  place of native dialogs; put aside it is a card, and it survives a restart. Shown in the browser stage only: the Kotlin
  type-checks against the jars of an earlier build, no Gradle, nothing on a phone (TESTING.md, first section).
- 2026-12-30: Glass bar, a proof (branch proof/glass; design/next/glass/PROOF.md). Home's real bar can be frosted glass over
  the wallpaper and icons: `bar.material` in home's ui.json, `solid` until measured. No new permission. Shown in the browser stage
  only: the Kotlin is uncompiled and no phone has run it (`scripts/perf/glass.mjs` measures it there).
- 2026-12-29: Reaching friends (branch feat/connect; SPEC 6.10, packages/mailbox/README.md). Sharing now works when the other phone
  is off, or on a network that lets nobody in: a small server keeps sealed changes and shared apps, relays when a direct way
  fails, and passes a join on until a member's phone answers. NOTHING IS HOSTED and no address ships: until then everything goes
  from phone to phone as before, plus what needs no server: a change of network connects again at once, a link nobody answers is
  asked again in the background, and the words say what is so. Measured with `packages/bare/harness/run.sh` (processes behind
  emulated NATs in a container, not phones), before and after (medians of 3 runs, Mac, milliseconds; "never" is 0 of 3):
  both on networks that change address for every connection: first data never, now 219 through the server; written while the
  reader's phone was off: never, now 579 after it comes on; app shared, sharer off: never, now 554; link opened after the inviter
  left: never, now in after one background job of each phone; new address in the middle: 15776, now 367, and 752 without the server; background job when there
  is nothing new: on the network 60 s, now 413 ms; two phones that can meet directly: 275, now 278. A
  join is now tried afresh every ten seconds until it works, on both sides (again.test.js): before, one lost announcement or
  request could mean minutes. A phone
  that was busy for half a second while it started told nobody on its own wifi where it was, for as long as it ran, and the other
  phone thought it was connected: a join took 12 to 26 s, or ran out. Now 2 to 3.5 s with the same stall (direct.test.js; real Bare
  processes on a Mac, 10 runs before, 30 after). Phone
  to phone with 20% of packets lost on every hop, 8 of 8 joined and got the first data (before: one of 6 never got it; the usual
  time is the same, about 24 s); with nothing lost, 20 of 20. The changed Kotlin type-checks; no Gradle
  build, nothing run on a phone: TESTING.md "Reaching friends". Not covered: networks that block UDP; the owner's own devices
  (they never use the server). A group put back from a
  backup asks to be let in the same way. Reads always see a group's whole view: while a phone took the
  view the maker signed, records, lists and totals could be empty for a moment (still.test.js; came with roles). Without a server
  the app offers no choice of one. Not built: push wake-ups (Groups: open decisions).
- 2026-12-28: Sharing (branch feat/sharing; design/SHARING.md). Groups have roles every phone enforces (scope.js): started this,
  can use it (default), can only look. Existing groups keep everybody as they were. The kit's Add someone is now also who is here,
  with roles, removing and stopping links, so every app has it. App links and group invites are one link with icon and the sender's
  signature; try before keeping, Stop updates, a waiting link for first run, a new /a/ page. A home screen from somebody unknown brings
  only its look. JoinActivity is gone. hatchd changed (sharedHome.mjs `lookOnly`). Fixed on the way: with two invites open only the first
  worked. Merged with the first minute: one waiting link (WaitingLink; `folderFirst` and the link goal are gone), a link skips
  the question and the sign-in. The maker sees who invited whom. Keep has its own row under the app. Old /j/ invites open. The
  changed Kotlin type-checks against the libraries; no Gradle build, nothing run on a phone: TESTING.md "Sharing". Not built: a picture of a home screen before
  trying it. With the apps' own stores: a try-out has its own from its first open, Keep changes nothing of what was entered, and an
  app not kept leaves nothing (AppStores.forget, the data engine's `forget`). One removed from home keeps its data for Bring back.
  A phone put back from a backup joins its groups again as what its person was, to use or to look.
- 2026-12-28: Asking feels instant (branch feat/instant; design/INSTANT.md). Three parts. Knobs: an app names its sizes,
  switches, choices, colours and words in `knobs.json`; words that fit exactly one change it without Claude, with Undo
  (home, the shared look and Water have some). Claude gets the rules and a small app's files with the request and makes its
  edits in one message; all checks run when that message is over, so the change is on screen while the reply is written. A
  new app opens with its first working screen and fills in, also when it was asked for on home. Fewer git runs. Measured on
  the Mac with a stand-in for Claude at a fixed pace: a small change on screen after 4.3 s instead of 10.4 (bar touched
  first), 2 answers of Claude instead of 4. A real model may not follow the prompt every time: not measured, the experiment
  is `hatchd/test/model-time.mjs`. Nothing ran on a phone.
- 2026-12-28: Every app its own secrets and databases, and one rule for every address (branch feat/app-stores; SPEC 13,
  design/PER_APP_STORES.md). Secrets and databases have the app's id in front; what apps kept together before moves once
  (StoreMove.kt, stopped at every step in its test). Apps from other people also have their own files, cache and web
  logins. Eleven libraries are patched to ask the rule, React Native's own package is wrapped (ReactDoors.kt), Expo's
  unused second web view is out. Workers are for own and unlocked apps only. `examples/closed-doors` tries it all and says
  pass or FAIL. On the Mac: 31 Kotlin tests, SQLite's guard against the app's own SQLite (`bun run test:sqlite`, needs
  clang), Kotlin and Java type-checked against the jars of an earlier build. hatchd is unchanged.
  On an emulator (Android's web view 128): Closed doors 66 pass, and 73 with files allowed, no fail or unsure. The move of
  secrets, databases and files from the build before, for two own apps with the same names and with names made while
  running: all there, and apart from then on. `Paths.document` works again for own apps (needs the next native build).
- 2026-12-28: Backup and restore (branch feat/backup; SPEC 13). Off until the person turns it on in Home settings:
  a folder, or two files for Google Drive, and a recovery code. Daily while charging and idle, sealed, incremental in a
  folder, read back after writing, older ones kept. Restore from first run or Home settings: checked in full first, put
  in place at Hatch's next start by renames, kept reversible for 7 days. The data engine's store is never copied: a
  restored phone joins its groups as a new device. Tested on the Mac with a made-up phone (packages/bare/test/backup,
  carry): 6122 files, 61.7 MB under Node: first backup 2.6 s, one changed line 109 ms and 289 KB, restore 2.1 s. The
  process under Bare: 265 MB at most, and it ends with the job. The Bare bundle grew by 77 KB. The Kotlin was only
  type-checked, nothing ran on a phone: TESTING.md "Backup and restore". `<RestoreButton />` from the kit is all a first
  run screen needs. After a review: a folder per code, weekly versions that last, no torn private files, no success
  without opening the backup again, nothing deleted at the start, the first "before" is kept, workers' own stores stay out,
  and the screen says what a backup is without. After a second one: a restore never ends Hatch at the start or locks
  anyone out (RestoreStart, RestoreActivity), order by count and not by clock, two files are read in full once a week. Google's settings backup now only runs when it is encrypted with the screen lock.
  2026-12-29: a restore, and going back, first checks that what it puts in place is still there and whole, and names what
  is not; nothing moved aside is deleted before 7 days or while an app is missing. Each copy has its own 7 days;
  Home settings shows what the copies take and can delete them. A property test plays random sequences
  of all of it (packages/bare/test/restore.random.test.js, seed printed; RESTORE_RUNS for more).
  The emulator (coordinator) brought back a wiped phone in full, and showed that finishing a restore does not belong in
  the start of Hatch's process: after a stop halfway Android ended that start. Now the start only looks at one small
  file and RestoreActivity does the work in its own process, shows it, goes on where it was stopped (counting included)
  and opens Hatch. On the Mac, packed Bare process (load 20 to 30): 7 apps, start 160 to 195 ms, counting 3 to 4 ms, trying the
  folders 5 ms, moving 13 to 27 ms; 20,000 files, start 170 to 270 ms, counting 100 to 130 ms, moving 12 to 23 ms. So for a small
  phone the time was starting Bare. A dialog or toast inside a Modal is now drawn in the Modal's window for Hatch's
  screens and all apps (kit modal.tsx, runtime/modals.ts). Home settings always says what a restore replaces. This
  part of the Kotlin has not run on a phone yet.
- 2026-12-28: The first minute (branch feat/first-minute; SPEC 5). The tour is gone: say what you want, allow the folder,
  sign in, and it is being made on your own home. 12 screens, 489 words and at least 12 taps on Hatch's buttons before
  (6 with Skip) are 3 screens, 131 words and 3 taps with an idea (words counted in the stage, taps from the code; Android's
  switch and the browser come on top in both). The words are kept from the first screen and sent once. Home no longer waits for the engine: two windows were
  copying the ready built apps over each other and home looked before they were there; now one copies, a cut-short copy
  is finished, and home puts them in place itself when they are missing.
  Where everything went: Hello and "Make your first app" are the first screen; files is the second; sign-in the third.
  Trying the bar is the first screen itself. Notifications, home screen, rescue button, battery and self-update are asked
  on home when they matter (asks.ts). Notification access, nearby, camera, places and contacts are asked by what uses them.
  Google's backup, and all of the above again, are in Settings, "What Hatch may do". Gone without a place: the scenes
  about changing, bar actions, rules and "Yours, on your phone", "Show the tour again" and the "New: a tour" card.
  Measured: the first download is Claude's own program and nothing else, 142 MB (399 MB unpacked). On this Mac's line one
  connection took 101 and 171 s, four took 92 and 48 s; unpacking took 3 s. It starts when Hatch opens.
  Ideas: real Claude runs from before the current data API passed then; only the weekend one still passes as it was. Small
  apps written by hand for the other three pass today's checks and render. Nobody has asked Claude for them again yet.
  Kotlin is not compiled and nothing ran on a phone. hatchd and the engine version are unchanged.
- 2026-12-28: Swapnil's PRs #3 and #4 (branch feat/swapnil-prs). Timed rules keep a saved cursor, run from the
  alarm through a short foreground service, and each action gets a scope of its own that ends with it (SPEC 6.9).
  Swapnil ran it 24 hours on a Pixel 7: 95 runs, largest gap 15 min 2.8 s, one cold start in deep Doze 433 ms late.
  Changed on top: one timer bookkeeping for screens and runs (guard.ts); nearby, personal data and a worker an action
  started end with it too; a time of day more than 30 minutes late is missed again (Do Not Disturb at noon), runs in
  the order they were due; a Claude step holds up no other rule and no alarm; a one-off already in the past
  when it is set stays quiet; cursors survive a start before the storage is there; the running notification is
  silent; the engine starting no longer wakes the app process for rules. Home also listens to the engine's
  "bundled" (PR #4: a Pixel 7 kept the old home until a restart), and a fallback home looks again when the engine
  is reached (a first build written before that was never seen); versions.ts ignores the second word about a build
  that broke or waits, which could have ended in safe mode. Permissions: refused ones can be asked again. Rules.kt was
  run on the Mac against stand-ins for Android (18 checks of the schedule, not in the repo) and the Kotlin type-checks;
  no Gradle build, nothing on a phone since the changes. Not explained: why the file watcher missed that build. One
  lead, not checked: BundleWatcher and watchUi both watch the home folder, and the later one may replace the first.
- 2026-12-18: Design polish, strategy and first proof (branch design/polish; design/POLISH.md). Kit:
  `useWallpaperInk` (white or dark ink from Android's `supportsDarkText`, live), wider icon names, ringed
  notification dot, folder on a spring, quieter error and needs-you fills. Home: no dock panel (it came in
  910a734), date lined up with the icons, solid drawer in one A-Z grid, Hatch mark in the drawer only (`MARK_ON_HOME`),
  letter strip with its own space, "No apps called" shows. Bar: smoked glass at rest, answers on a card.
  Status bar icons follow the theme in home and mini-apps. Seen only as stills from
  research/premium/render/stage (browser, fake phone). Not built or run on a phone: TESTING.md "Design polish".
  Motion: the drawer, folder and sheet can be caught and turned round; the bar changes colour, shape and words
  together on a fixed view tree; it rides the keyboard on Android's own curve; apps open out of their icon, not the
  cell. New tokens: `spring.settle`, `press`, `keyboard`, haptics `hold` `drop` `tick`. A request sent while the
  engine is down says "Can't make changes now. Tap to fix it." instead of "Getting started..." for ever. `motion.mjs` in the stage
  records frame strips and videos. A question in the middle of a change has "Stop the change"
  under its answers in the bar, and the sheet now shows the question, the answers and Stop (it dropped the turn while it asked).   Then the other screens: first run, sign-in and setup, recovery (one thing to tap per way out, "no Undo" said before the
  tap), Getting fixed, Home settings (rows on cards, full explanations), Automations (places come back with Undo, the
  phone's own time format), Swapshop with no friends yet, and the examples. People never read "engine". In the kit:
  `ListItem lines`, `Press hitSlop`, a Toast with an action stays 6 s, long words fit. Found and fixed on the way: taps
  that buzzed twice, long chat messages running off the screen, a crash screen that promised a fix it did not offer.
  Home's bundle: 180616 bytes before this work, 177653 after the motion work, 186591 now (+3.3 % on the start). Measured
  per commit, most comes from the sheet that slides with the keyboard (the commit to judge on a phone), the settings
  cards, the merge of perf/lean and the folder. Automations 22799 -> 24246, Swapshop 35028 -> 35546, Trip Split 21874 ->
  21952, Chores 21301 -> 21622, Shopping List 15522 -> 16386, Group Chat 16372 -> 16798.
  Four fresh critics; the last one would ship it.
- 2026-12-18: Lighter Hatch, part 3 (branch perf/lean). Merged fix/bar-stuck; its flattening test found one row of
  Swapshop. A phone on the Termux engine now tries the built-in one again after an update or a phone restart (at most
  3 per build) and changes over when nothing runs; Settings shows why it fell back. An app whose Claude session is not
  on this engine starts a fresh one instead of resuming nothing. perf/PLAN.md 8 to 10: what the design merge must keep,
  and how late friends' changes arrive. The Kotlin is not compiled and nothing ran on a phone.
- 2026-12-18: Sound went on after its screen or app was closed (branch fix/bar-stuck): useAudioPlayer ended with
  expo-audio's remove(), which on Android only forgets the player. Now keptLibrary.ts pauses and releases sound and
  video when their screen or app goes, players an app makes without a hook end with the app, and speech stops if
  that app is speaking. A change still carries playing sound through. useAudioRecorder, useAudioPlaylist and
  useAudioStream use the library's own hooks, which release on leaving (read in the source). keepTest/players.test.ts.
- 2026-12-18: The bar floating inside one app (branch fix/bar-stuck) is another bug than the one below. The bar's
  dock was a real Android view only while its swipe handlers were on (not idle, not listening). Send goes typing
  -> idle -> working, so the dock was deleted and made again, and its children moved twice. When React Native
  merges those two commits into one batch it runs every delete last (FabricMountingManager.cpp, FIXME there), so
  the new dock was deleted and every later update to it dropped. The phone's logs (builds 399, tag 5394) show
  the errors in the order this gives; not run on a phone with the fix. Fixed at the root for home and every
  mini-app with React Native's own switch (app/plugins/withMountOrder.js; upstream react/react-native#59761 is
  open, so look again at each update), and the bar's tree no longer changes shape. flattening.test.ts finds Views
  that are real in some states only. Separately, the keyboard view now also reads insets when Android dispatches
  them, not only after a layout: possible from Android's source, never seen on the phone. Cost of the kept order
  is not measured.
- 2026-12-18: The bar stuck half way up (branch fix/bar-stuck). The bar, onboarding and home's "Change it" sheet
  each remembered React Native's keyboard events. Those go to every window of a React instance, and all local
  apps share one; a window stopped or closed with the keyboard up sends no hide, so another open app's bar kept
  that height. Now one hook, useKeyboardInset (kit keyboard.tsx), reads the window's own insets through an
  invisible view (HatchKeyboardModule.kt) on layout, window focus, view focus and attach. Insets that say
  keyboard for 1 s with no field focused in the window in front are logged once ("keyboard leftover") and
  settled. keyboardRest.test.ts simulates the event orders, old way and new. The Kotlin is not compiled; not run on a phone.
- 2026-12-18: Hatch lighter (branch perf/lean, hatchd 0.8.70; perf/PLAN.md). Mac numbers, nothing on a phone yet:
  the first answer from the data engine with 50 groups 2075-6026 -> 747-1074 ms (5 starts each); the check of 17 apps
  after an update 51.6 and 40.8 s -> 14.4 and 11.9 s (one process for all); first call to Claude after a cold start
  420-560 ms, after a 1 s head start from the first press on the bar 32-43 ms (one of four 476). The line draws only
  while Hatch works or listens (`app/src/bar/lineMoves.ts`); hidden apps draw nothing. One warm Claude, closed 20 s
  after leaving. Hidden apps can give their screen back when memory is short and come back in place (SPEC 6.4 Memory
  short). In the background the data engine is on the network only for work that needs it. Large files go to the data
  engine as a path and long answers in parts, with clear limits. Swapshop draws the rows on screen; miniAppsChanged
  reaches every app. `defaults.test.mjs`: 20 pass in 15 s here and on test/next when run alone; it had timed out at a
  load over 100. Not compiled: the Kotlin of this branch.
- 2026-12-16: One branch for a phone build (test/next, hatchd 0.8.50): turn limits, app copies and the
  bubble, keep the place, upstream versions, the journal and closed doors. Where they met:
  several parts of one request are built and checked first and shown only when all passed
  (engine.mjs #checkTogether); Stop lets nothing new on screen. The journal has `calm` (the person's
  time, apart from work), `held`, a `shown` line when a waiting build comes in, and a line for each
  change to an Android app. Hatch's start-up work (rules, self-update, the spare React instance) ran
  in the copier's process too; it now runs in Hatch's own process only. git.mjs has one way to run git.
  Share links: a sender whose Hatch was killed kept a dead connection open for some 15 s at the receiver,
  and the swarm does not dial a phone it is connected to, so a fetch could end as NOT_REACHABLE. A
  connection that says nothing for 6 s while we wait for it is now closed and dialled again (Mac: 15.4 to
  16.4 s before, 6.3 to 7.4 s now; share.test.js kills a sender). Not built or run on a phone.
- 2026-12-16: Changes keep the person's place (branch feat/keep-place, hatchd 0.8.40; SPEC 6.2 Reloading).
  Causes: hatchd showed a live bundle 300 ms after every write of a turn (half-done code, "Property 'GREEN'
  doesn't exist" twice in one turn on build 273), the end-of-turn build before its checks were in, and each fix
  round's; its file watcher could build home under a turn in another app; the host remounted the whole app for
  each (`key={generation}`), also when the code was the same; MiniAppActivity is recreated by a text size,
  display size, language or wallpaper colour change (from the manifest, not seen on a phone). Now one checked
  build per request, in place, at a calm moment. React's fast refresh is not in production React, so the bundler
  names components and hooks (keepPlace.mjs) and the host runs them from named slots (keep.tsx).
  Tests: `bun run test:keep` runs real bundles on React Native's own production renderer (ReactFabric-prod)
  with a fake native side; versions.test.ts; harness (one build per request, HALF_EDIT, held).
  Mac: bundles 2.3 to 4.6 % larger (home 145712 -> 151999 bytes), build time, median of 9, home 160 -> 216 ms,
  chores 9 -> 14 ms. First draw of 1000 components with a state and an effect: about 0.7 -> 3.6 ms in bun;
  without hooks no clear difference. Needs measuring on the S22 Ultra: both of those on Hermes, build time,
  memory, the picture handover, focus and scroll coming back, the hold times (TESTING.md "Keep the place").
  Changes: after an Undo, "Now" is the change before the undone one.
- 2026-12-16: App copies and the bubble on the new turn limits (branch feat/copies-on-walls,
  hatchd 0.8.30). A change to an Android app has only its five project tools, no file, shell or
  web tool, no memory, and an "@/path" in a prompt opens nothing (claude.mjs copyPolicy, quoted;
  walls.test.mjs). One git wrapper (config.mjs SAFE_GIT, gitSafeEnv) does ownership and hooks.
  Resource type names that are paths are refused before decoding. The whole list of what a
  change adds is shown above the answer. The bubble's sheet is not exported; the assistant
  gesture has its own alias. Not built or run on a phone.
- 2026-12-11: The Hatch bubble (branch feat/bubble, hatchd 0.8.23; design/COPY_UX_AUDIT.md gap 1).
  Hatch's own small bubble over any Android app it may change (and copies), in place of the
  "Ask Hatch" tab injected into copies, which is gone (copyhook smali, its build step,
  ApkCopyHook, EDIT_COPY, hatchd's copyhook guard). A copy built before loses its old tab at
  its next change (OldAskHatchTab.kt; delete once the owner's copies were each changed once).
  Native: Bubble.kt (a TYPE_APPLICATION_OVERLAY window the size of the bubble, not focusable,
  not touch modal, so touches elsewhere reach the app and the untrusted-touch rule never
  applies; snaps to an edge, spot kept per app), BubbleView.kt (the mark, the 14 s ring of
  dots, needs/error dot, the Done | Undo pill with a 10 s drain), BubbleRules.kt (the pure
  show/hide decision and spots, BubbleRulesTest). The app in front comes from
  UsageStatsManager events read every 1 s (only events since the last read) while the
  screen is on and unlocked and the bubble is on; Hatch's own windows hide it at once. Hides
  on Hatch, other home apps, lock screen, calls (AudioManager mode, dialer and in-call
  screens), refused apps (ApkCopies.refusal, cached per package and version in prefs,
  checked off the poll thread), apps the person hid it on, and, through the window's
  insets, full screen and the app's keyboard (whether an overlay hears those needs the
  phone). Without Usage access it stays off: it could not tell which app it is on.
  Tap opens BubbleSheetActivity ("HatchBubbleSheet", home's React instance): the real
  HatchBar for android:<pkg> (requests go to changeAndroidApp; no point-at, resting line or
  "open ..."), after the refusal and first-change note; it closes when the bar goes quiet
  (HatchBar onQuiet). The assistant gesture (ACTION_ASSIST) now opens the same sheet over
  the app instead of the form on home. bubble/BubbleBridge.tsx sends each change's state
  (bubbleState.ts, bun test) to the bubble, runs Undo from it, marks the app under it
  visible, and gives it the theme's colours and COPY words. Home settings: the Hatch bubble
  row with a one-time explanation and the two permission rows. Not built or run here (swap
  over 8 GB, no Gradle): Kotlin unchecked by a compiler; phone checks in TESTING.md.
- 2026-12-11: PR #2 fixes after the build 264 phone test (hatchd 0.8.24). Copies rename every
  name Android gives one package (CopyIdentity: provider authorities literal or from a string
  resource, permissions, permission groups, account types; manifest, values*, res/xml, smali
  const-strings) and each build checks none is still the original's or another app's before
  install. Measured on the Mac with AntennaPod 3.12.3: decode 14.5 s, identity pass 2.6 s
  (mostly the 111 MB smali scan), the per-build pass 28 ms; the phone's times need measuring.
  A failed first copy keeps its line with Try again (no Open); the copy no longer opens by
  itself, so Done and Undo play as for Hatch apps, and opening it from its icon clears the
  ready mark; the change sheet follows the keyboard; the "starts fresh" note is per app.
  hatchd runs every git through git.mjs with safe.directory=* also in the environment
  (GIT_CONFIG_COUNT), and the v2 engine sets it for all of hatchd ("dubious ownership" on a
  built-in app update). Play Protect: no legitimate way found to skip its scan of a copy;
  each copy is a new APK Google has never seen. Measures already in place: one key per
  copy kept for its updates, PACKAGE_SOURCE_OTHER, updates without user action. Android
  developer verification (Google, 2026) may require the "advanced flow" for copies signed
  on the phone; needs checking on the S23 when it reaches the owner's region.
- 2026-12-11: The engine starts once after an update (branch fix/engine-start, hatchd 0.8.21).
  Build 249 -> 258 on the S23: hatchd merged the built-in apps (a Claude turn for home) before it
  opened its socket, EngineV2 gave up after 60 s ("did not report ready"), the bar's reconnect
  called start again and killStale killed the live hatchd for a second one; ready 2 min 20 s
  after the install. Now hatchd prints "@@hatch:starting <version>" first and "@@hatch:alive"
  every 5 s, opens the socket right after afterUpdate.detect, then does the start-up work
  (built-in apps, shared home, rules) with `startup` in hello and {type:"startup", step}
  broadcasts. EngineV2.startHatchd no longer blocks the worker or fails on time: past 60 s it
  says "starting / slow"; only 90 s with no line at all counts as stuck (stopped, onExit
  restarts). start() and startHatchd() start nothing while a hatchd is alive (HatchdStart.kt).
  Mac, `node hatchd/test/start-time.mjs [--merge]` (fake claude): ready 1691 ms -> 545 ms
  (plain), 5189 ms -> 640 ms (merge); the work itself still takes 1.7 s / 4.9 s, after ready.
  Kotlin: HatchdStartTest written, not run here (swap full); needs measuring on the S23.
  Serving early opened a race (a turn's commit took the rules migration's staged files): every
  repo write in git.mjs now runs one at a time (withRepo), and turns asked during the start-up
  work wait for it outside the app queues (engine.holdTurnsUntil, "Next in line"). Tests:
  gitLock.test.mjs (16 commits at once), startup-race.mjs (a turn during home's merge); both
  fail without the fix.
- 2026-12-10: What the site promises (branch feat/site-capabilities, hatchd 0.8.15). Four general
  powers, each asked per app: (1) `media` trigger (new screenshot or camera photo, MediaStore
  ContentObserver, Android photos permission + `auto:media`; `{path}` private copy, `{uri}`) and
  claude `answer` (one Read-only `claude -p` with a JSON schema; values feed later steps; `skip`
  ends the run; 20 a day apart from the 3 changes), so screenshot -> calendar is media -> claude
  answer -> any app's action. (2) NotificationLog.kt (24 h, private, only while a rule `with`
  notifications or an app's `hatch.notifications.history` asked; grant `notificationLog`); home
  is always a valid claude target (rules.isLocalApp). (3) place `kind` (16 kinds, Nearby.kt:
  Overpass for a snapped 0.05 degree cell + margin, 5 nearest per kind + a 2.5 km move fence;
  overpass-api.de answered 502 "at capacity" once while measuring, so a mirror and a 30 min to
  6 h backoff; grant `auto:nearby`). (4) app.json `expires` + `hatch.app.expire(at)`: hatchd's
  ExpiryClock removes it like Remove from home (Bring back returns it without the expiry) and
  posts a quiet note. Tests: rules, ruleAsk, expiry units; harness (answer, notifications into the
  prompt, home target, setExpiry and expiry). Kotlin: local compileDebugKotlin only. Phone
  checks: TESTING.md "What the site promises". Not verified: MediaStore timing, Overpass from the
  phone, geofence latency, home's brief quality (all need the S23).
- 2026-12-10: The line above the bar, never stuck (branch ux/ready-pill, hatchd 0.8.15; audit
  in design/READY_PILL_AUDIT.md). Build 241 kept "Nearby Chat is ready  Open" over the dock a
  day after the after-update pass fixed it. Causes: the after-update fix turn made ready lines
  and notifications like an asked change; ready only cleared by opening that app; no dismiss;
  the chip sat 24 dp past the bar reserve, over the dock. Now: after-update work is quiet (ring
  only, nothing after); ready clears on open by any route, a swipe, or 12 hours (hatchd
  READY_FOR_MS); the line lives inside the idle pill (10 s, `bar.awayAnnounce`, then a dot;
  needs you stays until seen or swiped); several are one line ("Movies and Nearby Chat are
  ready"); "+N" is gone; StatusChip.tsx replaced by AwayDot.tsx. Tests: awayLine.test.ts,
  appStatus.test.mjs (4 new), kit appStatus.test.ts, client.test.ts. Phone checks: TESTING.md
  "The line above the bar".
- 2026-12-10: Premium apps, not Material sketches (branch design/premium-apps, hatchd 0.8.15; owner:
  "all the apps look a bit Material UI, low effort"). sdk/miniapp-CLAUDE.md "Design" rewritten
  shorter (68,344 -> 64,984 chars; the Design section 12,547 -> 8,528): each app gets one
  signature interaction or drawing (Product block line 3), hero type, the app's own colour
  (`ThemeProvider seed={COLOR}`), meaningful springs, `Press` + haptics, every state designed, an
  Avoid list (Hero-on-cards stacks, segmented rows, icon-in-circle empty states, grey sliders,
  button walls), a 6-question checklist. New-app note and look-over prompt point at the signature
  and Avoid list (no extra round trips: the look-over already exists). Kit (APK-only): type
  token `hero` (64/72, 300); SegmentedButtons = track + springing primary thumb (role tab);
  Slider = own thick track + pill handle + haptic per step (no community slider); EmptyState =
  ghost row with the icon on a tile, `art` prop, filled action; Hero = gradient glow instead of
  circles, value in `hero`; StatCard = inline icon + light display value; Ring animates (spring)
  on a tint track; BarChart bars are primary tints; Section labels quiet; new `Press`. Examples
  rebuilt to the bar: examples/water (a glass that fills when tapped, day line, week of glasses)
  and examples/trip-split (amount owed in hero type, balance bars either side of a line, add
  row in the footer). Render harness: shims/hatch.js now runs records on an in-memory engine
  (it imported removed modules); fixtures kit-gallery, water-day, trip-lisbon, trip-new.
  Pictures: research/premium/after-2026-12-10/. Phone check: TESTING.md "Premium apps".
  Option not enabled: a second look-over pass (one more Claude turn, up to HATCH_REVIEW_MAX_MS
  150 s) for every change, not just new apps: HATCH_REVIEW=all already does it.
- 2026-12-10: Icons, recipe 2 (branch design/premium-icons; owner: "still just a bit shit").
  Renderer (AppIcon.kt, glyph.mjs preview, same numbers, DESIGN 8): diagonal two-tone gradient
  with a hue turn, radial light and shade, mark tinted white-to-pale with a blurred alpha shadow,
  one optical size for every icon.svg (bounds-fitted, centred); same tile in light and dark.
  Cache key carries RECIPE=2 so phones redraw. Prompt: "The logo" in miniapp-CLAUDE.md rewritten
  shorter (custom mark per app, never the category symbol; "new icon" = redraw icon.svg only).
  Shipped marks: automations, trip-split, chores, shopping-list, group-chat icon.svg; hatchd now
  checks any icon.svg without a current glyph.json after the built-in update at start, and the
  icon.svg of other apps a turn touched. Sheet: research/premium/icons-2026-12-10/. Kotlin: CI
  compile only; the look on the S23 needs the owner's eye (TESTING.md "Icons, recipe 2").
- 2026-12-10: Drawer search lifted from the owner's phone into the shipped home (branch
  apps/drawer-search; phone commits dc2cda4, b39cb87, 3620578 from 2026-12-09, general behaviour
  only). Opening the drawer focuses a search field at its top with the keyboard up; it works like
  the Hatch bar (live filter, Ask/Make row, Enter opens the best app or asks Hatch); dragging the
  list hides the keyboard; the field steps aside while typing in the bar. No kit or runtime
  change (the bar cannot be focused from home). Copy keys drawer.search, drawer.search.clear.
  Phone check: TESTING.md "Drawer opens with search ready".
- 2026-12-09: Import re-homing (branch fix/import-rehome, no hatchd change). On the owner's phone
  Wean Off (`break-my-vaping`) showed no history: `data/vaping.puffs.jsonl` had meta owner `home`
  (a home widget logged first), so the v1 import put it in `home/vaping.puffs`. legacy.js now
  re-homes a hatch.data collection owned by `home` (or nobody) to the app that wrote most of its
  versions; marker v2; a v1 marker gets a top-up of only the re-homed collections; every run
  skips ids already there. The outcome is logged under `HatchImport` (GroupsEngine.kt, names and
  counts only). Tests: legacy.test.js 6 (3 new). Kotlin: CI compile only. Phone check: TESTING.md
  "The import".
- 2026-12-08: UX pass on talking to Hatch (branch ux-pass, hatchd 0.8.11; audit and plan in
  design/UX_PASS.md). Voice everywhere: a mic in the bar's typing field and the sheet's reply box
  (app/src/bar/Dictate.tsx, rules in dictateRules.ts: tap = words into the field, hold = talk
  and send after the bar's countdown). Never lose what was said (keptWords.ts): Try again on a
  failed request, its words back at the next tap, a request that needed sign-in runs after it.
  hatchd tags failures with `why` (checks, limit, login, reach) on `error` and the chat line;
  the sheet says why per turn with Try again and Details. Sheet header: three icons; New
  conversation without a dialog; Forget everything last in an app's Conversations; a turn's
  picture opens Changes at that change (it used to Go back). Home: Older conversations
  (`conversations` with `all:true`, up to 200). Replies selectable. Tests: dictate.test.ts,
  keptWords.test.ts, conversations.test.ts failLine, harness (why on errors and chat lines,
  all conversations). Phone checks: TESTING.md "UX pass". Not done: conversation search, a cap
  on chat.jsonl (its size after real use needs measuring on the S23).

- App copy voice entry: say or type "Edit Notes to add folders" in the home
  bar to review an edit for a clearly named Android app. Configure Hatch as
  the Android digital assistant to open the edit prompt from an app already
  on screen. The prompt has a Speak button using Android's speech UI.
  Hatch mini-apps use their own bar. Android assistant and speech input
  still need physical phone checks (TESTING.md).
- 2026-12-10: App copies, review fixes before landing (PR #2, hatchd 0.8.19). The APK
  toolchain runs in ApkCopyService (":apkcopy" process, its own thread; the module resolves
  promises from its replies), so listApps and icons never wait behind a build and an
  out-of-memory ends only the copier. android:largeHeap is app-wide in Android, so it is
  gone from the manifest; the copier process asks for the large heap itself
  (VMRuntime.clearGrowthLimit, logged as "copier heap limit"): needs measuring on the S23
  with AntennaPod, which needed more than 256 MiB on a Pixel 7. Builds use the
  application context; install is a PackageInstaller session whose confirm screen opens
  over home or as a "ready to install" notification. A manifest change (new permission,
  exported or new component, provider, receiver, service, sharedUserId, looser settings)
  is listed in plain words and built only after a yes (ManifestDiff). Hatch refuses
  CHECK_LICENSE, LVL, Play Integrity, SafetyNet and PairIP apps and banking/payment
  packages (CopyGuard), asks for a one-time note, and the prompt no longer says the owner
  is authorized. Edits are overlays applied to the one decoded tree with a journal;
  projects go when the copy is uninstalled, on Back to the original, or a week after a
  build never installed. (Until feat/bubble every build injected an Ask Hatch tab; the
  Hatch bubble replaced it.) listApps lets an active
  copy stand in for its original (CopyCatalog: original's key and label, Hatch dot), and
  pinned shortcuts of the original move to the copy when it has them. Checked on the Mac:
  JVM tests for ManifestDiff, CopyGuard, CopyCatalog, ApkCopyHook and Journal, and an
  AntennaPod 3.13.0 round trip (decode, identity, camera permission listed, hook, build:
  the hook lands in classes2.dex). Not done: widgets of the original stay bound to the
  original (they keep working, it is still installed); the phone checks are in TESTING.md.
- Android app copies: hold an installed app and choose Edit a copy. The owner
  describes the change and Claude edits the decompiled resources and Smali
  through a file tool scoped to that attempt. The built-in engine, APKEditor
  and Android Keystore run the process on the phone. A successful build opens
  Android's installer for a distinct package. Failed edits leave the previous
  project intact. The original app and its saved data are separate.
  XML resources and DEX must round-trip through APKEditor. Native binaries,
  obfuscated resources, apps tied to the original signing key, and split apps
  missing modules can limit what a copy can do. System apps, apps in another
  profile, and apps with a shared Android user ID are excluded.
  Verified on the Mac: APKEditor 1.4.3 merged a fixture's base and French
  language split. A named voice request went through the bundled Hatch
  engine and its scoped file tools with a fake Claude. The rebuilt APK
  retained the French label, included the edited default label and Smali,
  and verified under a distinct package ID with a test v2 signature. An
  edit that restored the original package ID was rejected. Apktool 3.0.3
  rebuilt the equivalent single APK with the same two edits using the
  SDK's aapt2. On a Pixel 7 running Android 17, a disposable test app
  ran Hatch's APK copy code against an installed fixture. The phone
  rebuilt and signed the copy with Android Keystore. Both revisions
  installed through ADB, opened with the edited label, and ran the edited
  code. The second revision kept the package ID and signing key. The
  original kept its label and behavior. Android's interactive installer
  opened from the probe. The installed Hatch build did not expose the
  new assistant entry point. The complete flow inside Hatch, including
  voice and the real model, still needs validation (TESTING.md).
  A separate test used the four APKs from a Play Store installation of
  Podcst on the same Pixel 7. Hatch merged, decoded and rebuilt them.
  Android initially refused the copy because it redeclared the original's
  generated AndroidX receiver permission. Hatch now gives that permission
  and its matching requests the copy's package name and keeps signature
  protection. The corrected APK installed. Podcst opened its Play license
  error screen instead of the player. This distribution cannot validate a
  working edited copy with its license checks intact.
  A real-app test used AntennaPod 3.13.0 from F-Droid on the Pixel 7.
  The first decode exhausted the standard 256 MiB Java heap. The same
  native copy code decoded and rebuilt the installed APK with the device's
  512 MiB large heap. Hatch's launcher manifest now requests that heap, and
  APKEditor heap exhaustion surfaces a copy error. The AntennaPod edit also
  had to give its private FileProvider a new authority in its string
  resources, where the app looks it up for sharing and exports. The model
  prompt now calls out this case. Android's standard installer installed
  AntennaPod Listening Lab alongside the F-Droid original. The new
  Listening presets UI applied Deep listening and Fast catch-up, and
  Fast catch-up's 15 s rewind, 90 s forward and 1.50× speed survived
  restarting the app. A follow-up rebuild added 90 s to AntennaPod's
  existing skip-time menu. The update reused the signing key and package
  ID, preserved the preset, and the original playback controls showed
  90 s forward and 15 s rewind. Codex applied the scoped edits from the
  Mac through a disposable test harness.
  A later Pixel run used an isolated Android test runner that packaged
  Hatch's native copy code and v2 engine. The runner fetched Claude Code
  and signed in on the phone. For a home redesign request, live Claude
  changed AntennaPod's layout and strings through Hatch's phone-local MCP
  tools, including its private provider authority. The Pixel rebuilt and
  signed the result, and Android's interactive installer installed and
  launched AntennaPod Studio alongside the original. A second request in
  the runner's text form had Claude correct a stray backslash in the
  rendered headline. Android installed the update in place. The installed
  APK's SHA-256 matched the signed output on the phone, and the corrected
  headline rendered on launch. Hatch's release bar and assistant entry
  still need verification.
- 2026-12-08: Automations tell the truth (branch fix/automations-truth, hatchd 0.8.6; the
  routing-gaps branch may also bump HATCHD_VERSION: take the next free number when merging).
  Measured on the S22 (build 227): a `once` play step said ok while Spotify only opened its
  search; an Instagram appOpened rule never fired (opens from outside Hatch's home are not seen)
  while Claude promised it would; a WhatsApp home card was invisible without notification access.
  - play (RulePhone.kt): ok only when the player's session is seen PLAYING/BUFFERING. After the
    screen intent, with notification access, the app's new session is asked to playFromSearch
    and checked. Otherwise `{ok:false, route:"opened", why}` (why: needs notification access /
    cannot confirm / not playing, plus the app's label); Automations words it ("Opened Spotify.
    Couldn't start the song without notification access"). `https://open.spotify.com/<kind>/<id>`
    becomes `spotify:<kind>:<id>` (core.mjs and RulePhone.kt musicUri); the ACTION_VIEW link
    played within 8 s on the S22.
  - appOpened anywhere (RuleWatchers.kt): with usage access, UsageStatsManager events every 2 s
    while the screen is on, on a "hatch-usage" thread; launchObservers then skip Android apps
    (one signal). CPU and battery cost needs measuring on the S22.
  - Never silent: RuleAccess.kt (has, of, needs, open, access.json for hatchd); HatchRules
    `has`, `needs` with usageAccess, `list` gives `access` per rule, a sync when Hatch comes to
    the front. hatchd: `accessNote` in every turn prompt, `turnNeeds` on Done as `allow`; the bar
    shows the first still missing with Allow (app/src/bar/allow.ts). Kit: `NeedsAccess`,
    `useAccess`, `accessLine`. Docs: miniapp-CLAUDE.md Rules and Phone data, SPEC 6.9, COPY.md
    bar.allow.*, automations.run.play.*, kit.needsAccess.*.
  - Tests: hatchd/test/ruleAccess.test.mjs (7), app/src/engine/test/allow.test.ts (4),
    packages/kit/test/needsAccess.test.ts (3). Kotlin: CI compile only. Phone checks: TESTING.md
    "Automations tell the truth".
  - Not done: the WhatsApp card that exists on the S22 is not rewritten; it gets NeedsAccess the
    next time Claude touches it (or ask "fix the WhatsApp card"). Spotify's media browser
    (route 2) still only works for Spotify's partners.
- 2026-12-08: One data layer (branch feat/one-data-layer; SPEC 6.6, 6.7, 6.10). No backward
  compatibility: old saved state is not migrated.
  - One Corestore per phone, owned by the Bare engine (`packages/bare/src/scope.js`, `engine.js`,
    `route.js`). Scopes: personal (the owner's devices; each app under its own namespace) and
    groups (one Autobase per group, many per app). Records `{v, at, by}`; put / update (field
    merge) / del; last writer wins per record. Paged reads (newest, oldest, id+prefix) on a
    time index; totals (count, sums) kept in the view; window totals walk the index only.
    Blobs on Hyperblobs. Engine deletes old `LOG.old.*` files on start (keeps 3).
  - Kit: `useData`, `useList`, `useRecord`, `useTotals`, `useGroups`, `useGroup`,
    `useOpenTarget`, `GroupSwitch`, `InviteButton`, `GroupStart`, `DevicesSection`;
    `hatch.data(scope?)`, `hatch.groups`. A JS cache per collection with optimistic writes.
  - Own devices: Home settings, Your devices: Add a device (code + QR), Join my other device
    (paste), Take out (moves the personal scope to new keys).
  - Intents: app.json `handles` {invite, open, share}. JoinActivity opens the app on the joined
    group; notification taps open the record (`notify({open})`); ShareToActivity takes Android
    "share to" for apps that declare the type. hatchd checks re-validate (`handles.mjs`).
  - Rules: `data` states ask the engine for totals, `write` steps put records as the rule's app,
    `data` triggers fire on engine change events. They share the one engine process.
  - Deleted: useShared / useSharedList / useSharedText / useStore, hatch.shared, hatch.store,
    hatch.data.collection and its JSON-lines store (DataStore keeps only grants), hatch.group,
    useGroupList, the host "Add someone" sheet, yjs and lib0, the app's old shims.
  - Cross-app reads (`useList(c, {app})`) are isolated in `records.ts` (`ctxFor`) and
    `HatchDataModule.mayUse`, to be replaced by `uses` + connect.json (design/DEPENDENCIES.md).
    Rules' optional `app` field is the same coupling and goes with it.
  - Measured on the Mac (loaded by other agents, not phone numbers): engine put until readable
    7 to 50 ms median over runs (p95 29 to 231 ms, n=200); first page of 50: 0.6 to 2.1 ms;
    stored total 0.08 to 0.17 ms, 7-day window total 0.30 to 0.55 ms; device join on the local
    testnet 242 to 399 ms; kit write visible in a list 0.02 to 0.04 ms median (fake engine).
    Phone numbers: needs measuring (TESTING.md).
  - Tests: packages/bare/test 38 pass (data.test.js, engine, process, share, link, examples);
    kit records.test.ts 8; hatchd handles 3, rules 12, harness and review pass.
  - Not run on a phone: all of it (Kotlin compiles only in CI). See TESTING.md "One data layer".
  - One-time import (manager 2026-12-08: the owner's phone has real data; never wipe):
    `packages/bare/src/legacy.js`. hatch.data collections, useStore / hatch.store, useShared /
    useSharedList / useSharedText / hatch.shared (Yjs, decoded in Bare) become records in each
    app's personal namespace; old groups keep their keys and members (upgrade op in scope.js).
    Marker `groups/imported.json`; old files are never touched. The after-update fix prompt
    lists each app's imported collections and fields. Tests: packages/bare/test/legacy.test.js
    (3: every old format, once only, old group with two members syncing after both update);
    hatchd/test/imported.test.mjs. The import ran in Bare on the Mac (yjs through
    bare-pack --imports); on the phone: needs checking (TESTING.md).
    Rules made before that name another app's old collection (`water.glasses` in an
    Automations rule) read that app's imported records (rules.ownerOf, resynced when the
    catalog arrives). Values too big for one record become JSON files the record points to.
    Not imported: old grants (`_grants.json` was per collection; the owner is asked again
    per app) and torn Yjs lines (listed in the report, as the old kit skipped them too).
- 2026-12-08: One way for apps to travel between phones: Share sends a link, the app comes over
  P2P from the sender's phone, and the sender's changes follow it (owner: "would be great if it
  was just an intent and it fetches over p2p"; then "app updates must also travel over P2P"; then
  "no backward compatibility ... delete superseded code"). Branch feat/share-link. SPEC 6.5, 6.10.
  - Link: `https://hatch.mempoolsurfer.com/a/<id>#<payload>`; `<id>` = 16 hex of the share
    core's discovery key; payload (fragment only) = base64url JSON {v, k: core key, s: secret,
    n: app name, f: sender}. 235 characters for "Tip Splitter" from "Jorik".
  - Bare (packages/bare/src/shares.js, in the groups process): one Hypercore per shared app,
    each version appended as sealed 64 KB chunks plus a sealed header (secretbox, key from the
    link secret); versions older than the previous one cleared. Calls (Hatch only, apps refused):
    shareApp, shareList, shareStop, sharePeek, shareFetch, shareFollow, shareFollowGet,
    shareFollowSet, shareFollowList, shareUnfollow; events shareProgress, shareUpdate.
  - Group apps now travel the same way: the group's `app` record is {link, version, name}; the
    creator serves the app on its link; members fetch and follow it. Removed: the group blob path
    (engine getApp, setApp with bytes, the sha256 check, the copy on move), GroupApps.kt (its
    member-side update and Undo now live in SharedApps.kt for both), app.json "group" state
    (the engine's bind keeps group to app).
  - Removed: Send to nearby phone (Share.kt send sheet and receiver, the reserved
    `dev.hatch.share` service, `hatch.share.sendNearby`, COPY send.* and home.menu.send). Why:
    Share covers phones far away, and Share as file through the share sheet includes Quick Share
    for the phone next to you with no internet, with no Hatch code. `hatch.nearby` for apps stays.
  - Native: SharedApps (pack, serve, share sheet text, publish after each change for apps that
    are shared or have a group, installFromLink, follow, update with Undo, fork stops following,
    engine started on foreground when anything is shared or followed, catch-up counts shares),
    ShareLinkActivity (`/a/` App Link), JoinActivity installs through the link in the group.
  - JS: `hatch.share.shareLink(appId)`; home's menu and the A1 grid: Share, Share as file; Home
    settings shares home by link or file (a home from a link is offered, never followed).
    Strings: COPY.md "Sharing by link". site/a/index.html.
  - Measured (Mac, local HyperDHT testnet): 1 MB fetched between two engines in 390 to 1291 ms
    over runs; 3 MB between two Bare processes in 644 to 1669 ms; a new version noticed by a
    follower 61 to 82 ms after the sender appended it. Default app packages (.hatch zips with
    dist): tip-splitter 2.8 KB, hello 4.2 KB, trip-split 5.7 KB, torrent 8.3 KB, home 67 KB. On
    phones over the real DHT: needs measuring (TESTING.md).
  - Found on the way: a follower reading the header of a version the sender had just cleared
    waited until timeout; the sender now keeps the previous version too.
  - Tests: packages/bare/test/link.test.js (4), share.test.js (7: fetch, wrong secret, wrong id,
    new version same link, sender offline then back, stop sharing (followers hear it, new
    fetches STOPPED, also after a restart, sharing again is a new link), authenticity (another
    writer with the whole link cannot feed a follower), follow + update + restart + unfollow,
    two Bare processes, apps refused), engine.test.js (a group's share is its own and only the
    creator serves it; known sender names; removing a member rotates the group's share: the
    removed phone gets shareStopped and STOPPED, the rest get the next version on the new link,
    the moved group refuses the app, the direct link still works). share.test.js and
    engine.test.js passed 5 of 5 runs each alone and 3 of 3 each with six files running at once.
  - Kotlin is not compiled here (no Gradle run locally); CI's build is the first compile.
  - Owner to do: Caddy must serve `/a/*` with `a/index.html` (like `/j/*`). assetlinks.json needs
    no change.
  - Security and lifetime (owner: "think hard about the security model and make it good";
    lifetime "something smart and reasonable"):
    - Each group has its own share of the app (own core and secret, shares.json key
      `<appId>~<groupId>`), separate from the direct link. Removing a member rotates it
      (shares.rotate: same version on a new core and secret for the new group, old one stopped);
      remaining members follow the new link from the group's `app` event; the removed phone
      gets "No longer updated". A moved group refuses shareApp/setApp (`MOVED`). Direct links
      are untouched.
    - Authenticity: receivers open the core by the key in the link, so only blocks signed by
      the sender's core key are accepted. Test: someone with the whole link (secret included)
      cannot append to that core, and a core of their own sealed with the same secret on the
      same topic never reaches the follower; the real sender's next version still does.
    - The sender's name in a link is a claim: shown as the sender only when it is the name of
      someone in a group on this phone (sharePeek returns `known`); otherwise "Someone shared
      ..." plus "The link says it's from Jorik. Hatch can't check that.", and the app is
      installed with no "From" name.
    - Links live until Stop sharing (like a sent file). Long-press menu "Shared links" (only
      while the app has a link): "Shared since ...", Stop sharing. Stop drops the secret,
      appends a sealed "stopped" header and clears every version; followers end with
      shareStopped and show "No longer updated"; new fetches get STOPPED ("They stopped sharing
      this app."). The stopped core is kept 30 days so offline followers learn it, then purged.
      Not in the A1 grid menu: an Android alert holds at most three buttons.
  - Not done: no always-on copy, so a link only fetches while the sender's engine runs (on
    screen, 2 minutes after, catch-up minutes). Followers are not counted.
- 2026-12-08: Examples worth showing (owner: "the examples on the website are not that
  inspiring. It just seems like toy bullshit. The same with the standard apps"). Branch
  feat/inspiring-examples. design/EXAMPLES.md decides the examples (money saved, personal,
  only on the phone, social with no server, rebuilding Hatch itself) and marks today /
  partly / coming against the code.
  - Site: hero makes Budget from the bank's notifications; "Stop paying for little apps" (Budget,
    Habits, Gym, Cycle, Pills, Spanish, each with what it replaces); "Rebuild Hatch itself" as a
    before/after pair (default home -> life stats home: sleep, steps, money left, days to
    Lisbon, next event, habits; new phone.js scenes `before`/`stats`) with where each number
    comes from; "Or another launcher entirely" (text-only home, scene `words`; more asks, screen
    time marked coming); the change/undo scenes use Budget ("Add a chart of this week"); rules
    are Uber, spending over £150 a week, pills, meetings -> DND, battery at night, Sunday tidy;
    "With friends. No server." (chores, trip, 5-a-side, shopping, book club, party chat); Pass it
    on is share-by-link (Chores). The "make the bar smaller" scene is gone. Checked in
    headless Chrome at 1280 and 390.
  - Tour: first-app ideas are habits, budget, gym log (no 8-ball, no packing list); hello tiles
    match; rules scene is the ride (Uber), spending, water; Yours says share with a link; the
    home step says home is yours to rebuild. Bug (owner, build 227): typing in the practice bar
    hid Next behind the keyboard; Next and the bar now ride on the keyboard (same sum as
    HatchBar.tsx: reported height + nav bar inset, minus any window resize) and a tap on empty
    space closes it. Needs a look on the S23.
  - Shipped apps: cut hello (A1 worklet probe), tip-splitter, udp-ping, ble-scanner, torrent and
    nearby-chat from `bundle:defaults` (the examples stay in examples/ for tests); ship chores and
    shopping-list next to trip-split and group-chat. Phones that have the cut apps keep them
    (DefaultApps only installs missing ones; no migration). SHIPPED_APPS in onboarding/flow.ts
    now matches the shipped list, with a test that keeps it in step with package.json (it had
    missed the shipped examples, so a fresh install counted them as the owner's own apps).
  - Proposed, not built (EXAMPLES.md): a Budget default app (bank notification parsing), a
    Habits default app, a ready-made "Today" home variant in home Settings, screen time
    (UsageStats, native), a send-a-text rule step (native, sensitive permission).
- 2026-12-08: Routing gaps from 12 prompts typed on build 227. Branch fix/routing-gaps. hatchd 0.8.5.
  - "open gym" took an 18 s turn that said "tap the Gym icon". Now the bar (home and in-app,
    typed or spoken) opens an app at once with no Claude turn when the words are an open and
    the name confidently names one app (app/src/runtime/openIntent.ts, rule in SPEC 4.0; "start a
    pomodoro" is never an open). Home's own exact-name interceptor (barSearch.ts) still runs after it.
  - The agent can open apps: an `OPEN APP: <id>` line (HATCH_NOTE), resolved like REMOVE APP,
    stripped from the answer, sent as `done.openApp`; the asking window opens it (client appOpener,
    so it grows out of the pill on home) and the conversation sheet does not open (opensChat).
  - HATCH_NOTE: the agent may read each app's .hatch/usage.json day totals (s, ms) for "which app
    do I use most", never the rest of the file. Note: this sends those totals to Claude, beyond
    SPEC 4.4's "only as the improve digest"; SPEC 4.0 says so.
  - Sharing: HATCH_NOTE now describes Share as a link (de256e6, feat/share-link) and Share as
    file. The agent had read "Send to nearby phone" from home's menus.tsx; that label goes with
    feat/share-link. If this lands first, the agent describes a Share item the menu does not have
    yet.
  - Bottom of apps (Budget: FAB over the empty state, a button under the bar): a FAB inside a
    scrolling Screen was absolute inside the ScrollView content, so on a short screen it sat over
    the content. Now a FAB anywhere in a Screen hands itself to the Screen, which floats it above
    the bar and pads the content above it; new `Screen footer` pins buttons above the bar
    (barInset.ts screenBottom, tested). miniapp-CLAUDE.md: FAB/footer, and a "Clear of the Hatch
    bar" checklist line. Needs a look on the phone with a generated app.
  - hatchd/test/routing.mjs: opt-in real-Claude routing check (TESTING.md "Routing check").
- 2026-12-07: Build 222 fixes (owner phone, APK 222). Branch fix/build222-nits.
  - "whats happening tomorrow" on home answered as a chat but showed Undo and no sheet: the
    turn committed home/ with `git add -A home/`, which swept in home/layout.json (uncommitted
    by design, saved as the owner drags). A commit made done.style "dispatch", so the bar showed
    Undo and opensChat never fired. Now a turn commits its own folder only when it changed it,
    and leaves home/layout.json and PREFERENCES.md out when it left them as they were
    (git.unchangedSince, commitPaths leaveOut). The client also drops any commit on a
    done.style "chat". Tests: harness conversations section (dirty layout, no commit, no commit
    in chat.jsonl), client.test.ts.
  - Home squashed into the top half by the "New: a tour of Hatch" card: WhatsNew's kit
    ThemeProvider renders paper's PortalHost, a flex: 1 View, as a flex sibling of home in
    HomeHost, so home got half the height. The card is now its own full-screen touch-through
    overlay (absoluteFill, box-none) outside the provider, floating just above the bar with its
    own shadow, drawn before the bar so the bar and sheet sit above it. Answering (Not now or
    Show me) is final in storage and in the JS instance (onboarding/offer.ts); it also hides on
    return to the front if answered in another window. Tests: runtime/test/whatsNew.test.ts.
    Needs a look on the S23.
- 2026-12-07: The agent decides, nothing guesses before it (owner bug: "whats happening tomorrow"
  in voice mode started building an app; owner rule: "just hand the question off to the agent and
  let it decide what to do"). Branch fix/questions-chat.
  - Removed: hatchd/src/classify.mjs (keyword rules, Haiku classify, styleByRules, isTalk,
    isHatchUiRequest), the theme keyword route and its Haiku patch call (theme.mjs keeps
    validation and history), the quick-rule keyword route (#ruleTurn), the choose row, and
    hatchd/test/ui.test.mjs.
  - Kept: exact action phrases (tryAction: the app's own declared words, not a guess), pick
    "new" from the client (an explicit choice), the `AUTOMATION:` line, theme.json validation and
    history (correctness: only DESIGN.md knobs reach every app, and the look has its own Undo).
  - On home every request is one turn of the Hatch agent (engine.mjs HATCH_NOTE, home's session,
    fresh per bar request): answer, new app in ../<id>/, home, ui.json, theme.json, another app,
    rules.json, REMOVE APP. A new folder with an app.json is adopted as a new app (appCreated at
    its app.json write, manifest filled, moved if it is a removed app's id), checked as new (render
    wait, appReady, look-over), committed with Hatch-Apps, removed on stop or failed checks
    (closeApps). Inside an app the app's agent answers or changes (ANSWER_NOTE).
  - Style: started is neutral (null, "Thinking…"); {type:"style", style:"dispatch"} at the first
    file write; done.style "chat" when only an answer (no checks run then), else "dispatch". The
    client opens the conversation sheet for a turn that ends as a chat (within 10 s of its end).
  - Tests: harness sections rewritten for the agent (fake agent in fake-claude.mjs decides by the
    words); "whats happening tomorrow", "what's on my calendar tomorrow", "how did my water go
    this week" reach the agent untouched and end as chats with no app; an explicit make ask and a
    yes in the chat make a new app; a stopped half-made app is removed.
  - Open: home turns run one at a time (home's queue), so a new app made on home blocks the next
    home request until it is done (before, new apps ran in their own queue). Needs a feel test on
    the S23. rules.mjs looksLikeRule/strongRule/isQuestion and S.choose* strings are now unused.
- 2026-12-07: The tour, onboarding that teaches by doing (owner: "a beautiful onboarding process,
  explaining the features etc. Should be visual and interactive. Real premium experience").
  Branch feat/onboarding. SPEC 5 rewritten; COPY.md 1 "The tour"; phone checks in TESTING.md.
  - Flow (app/src/onboarding/flow.ts, pure, tests in app/src/runtime/test/onboardingFlow.test.ts):
    hello, files, talk, change, actions, rules, rescue, yours, signin, extras, home, first. Setup
    steps hide themselves once done; Skip jumps past the scenes to the next setup step; the step
    is saved (SecureStore) and resumed; back goes one step back.
  - Interactive: the practice bar (PracticeBar.tsx: the real bar's wave, hold charge, Listening
    tint, Done sweep and Undo chip, on the real recognizer; mic asked on the first hold; tap to
    type; nothing sent), a live Water card whose look changes by chip or by voice with a version
    wash and Undo (scenes/change.tsx), an action run from a pretend phone's bar, When/If/Do rule
    cards with the notification they cause, a tappable rescue tile, a home that fills in, and the
    finale's three ideas or your own words (a real `ask(..., 'new')`).
  - Real setup folded in: files (required, before the engine), the engine downloads during the
    scenes with its progress in the lifted wave, sign in waits for the engine, notification access
    in the rules scene (optional), Add the rescue tile (optional), extras = notifications, nearby,
    install apps, never sleeping (camera, location, contacts dropped: apps ask when they need
    them), set as home. Every grant is the system's own prompt or screen.
  - Look: ThemeProvider fixed (like the rescue), Backdrop.tsx (three drifting radial colour fields
    in one Skia canvas), the one HeroWave, rising/floating pieces, pill progress dots.
  - Fresh install = no onboarded flag and no apps of the owner's own (shipped apps do not count).
    No flag but own apps: marked onboarded, straight home. Existing users (flag set) are never
    walked through it; they get one "New: a tour of Hatch" card on home (WhatsNew.tsx, HomeHost).
  - Show the tour again: rescue screen, home Settings row, `hatch.launcher.system.showTour()`
    (sdk/hatch.d.ts, miniapp-CLAUDE.md). It sets a flag and opens MainActivity via LauncherApps
    (no native change); Grid shows the tour, with done setup steps and the extras hidden.
  - Not run on a device or emulator (no Gradle here); no Kotlin changed. Needs measuring on the
    S23: frame times of the scenes and the backdrop; the finale's fit on smaller screens.
- 2026-12-07: site/ examples and rules (owner: "more impressive examples and the rules stuff").
  Branch site-examples-rules, held until feat/triggers lands. New sections: real apps the owner
  made, each as said sentence and result (Wean Off, Tip Splitter receipt camera, Welcome Home,
  the cyborg home and Undo, BLE Scanner, Trip Split, plus a list); "Use it without opening it"
  (new phone scene `gym` in phone.js: "Log a set of squats", "Same again", SPEC 6.8); "Your phone
  does things when things happen" (SPEC 6.9 rules as When/If/Do cards from the owner's examples,
  the trigger and step kinds, rules in apps, the editable Automations app, per-app asks); the
  rescue tile, self-update keeping changes and on-phone data under "Oops? Go back". Owner deploys.
- 2026-12-07: Rules, Tasker for every app (SPEC 6.9 rebuilt from first principles, branch
  feat/triggers). A rule is data: when (one event) + if (states) + do (1 to 8 steps), run by
  Android with no screen.
  - Shared core: hatchd/src/rules/core.mjs (validation, capabilities, words, next fire, sun times,
    notification match), used by hatchd and by the host (packages/kit/src/rules.ts). Unit tests in
    hatchd/test/rules.test.mjs (sun times against published tables).
  - Where rules live: each app's `rules.json` (written by Claude, checked with the turn, the fix
    round sees the errors; removed with the app; Undo is git), compiled by hatchd into
    `files/hatch/rules/code.json` (prints @@hatch:automations); and runtime rules an app sets from
    code (`hatch.automations.set`, native `rules/runtime/<app>.json`).
  - The bar: rule words go to one Haiku call (hatchd/src/rules.mjs), written into the owning app's
    rules.json and committed there (the app it was said in, else the new default app Automations).
    "change it to 10pm", "stop the water nudge", "what automations do I have?", places not saved
    yet, "can't" for what Android does not allow. A rule that needs new code becomes a normal turn
    that writes the action and the rule. Old `AUTOMATION:` lines still become rules.
  - Android (modules/hatch-engine Rules.kt, RuleWatchers.kt, RulePhone.kt, Subs.kt, Sun.kt,
    HatchRulesModule.kt; replaces Automations.kt): one exact alarm for time/once/interval/sun/
    calendar; Play services geofences for places; Wi-Fi via a network PendingIntent plus an
    in-process callback; a Bluetooth ACL receiver enabled only when needed; power, screen,
    unlock and headphones in-process; notifications posted AND updated, ongoing ones included,
    fired once per notification until it is gone, with a regex number match; apps opened from
    home (Launcher.launchObservers); data appends; app events. Steps: action (headless React),
    notify (with Stop this), write, open, speak, play (media session, media browser, play-from-
    search intent, tap notification), dnd, ringer, volume, torch, timer, alarm, emit, claude.
    Limits: cooldown 1 min for events, 30 runs/hour/rule, 120/hour total, chains of 3. Run log
    rules/runs.jsonl (300 lines). Switches are native (state.json), newest of switch and
    rules.json onAt wins.
  - Background Claude (`claude` step): hatchd ruleTask, an auto turn with a Hatch-Rule trailer, at
    most 3 a day (rules/claude.json); the notification says what changed, with Undo.
  - Permissions: new grants auto (received apps), auto:phone, auto:place, auto:apps,
    auto:claude, auto:manage (Grants.kt, Copy.kt). Received apps never get auto:claude or
    auto:manage and never run actions. Asked when the app opens (askPending) or with Allow in
    Automations; Android settings are shown, never switched (needs/openSettings).
  - Automations app (apps-default/automations): rules grouped by app, switch, Run now, last run
    and why, recent runs, Allow, places ("Save where I am"), setup card. Home Settings links to it.
  - Migration: the old automations.json moves into the Automations app's rules.json once.
  - Owner's acceptance example (harness): "start playing 'get out of bed bitch go' when the uber
    is 2 minutes away" makes a notification rule on com.ubercab with match "(\d+)\s*min",
    number <= 2, and a play step on Spotify at volume 80, with no code.
  - Not compile-checked locally (no Gradle here): the Kotlin builds only in CI. Not run on a phone.
- 2026-12-07: Getting fixed after a Hatch update (owner: "malleable front end ... we could easily
  break stuff that someone else has coded on top, so you should have a fallback to just like open
  a Claude and fix it with a very clear screen that getting fixed"). Branch feat/getting-fixed.
  SPEC 3.3 "Getting fixed after a Hatch update". HATCHD_VERSION 0.7.9.
  - Detection: EngineV2.kt now passes HATCH_APK_VERSION (versionCode) and HATCH_APK_STAMP
    (lastUpdateTime); hatchd/src/afterUpdate.mjs compares them with
    $HATCH_PRIVATE/after-update.json (Termux engine: hatchd VERSION). New APK: every app's commit
    is noted before updateDefaults (for "Go back to before the update"), then, after the login
    check, every app is built and checked again (engine.checkApp: the normal #checks with a
    render-only self-test; waits up to 20 s for the phone to offer self-tests, needs measuring on
    the S23), home first. Received apps and apps with no index.tsx are skipped.
  - Fix: engine.fixAfterUpdate, one turn in the app's session (prompt names the version and the
    errors, keeps the owner's changes, home: not layout.json), queued with #enqueue (home's first
    in line), normal checks and fix rounds, commit "Fix after the Hatch update" with Undo. One
    automatic fix per app per update (attempts persisted; a fix cut off by a restart counts and
    shows "stopped before it was done"). Crash on screen within 24 h (appCrashed from the hosts,
    or a failed `rendered` with no turn waiting; reports about an older bundle seq and apps the
    run has not checked yet are ignored) starts the same fix once; after that the screen says it
    failed. Signed out or out of usage: state needs, the attempt is not used.
  - Go back to before the update: only when the noted commit differs from now (git diff) and
    still builds (bundled from git in <root>/.goback/<id>, removed after); then a normal
    engine.restore (Go back with Undo), state reverted.
  - Screen: app/src/fixing/GettingFixed.tsx (ThemeProvider fixed, nothing from home/ui.json/
    theme.json). HomeHost shows it instead of SafeHome while home's item is checking, fixing,
    failed or needs; MiniAppHost instead of the crash screen. Live status from hatchd's
    updateFix items (the fix turn's tool lines). Home: Use the shipped home for now (cancels the
    fix, then rescue.resetHome), Rescue, Open an app (plain A to Z rows). App: Close. Failed:
    Try again, Go back to before the update, Rescue (and Sign in to Claude when signed out).
    Hosts reload when the item turns fixed or reverted.
  - Protocol: checkAfterUpdate -> checkedAfterUpdate (also broadcast with requestId null when the
    start-up run ends: the updater can wait for it), updateFix (request, broadcast, hello),
    retryUpdateFix, undoUpdate, appCrashed. client.ts: reportCrash, retryUpdateFix, undoUpdate,
    checkAfterUpdate, updateFixOf; useEngine.ts useUpdateFix.
  - Tests: harness section 23 (afterUpdateRun): version change with broken home and app, fixes
    home first, passing apps get none, restart starts no second fix, crash within the window fixes
    once then fails (no loop), received app never fixed, failed fix with Try again and Go back,
    checkAfterUpdate. client.test.ts "getting fixed". sdk/miniapp-CLAUDE.md "After a Hatch update".
  - Not done / unsure: the APK updater itself (another agent) should call checkAfterUpdate or
    just let the new hatchd detect the version; the start-up run rebuilds and typechecks every
    app (time on the S23 with many apps needs measuring); no phone test yet.
  - Phone check: install a build with a changed versionCode while home has an import the new kit
    lacks: home shows "Fixing your home screen" with live steps, then reloads by itself; Changes
    has "Fix after the Hatch update" with Undo.
- 2026-12-07: Hatch updates itself (owner: "auto updating ... the actual APK"). Branch
  feat/self-update, not pushed. SPEC 10 "Self-update". Fixed core.
  - CI: `version.json` (versionCode, versionName, commit, apk, sha256, size, builtAt) uploaded to
    the `latest` release after hatch.apk (scripts/release/version-json.mjs). Asset names unchanged.
  - Native (modules/hatch-engine): SelfUpdate.kt (check, download, verify, install, state),
    UpdatePolicy.kt (pure rules), HatchUpdateModule (JS "HatchUpdate": status, checkNow, installNow,
    openAllowSettings, takeUpdatedNote), UpdateWorker (WorkManager: already a dependency of this
    module for Nightly), UpdateInstallReceiver. Manifest: UPDATE_PACKAGES_WITHOUT_USER_ACTION.
  - Check every 4 h (any network) and on foreground at most hourly. Download only on unmetered
    networks unless Update now (APK measured 177,449,605 bytes on 2026-12-07); resumable; refused
    unless sha256, package, versionCode and signing cert all match. Install with a PackageInstaller
    session asking for no user action, only when hatchd says not busy and the screen is off (Update
    now skips the screen). hatchd status gained `busy` (HATCHD_VERSION 0.7.9).
  - Rescue: a "Hatch version N" row with Up to date / Update to N / Allow. Bar: "Hatch updated"
    once after an update. No UI in apps/home; miniapp-CLAUDE.md says the updater is fixed.
  - Tests: app/src/runtime/test/selfUpdate.test.ts against modules/hatch-engine/selfUpdate.vectors.json
    (the TS twin of UpdatePolicy.kt; the Kotlin is compiled by CI only), harness status.busy checks.
  - Phone check (needs the S23): install this build over adb, allow "Install unknown apps" for
    Hatch when the rescue row asks, push any later commit to main, then lock the phone: within
    the next check (or open the rescue and tap Update to N) Hatch should update with no tap.
    `adb logcat -s HatchUpdate` shows each step. Whether the first update needs a tap after an adb
    install, and how long the 177 MB download takes, need measuring on the phone.
- 2026-12-07: Claude removes an app when asked (owner: in "Gym", "Delete it please" got "press
  and hold its icon on your home screen and choose Remove"). Every removal can be undone.
  - Turn signal: one line `REMOVE APP: <app id | this | name>` at the end of the reply, like
    `AUTOMATION:` (sdk/miniapp-CLAUDE.md "Removing apps"; claude.mjs system line says it too, so
    warm sessions that once refused learn it). hatchd strips the line from the answer and chat.
  - Allowed: this app, or another of the owner's own apps; never home; never a received app from
    another app (a received app may remove only itself); never an app another turn is changing;
    never in an overnight pass; only an app with a commit. Otherwise Done says "Couldn't remove X".
  - engine.mjs: removing the turn's own app skips its checks and look-over, puts it back to its last
    commit, deletes its files into the turn's one commit (`Hatch-Summary: Removed Gym`; other apps
    removed join `Hatch-Apps`). .hatch/ (chat, session, grants), dist/ and node_modules/ wait in
    <root>/removed/<id>/ (apps.stashLeftovers) and come back on any restore (unstashLeftovers,
    merged). useStore/useShared/hatch.data are in Hatch's private storage by app id, untouched.
    newAppId never reuses a removed app's id. done carries `removedApps` and `line: "Removed Gym"`.
  - Undo / Go back: unchanged restoreTo; git.linkedCommits now finds commits by their Hatch-Apps
    trailer even when they did not touch the app's folder ("remove Gym" asked on home, or a turn
    in water that only changed home: Undo there used to miss it).
  - Bring back: `recent` carries `removed` (git.removedApps: deleted <id>/app.json not back since);
    the home sheet shows "Recently removed" rows "Bring back Gym" (restore to the removal's parent).
  - Press-and-hold Remove on home now goes through hatchd (`{type:"removeApp"}`, same removal as a
    commit, `appRemoved` broadcast) so it can be brought back; native deleteMiniApp stays the
    fallback when hatchd is not connected.
  - Bar: the removed app's own window plays Done "Removed Gym" with Undo, then closes when Undo's
    10 s are up (or at once when it finished unseen); other removed apps' windows close at once.
    appStatus posts no ready line or notification for a removed app.
  - Home rules: "delete/remove/get rid of ..." on home is a home turn (after automations get
    their look), not a new app.
  - Tests: harness section 22 (removeRun), appStatus.test.mjs. HATCHD_VERSION 0.7.8.
  - Phone check: in an app say "delete it please": Done "Removed <name>", Undo brings it back
    with its chat; after 10 s the window closes and the icon is gone; swipe up on home: "Bring back".
- 2026-12-07: The rescue, a protected core (owner: "if things go really skew, there should be a
  reset somewhere... a protected core that can definitely be used to get out of jail free").
  On main. SPEC 3.3.
  - Ways in: Quick Settings tile "Hatch rescue" (RescueTileService, declared in
    modules/hatch-launcher's own manifest, vector icon in its res/), the silent 3 s hold on the
    home bar (now opens the rescue; the old in-home menu only if openRescue is missing), and
    "Rescue" in the fallback home and its menu. No compiled settings screen exists (settings live
    in apps/home), so there is no settings entry. The screen offers to add the tile (Android 13+
    system prompt; older: a one-line how-to).
  - Screen: RescueActivity (declared by withHatchLauncher.js, own task, not in Recents) shows
    "HatchRescue" (app/src/rescue/Rescue.tsx) in the shared instance with ThemeProvider `fixed`
    (ignores theme.json and the wallpaper). Undo, Reset home screen, Reset the look, Android's
    home screen, Close. Actions in app/src/rescue/actions.ts: engine first, native fallback.
  - hatchd 0.7.8: `resetHome` (defaults.resetToShipped) and `resetTheme`; harness section 21.
  - Phone check (needs a CI build): add the tile, break home (hide the bar in ui.json), tap the
    tile, Reset home screen, then Undo; Reset the look and its Undo; Android's home screen.
    Measure how long the tile takes to show the screen on a cold process.
- 2026-12-07: Conversations on home, chat or dispatch (owner: "I can't see past conversations
  on the main screen... The agent should decide at the start of the conversation whether to
  open an interactive chat or to just dispatch"). App side only; hatchd adds the contract in
  parallel (`started.style`, prompt `style: 'chat'`, `{type:'conversations'}`, windowed `chat`).
  - Home sheet: "Conversations" (last 7 days, hatchd filters) above "Recently made": title, then
    "App · 2 h ago", a small live wave while running; hidden when empty. Tap: that conversation's
    chat in the same sheet (start..last of the app's chat), back arrow and Back to the list.
  - A turn that starts with style 'chat' from the bar on screen opens the sheet on its app at
    once (home: only its conversation); dispatch turns stay in the bar as before.
  - Reply field at the bottom of the sheet in chat mode: a chat turn to the same app ("home" for
    home conversations); the sheet rides on the keyboard. New conversation still works (in one
    conversation's view it starts an empty one).
  - Helpers and tests: app/src/bar/conversations.ts, app/src/runtime/test/conversations.test.ts.
  - Phone check: needs the hatchd side; then ask a question on home (chat sheet opens), reply in
    it, close, swipe up on home and find it under Conversations.
- 2026-12-07: One request may change several apps (owner, after "Wean Off" declined to add
  home screen buttons because the guide said home requests are turns on home). No widget
  system: any turn may edit the owner's other apps in `../<id>/`, home included.
  - Guide: sdk/miniapp-CLAUDE.md "Changing other apps" (minimal changes, follow and update the
    other app's NOTES.md, layout.json only to place what was asked, never touch received apps;
    a received app's turn changes only itself). claude.mjs's system line says the same, per app.
  - Engine (engine.mjs): git status + content snapshot before Claude (git.dirtyFiles), changed
    app folders after (appsChangedBetween), each checked like the app (#checksAll: bundle,
    render or self-test, typecheck), fix rounds name the failing app, a final failure reverts
    all of them exactly (revertToDirty keeps home's uncommitted layout.json). One commit with
    `Hatch-Apps:`; history items carry `apps`; done/restored carry `apps`; the other apps' chats
    get the turn. Go back/Undo from any of them takes all back (#linkedRestore: restoreTo when
    nothing else changed the app since, else a reverse patch, else left alone). Changes refused
    and put back: from or to a received app, a folder that was not an app, an app another turn
    is changing; overnight passes stay in their own app. Watchers of touched apps wait for the checks (no half-written home reloads).
    appStatus: `touching` marks other apps working; ready when kept, cleared when put back.
  - API: `hatch.apps.action(appId, action, params)` (runtime/appsApi.ts, same headless runner
    as the bar; received callers and targets refused; a no-op in test runs). Home reads the
    owner's own apps' collections without the ask (HatchDataModule.kt, needs the APK build).
  - Tests: harness section 20 (home button with action + data, both commit and rebuild; failing
    home reverts both and keeps the dragged layout; Undo and Go back revert all; received app
    cannot touch home or be touched; three apps), appsApi.test.ts, appStatus touching test.
  - Known gap: a turn cut off by a hatchd restart puts its own app back, but changes it made to
    other apps stay uncommitted until the next turn or Go back on them (the snapshot is not kept
    across restarts).
  - Phone check: in Wean Off, ask again for buttons on the home screen; expect home to change
    with the buttons, both in Changes, and one Undo removing both.
- 2026-12-06: The site deploys itself from GitHub main (pull-based; GitHub holds no server credentials).
  - apps-box runs `hatch-site-deploy.timer` every 2 minutes as user op. It starts
    `hatch-site-deploy.service`, which runs `/usr/local/bin/deploy-hatch-site deploy`.
  - Each run reads main with `git ls-remote`. When main moved, it does a shallow, blob-less fetch
    into `/home/op/hatch-site/repo.git` and compares the tree of `site/`. Commits that do not touch
    `site/` deploy nothing. When `site/` changed, it extracts only `site/` into
    `/home/op/hatch-site/releases/<sha>/`, writes `version.txt` (the main sha), and rsyncs the
    release into `/var/www/hatch` (`--delete --delay-updates`). Caddy is unchanged. The last 5
    releases are kept.
  - Safety: a tree without `site/index.html` or `site/.well-known/assetlinks.json` is refused. A
    tree without `site/blog/` keeps the served blog. Only `site/` is ever deployed.
  - Live version: https://hatch.mempoolsurfer.com/version.txt
  - Status: `deploy-hatch-site status`, `systemctl status hatch-site-deploy.timer`,
    `sudo journalctl -u hatch-site-deploy.service -n 50` (each deploy logs its sha).
  - Preview: `deploy-hatch-site deploy --dry-run` lists what would change; nothing served changes.
  - Roll back: `deploy-hatch-site rollback` serves the previous kept release, or
    `deploy-hatch-site rollback <sha>` a given one. A rollback puts auto-deploy on hold so the
    timer does not redeploy main over it. `deploy-hatch-site resume` lifts the hold; the next run
    deploys main. `deploy-hatch-site deploy --force` redeploys main now.
  - Repo access: while the repo is private, the fetch uses a read-only deploy key that lives only
    on apps-box (`~/.ssh/hatch-site-deploy`, ssh host alias `github.com-hatch-site`, GitHub title
    apps-box-site-deploy). Once the repo is public, set
    `Environment=HATCH_SITE_REMOTE=https://github.com/JorikSchellekens/hatch.git` in the service
    (or change REMOTE in the script) and remove the deploy key.
- 2026-12-06: The resting line never crosses app text (branch rest-line). Owner's S22 Ultra,
  build 108: in Deep Focus a thin wavy line ran through the empty state's title and body at the
  bottom of the screen. Cause, from the source pulled off the phone: the app uses `<Screen>`
  (scrolling) with a `plain` EmptyState (no illustration, so the emptyArt fix below was not it),
  and its content is taller than the screen, so on first view the empty state sat at the bottom
  of the viewport. The resting line (HatchBar, 72 x 24 dp canvas, 16 dp above the navigation
  inset) is drawn over the app with no backdrop. `<Screen>` already padded its content bottom by
  useHatchBarInset() (navigation inset + 64 dp, constant: the same for the pill and the line),
  but that padding only clears the bar once scrolled to the end; mid-scroll, content passes
  under the line. Fix: the line sits on a full-width fade from the surface colour
  (bar/restScrim.ts), exactly the reserve tall: solid from the screen bottom to the top of the
  line's canvas, fading to clear over the last 24 dp; it fades with the line and takes no
  touches. Strength is home's ui.json `bar.restScrim` (0 to 1, default 0.92). Kit: the inset is
  a pure function (kit/src/barInset.ts) with tests that the reserve covers every bar state at
  rest and that Screen pads by it by default, scrolling or not. miniapp-CLAUDE.md: only a list
  an app scrolls itself needs useHatchBarInset(). Phone checks to do: Deep Focus with no
  history, wait 3 s for the line: the empty state's words fade out under it instead of being
  crossed; scroll to the end: nothing under the fade; the line still takes tap and hold; dark
  theme: the fade matches the background.
- 2026-12-06: Recents icon on One UI: cause found, no in-app fix exists (branch recents-icon).
  - Owner's S22 Ultra (One UI, SDK 36): every mini-app card in Recents shows Hatch's icon, with
    the right app name. Cause: Samsung's Recents is drawn by One UI Home, and One UI Home never
    reads the TaskDescription icon. In a decompiled One UI Home 18.0.00.67 (smali, targetSdk 37)
    the only TaskDescription calls are getLabel, getPrimaryColor and getBackgroundColor; there
    is no getIcon, getInMemoryIcon, getIconFilename or loadTaskDescriptionIcon anywhere. The
    card icon comes from its IconSource.getAppIconAndLabel(ComponentKey(task component, user)),
    which loads the application icon on a miss, and when a package has one launcher activity it
    reuses that activity's cached icon. So every task of dev.hatch gets Hatch's icon, whatever
    setTaskDescription passes (Builder or bitmap constructor, Icon or bitmap, before or after
    the first frame). This matches the S23 report after A1 (letter bitmap ignored).
  - Stock Android honours it. Launcher3 quickstep TaskIconCache uses the TaskDescription in-memory
    icon, then the icon file, and only then the activity icon; no same-package rule. Checked on
    the Medium_Phone_API_36 emulator (Pixel launcher), CI build of 43fc7ac: a mini-app task
    (MiniAppActivity, hatch://app/...) shows its generated letter icon, and a two-task probe APK
    (same package, bitmap constructor, a different android:icon on the activity) shows each
    task's own bitmap. No code change was needed for stock Android.
  - Options that would change One UI, none taken: activity-alias slots with their own
    android:icon are static resources (and One UI may still fold them into the single launcher
    activity's icon); Samsung's own task header has no other input. The only route that gives a
    per-app icon on One UI is one package per app (what Chrome does with WebAPKs): build, sign
    and install a small launcher-shell APK per mini-app. That is a large feature (install prompt
    per app, signing key on the phone) and needs an owner decision.
  - Change: MiniAppActivity's comment says this; SPEC 6 no longer promises an icon on One UI.
- 2026-12-06: Ready marks for apps made while away; EmptyState text never crossed (branch ready-markers).
  - Owner's S22 Ultra, build 108: a new app made while Android Settings was in front got no
    ready dot, no "is ready" notification, and home showed Undo 6 minutes later. Cause: on
    appReady the home bar opened the first look even with home in the background; Android
    started that MiniAppActivity behind Settings (never resumed), and MiniAppHost told hatchd
    "visible" on mount. hatchd then saw the app on screen when it finished (no ready entry)
    and a Hatch window in front (no notification). Fix: the first look opens only while a
    window of the asking instance is in front (client.ts visibleNow); MiniAppHost reports
    visibility from the activity's real resume state (HatchRuntime.isInFront +
    onAppVisible, runtime/appVisibility.ts). The bar skips Done and Undo for a Done it did
    not watch (bar/doneSeen.ts: window not in front, or the Done older than 3 s because
    paused timers ran late); before, the paused timers played Done and a fresh 10 s Undo
    on return. Test: client.test.ts plays the phone's sequence through the client,
    hatchd's AppStatus and the app window tracking.
  - EmptyState: the illustration is a clipped box above the words (explicit insets,
    kit/src/emptyArt.ts), the words a separate block. Off device the old layout showed no
    line either (react-native-web), so the line on the phone may come from the app's own
    code or the bar; needs the Deep Focus source or a phone picture to confirm. Tests:
    packages/kit/test/emptyState.test.ts and `bun run test:render`
    (research/premium/render/emptyState.check.mjs: 280/320/412 dp, font x1 and x2).
    Phone checks to do: request on home, go to Settings, wait for it: notification and dot;
    a request on home watched to the end still opens the first look with Done and Undo.
- 2026-12-06: Drawer letter scrubber fixed; built-in app updates merge with the owner's changes.
  - Scrubber (owner on the S22 Ultra, build 107: "Clicking the small letters on the [drawer]
    doesn't work"; adb taps on S and M and a slide M to S left the list at 1Password). Cause:
    the kit LetterScroller measured itself with measureInWindow at layout. The drawer is always
    mounted and slides in by translateY (index.tsx), and a transform never lays out again, so the
    measure was one window height too low: every touch read as above the first letter, picked
    "#" and jumped to the top. Fix: home now owns its scrubber (drawer.tsx Scrubber,
    letterScrub.ts), an RNGH pan (minDistance 0, worklet callbacks, scheduleOnRN) that reads y in
    its own coordinates, so the list scroll and pull-to-close never get its touches; one light
    haptic tick per letter; a jump to a section not laid out yet scrolls to an estimate and tries
    once more (onScrollToIndexFailed was a no-op). The kit LetterScroller (kit Drawer) takes its
    origin from the touch (pageY - locationY). Tests in drawerGesture.test.ts (the adb bounds).
    Reaches the phone as a home update (no new APK needed for home), through the merge below if
    the owner changed home.
  - Built-in app updates (defaults.mjs) no longer skip an app the owner changed: three-way merge
    per file (git merge-file --diff3; base = newest version in the app's git history whose blob
    hash Hatch shipped). Clean merge: engine.resolveUpdate runs the checks and a self-test render
    (0 taps), then one commit "Hatch updated your home screen" (Hatch-Merged trailer). Conflicts:
    one Claude turn (HATCH_MERGE_MAX_MS, 180 s) resolves the markers keeping the owner's intent,
    then the checks. A clean merge that fails the checks gets that one turn to fix them. Failure:
    files and dist/ put back exactly, stamp `waiting`, the history message carries `waiting`, and
    Changes shows history.update.waiting with Try again (retryDefault). Old `skipped` stamps are
    ignored, so phones that skipped updates get them merged now. app.json merges key by key.
    Owner-deleted apps and files stay deleted. Tests: hatchd/test/defaults.test.mjs (17).
    hatchd 0.7.6. Phone checks still to do (owner's S22, not touched here): tap S, tap M, slide
    M to S in the drawer; pull-to-close and fling-then-drag still work; a home with an owner
    change gets the update as one change with Go back.
- 2026-12-06: Premium by default (owner: apps and icons "much more beautiful by default,
  premium", "thought through as products"). Measured off the phone with real Claude on the same 5
  requests, before and after: research/premium/compare/index.html (screens side by side, icons,
  times). Made with research/premium/gen.mjs (runs hatchd with the Mac's Claude sign-in, plays the
  phone) and research/premium/render/ (react-native-web + chrome-headless-shell; motion frozen,
  Skia blank; the emulator was skipped: swap 14 of 15 GB used).
  - Guide: sdk/miniapp-CLAUDE.md "Design: premium by default": product first (a 4-line Product
    block in NOTES.md: who and when, the one main job, at a glance, first run), the premium
    checklist, the premium building blocks, four example screens, how to draw icon.svg. The
    new-app turn prompt asks for premium and the product decision first.
  - Look-over (engine.mjs #review): after a new app passes its checks, a self-test with 3 taps
    takes pictures, then one Claude turn reviews them (and .hatch/icon.png) against the checklist
    and fixes the three most visible problems. Bounded by HATCH_REVIEW_MAX_MS (150 s, pictures
    included); out of time or breaking the checks = dropped, files put back. HATCH_REVIEW
    new|all|off. Test: hatchd/test/review.mjs.
  - Kit: Hero, StatCard, Grid, Tile, BarChart, Sparkline, Ring, Appear (packages/kit/src/premium.tsx);
    EmptyState with an icon is drawn as a small illustration (`plain` for the old look). APK-only:
    apps using them need the new APK.
  - Icons: Claude draws icon.svg (24 x 24 filled shapes). hatchd/src/glyph.mjs checks it at icon
    size (coverage 6 to 60 %, inside 0.5..23.5, legible at 24 px), soft like type errors, and
    writes .hatch/glyph.json (absolute M/L/C/Z + sha1 of icon.svg) and a 192 px preview.
    AppIcon.kt draws the house tile (gradient of `color`, highlight, near-white glyph with shadow)
    from home/ui.json `icons` {style tile|flat, gradient, depth, glyphs}; the glyph only while its
    sha1 matches, else the Material Symbol, else the letter. listApps returns iconStamp so the
    grid reloads a changed icon (home passes it). Found on the way: some Material Symbols names
    Claude picks are not in the bundled Material Icons font (`potted_plant`), so that app showed
    a bare letter; its own glyph fixes it.
  - hatchd 0.7.5.
  - Model: app turns run `--model opus` explicitly (config.mjs; HATCH_MODEL or engine.json
    {model, effort}); docs (code.claude.com/docs/en/model-config, 2026-12-06): `opus` = Opus 5.5
    and is the CLI default on Pro, Max, Team; `fable` can bill usage credits on some plans. Each
    turn logs "turn: model claude-opus-5-5, N s" in the app log and hatchd's log; done carries it.
  - Measured (Mac, Opus 5.5, one run each, so noisy): new app before 43 to 311 s (average 140 s),
    after 161 to 436 s (average 272 s). Of that the look-over is 29 to 54 s when it completes
    (average 63 s including one 151 s pass that hit the bound and was dropped); the rest is the
    longer making turn (product block, icon.svg, richer screens). All 5 glyphs passed the checks.
    Phone times need measuring on the S23 (self-test pictures there are native, not web).
  - Next: shorten the making turn (it doubled), look at why the plant look-over ran long, and
    whether the look-over should also run on big changes (HATCH_REVIEW=all costs a turn each).
- 2026-12-06: Test runs never fail an app for what they leave out (owner's phone, build 101/102:
  "a thin strip with my calendar" on home failed its self-test on "Not used in a test run:
  launcher.on" and was thrown away). app/src/runtime/testRun.ts replaces the old dryRun: no-op
  subscriptions, sample calendar/health/contacts data (never the real data), launcher reads go
  through, launcher actions do nothing, only net/ble/nearby/share refuse and only asynchronously;
  locked libraries in a test run hand out no-op listeners, null components and "not allowed"
  permission hooks. The opening report carries `blocked`; hatchd also recognises the text (old
  APKs) and tells Claude not to change code for it. Turns cut off by a hatchd restart end cleanly
  at the next start ($HATCH_PRIVATE/turns-running.json; hello `boot` and `ended`). hatchd 0.7.4.
  Tests: app/src/runtime/test/testRun.test.ts (a home with a day strip), harness 8f2 and 19.
- 2026-12-06: Working away (owner: "some indication an app is being worked on and ready when
  I've asked changes and moved away"). hatchd/src/appStatus.mjs keeps one entry per app from the
  turn events it already sends: working, ready (done while the app was not on screen; until it is
  opened once) and needs you (failed, a removed new app, stopped halfway by a hatchd restart,
  sign-in or Claude's limit). Kept in $HATCH_PRIVATE/app-status.json; on start "working" becomes
  needs you "stopped halfway". Windows say what is on screen ({type:"visible"}: MiniAppHost from
  onAppVisible, HomeHost from the new native onHomeShown/onHomeHidden); showing an app clears its
  line; broadcast as {type:"appStatus"} and in hello. Icons (kit AppIcon, so home grid, dock and
  drawer): the turning ring while working, then a 10 dp `primary` dot top left until opened
  (`attention` for needs you). The bar: a small chip above the idle pill ("Tip Splitter is ready
  · Open", "2 changes working…"), tap opens the app; in apps news wakes the pill and a 6 dp dot
  sits by the resting line. Outside Hatch: "@@hatch:notice" lines -> AppNotices.kt posts one quiet
  notification per app (low importance channel "Ready and needs you"), only when no Hatch window
  is in front and notifications are allowed (never asks); opening the app cancels it. The engine's
  existing silent foreground notification now names what works ("Making Tip Splitter…").
  The look lives in home/ui.json "status" {working, ready, bar, notify} (hatchd reads notify);
  "make the ready dot a ring" / "stop notifying me when my apps are ready" route there
  (classify.mjs). Tests: hatchd/test/appStatus.test.mjs, kit appStatus, awayLine, client, hatchUi.
  Not done: the Termux engine gets no outside-Hatch notification (no native line reader there).
- 2026-12-06: Website redesigned and open-source prep (owner: "make the website... where you can
  download the github builds. You can open source hatch... simple and premium", then "the copy and
  style are terrible... engaging and fun, modern"). site/index.html is new: Bricolage Grotesque
  (OFL, self-hosted in site/assets/fonts), Hatch's mint and wave mark, a hero phone that animates
  the core moment and four animated beats (change by asking, reshape Hatch itself, go back, send
  to the phone next to you). The phones are HTML mockups of the real UI (site/assets/phone.css,
  phone.js; strings from COPY.md) and run only while on screen; reduced motion shows still frames.
  Downloads: the #get section and site/download/ read the GitHub releases API in the browser
  (site/assets/release.js: build number, date, size, SHA-256 from the asset digest, recent commits).
  While the repo is private the API answers 404 and the button reads "Invite only, for now".
  Blog (site/blog/, two posts) and marketing/ drafts are written for the public launch; the blog is
  not deployed until the repo is public. LICENSE (Apache-2.0), README.md, CONTRIBUTING.md,
  SECURITY.md added. design/interaction/inspo/*.png (frames of other people's videos) removed from
  the tree. The repo stays private: keystore/hatch.jks and keystore.properties (release signing
  key and its passwords) are in git history, so going public needs the owner's decision first.
- 2026-12-06: Open source (owner decision). Release signing moved to GitHub Actions secrets
  (HATCH_KEYSTORE_B64 + passwords, written to $RUNNER_TEMP at build time); same key, so installed
  phones keep updating. History rewritten with git-filter-repo: keystore/, design/interaction/inspo/
  and modules/hatch-runtime/android/build/ removed from every commit, author email set to the
  GitHub noreply address. GitHub kept serving the old commits by SHA (and listed them in the
  activity feed), so the old repo was renamed to hatch-private-archive (private) and a fresh
  JorikSchellekens/hatch got the clean history, then went public. CI runs gitleaks on every push.
- 2026-12-06: Drawer: scroll back to the top and keep going closes it; every open starts at the top
  (owner, S22 Ultra build 101: "I scroll down, then scroll up to close and then it jumped down").
  Manager's repro on build 101: fling the list down, about 1 s later drag down (adb input swipe
  540 700 540 2000 900): the list barely moved and snapped back, the drawer did not close. A
  diagnostic run on the phone (DRAWDIAG logs in the pan and onScroll) did not reproduce it: the list
  scrolled 1:1, the pull rule waited, no activation. Most likely cause (not proven on the phone):
  the pull rule read the list offset only from the JS onScroll; while the JS thread is behind
  (rendering rows during a fling) it can still say "at the top" with the list far down, so the pan
  takes over a drag that should scroll. Fixes in apps-default/home:
  - drawer.tsx reads the offset on the UI thread too (Reanimated useAnimatedScrollHandler on an
    animated SectionList) and decides with drawerPull.listOffset(ui, js) = the larger, so the pull
    never starts before the list is really at its top. The JS offset stays as a fallback.
  - Once the drawer is fully closed (progress reaches 0), the list scrolls back to its top and both
    offsets go to 0 (drawerPull.justClosed), out of sight, so the next open starts at the top.
  - Tests (packages/kit/test/drawerGesture.test.ts): first mount, reopen at the top, no reset while
    visible, the manager's swipe hands over at the top and closes, fling then drag with a stuck JS
    offset never pulls early (and build 101's JS-only rule would have).
  - Not tested on a device or emulator (the emulator's system_server was killed by its watchdog;
    host load 70). Ships to phones through the default-app update (the version is the hash of
    home's files, so any change there is picked up).
- 2026-12-06: Hold to talk made reliable and clear (owner, S22 Ultra build 93: "misses a lot of
  words... not clear if it's working or still listening... first time it popped up text").
  Causes found: (1) the bar's GestureDetector wrapped only the idle content, so it unmounted when
  the pill switched to Listening; RNGH then cancels the handler (RNGestureHandlerDetectorView
  onDetachedFromWindow -> detachAllHandlers -> handler.cancel) and its events go to a view that is
  gone, so neither release nor taps could end the hold (the 15:29 to 15:38 hold, 69 sessions,
  ended only by Back). When the cancel event did arrive it ended the hold at once, which shows
  "Didn't catch that": the likely "popped up text" on a first press. (2) The resting line passed
  touches to the app (pointerEvents none), so the first touch only woke the pill. (3) Words were
  lost at every recognizer restart (SODA ignored EXTRA_SEGMENTED_SESSION and ended at pauses every
  5 to 15 s). Fixes:
  - One GestureDetector around the pill stays mounted for idle, resting and the whole hold. A new
    touch while listening is a tap that stops (G_STOPTAP). The resting line's area (72 dp + 48 dp
    each side, 48 dp tall) takes tap and hold directly; the morph is part of the press.
  - Native (modules/hatch-voice) watches the window's touches through a Window.Callback proxy (reads
    the action only, passes all calls on): ACTION_UP ends a held hold, ACTION_CANCEL too, any tap
    ends a latched one; focus loss, background (OnActivityEntersBackground) and a 10 minute cap end
    it as well. JS also ends on AppState and its own cap. app/src/bar/hold.ts decides what each end
    does (release/tap: review then send; slide cancel/safe mode: drop; the rest: keep the words,
    send nothing until the person chooses); tests app/src/runtime/test/hold.test.ts.
  - Feed mode (Android 13+): AudioFeed.kt records the mic once per hold (16 kHz mono PCM16, in
    memory only) and feeds each recognizer session through a non-blocking pipe
    (EXTRA_AUDIO_SOURCE, pipe shrunk to 4 KB = 128 ms). Audio between sessions waits and goes into
    the next pipe first, plus a 300 ms replay; transcript.ts drops a 2 to 8 word overlap at a
    restart. If the recognizer does not read the pipe (under 8 KB read 2 s into a session) or the
    first session fails, the hold falls back to mic mode (the old restart path) and the recognizer
    service is remembered for 3 days (SharedPreferences flag, no audio or words). Mic mode still
    mutes STREAM_MUSIC from the first restart to the end of the hold; feed mode never mutes. The
    level comes from Hatch's own audio (dBFS) in feed mode. Unlisted extra
    android.speech.extra.DICTATION_MODE asks Google's recognizer for dictation.
  - Logcat (tag HatchVoice, counts and timings only): "mode feed|mic", "release seen: up|cancel|tap|
    focus|background|cap", and at the end "hold over: mode feed, T ms, captured C ms, fed to
    sessions F ms (replayed R ms), gaps G ms, N session(s), segmented yes|no, words per session
    [..]" (mic mode: "sessions listening L ms, gaps between sessions G ms").
  - First press without the mic permission: "Allow the microphone, then talk", then listening starts
    latched ("Tap to send"). Tap or hold is decided from the touch's own down and up times
    (native MotionEvent times, HatchVoice.touch), not from when JS got to the press: a lifted
    finger always opens typing and never starts the mic; only a finger still down past 250 ms
    listens (hold.ts pressCheck / pressEnded).
  - Clear states: Listening is tinted primaryContainer with "Listening", "Let go to send" / "Tap to
    send" and every word so far (up to 4 lines, then scrolls); Heard is grey with "Sending…" and a
    1.5 s draining line, tap the words to change them, send button; notes for no mic, mic busy,
    no recognizer, language, trouble. COPY.md, INTERACTION 4.4, DESIGN 5.2a/5.3/5.6 updated.
  - Malleability: every voice look-and-feel decision (copy keys, colour roles, line cap, timings,
    haptics, recognizer settings, level range) is in app/src/bar/voiceLook.ts, the seam to move into
    editable code; native decides nothing about the look. Still APK-only code for now; the next
    step is to expose these through home/ui.json the way dc0f8c9 did for the idle bar.
  - Not run on a phone (no device here; host swap nearly full, so no local Gradle): whether SODA on
    the S22 Ultra reads EXTRA_AUDIO_SOURCE, whether its beep plays in feed mode, the dBFS range of
    the wave, and the touch proxy on One UI all need the owner's test (TESTING.md).
- 2026-12-06: Home can be shared like any app (SPEC 6.5, malleability rule gap 3). Home settings has
  "Share your home screen": Send to nearby phone and Share as file, the same Share.kt paths and
  .hatch zip as mini-apps (code, ui.json so the bar look travels, layout.json, NOTES.md, built
  bundle; never .hatch/). The receiver's checks are the mini-app ones (ReceivedApps.unpack: safe
  paths, size and entry limits, app.json, a built bundle). A package with id "home" is never
  installed as a locked app and never switches silently: Share.offer asks "Sam sent you their home
  screen. Try it?" with Try it (keeps your layout), Use their layout too, or Not now. On yes:
  staged in /sdcard/Hatch/.incoming/home with offer.json, home's saved permission answers are
  cleared (Grants.revoke home: they were given to the old code), HatchShare emits onHomeShared,
  HomeHost sends `applySharedHome`; hatchd (sharedHome.mjs) swaps the code in as one home commit
  "Use Sam's home screen" (their layout.json only if chosen, after committing yours so Go back
  brings it back; .hatch/ and your non-code files kept; your code files not in theirs removed),
  rebuilds the bundle for this phone (theirs stays if that fails), and broadcasts restored. hatchd
  also applies a waiting one at start (engine was off). Go back on the card before it restores
  your home. Tests hatchd/test/sharedHome.test.mjs. Kotlin compiled by CI only. Decisions:
  - layout.json is sent along (so "Use their layout too" works); it lists the sender's app names
    and widget providers. Settings says so ("where your apps sit").
  - Still fixed, and why: a shared home runs as home (trusted, not in a locked instance), because
    the home instance cannot be sandboxed; so choosing it is worded like unlocking an app, it is
    always the receiver's explicit choice, and old grants are cleared. Collections home itself
    owns stay readable by the new home code (needs a per-collection ask for home later).
- 2026-12-06: `bun run check` once showed "FAIL recent: timer, counter, counter-2" in the harness;
  two reruns passed. Looks like a timing flake in the harness's recent list (not investigated).
- 2026-12-06: Hatch's own look is the owner's (SPEC 3.4, malleability rule gap 2). The bar and the
  sheets read home/ui.json (shipped in apps-default/home, every knob written out): bar.align
  (center/left/right), bar.size (0.7 to 1.3), bar.idleLabel (home's words, "" for none, 24 chars),
  bar.idleOpacity (0.15 to 1), changes.layout (list/grid), changes.pictures, sheet.radius (sm/md/lg).
  app/src/ui/hatchUi.ts checks and clamps every value (tests app/src/runtime/test/hatchUi.test.ts),
  useHatchUi.ts reads it through new HatchRuntime.readUi/watchUi (FileObserver on apps/home, event
  onUiChanged; a broken file keeps the last good look). hatchd routes "make the bar smaller", "show
  the Changes cards as a grid" to home from anywhere (classify.mjs isHatchUiRequest, rules only;
  tests hatchd/test/ui.test.mjs), with a prompt that says to edit ui.json only, so each is one home
  commit: a Changes card on home and Go back. defaults.mjs keeps an owner-changed ui.json like
  NOTES.md (does not block home updates); the host fills knobs an older file lacks. Kotlin compiled
  by CI only. Still fixed, and why (SPEC 3.4 "Fixed"):
  - grant and permission dialogs and their words (Grants.kt, Copy.kt): the owner must always get
    the same plain question before anything uses their data or hardware;
  - Go back, Undo, Remove on Changes cards and the bar's Undo chip: they are how a bad change,
    including a bad ui.json, is taken back;
  - the 3 s hold for safe mode and the safe-mode home: the way out when home is broken;
  - sign-in, engine, usage-limit and error states of the bar: they report the engine's real state;
  - the bar's rendering code itself (app/src/bar): a bar a bad edit could break would also break
    the only way to ask for a fix. Next: a fallback bar like safe mode, then move more of the bar
    into editable code; more knobs (motion speed, sheet copy) go in the same way.
- 2026-12-06: Drawer: pull down at the top closes it (owner: "on the launcher swiping down when
  it's scrolled to the top should start closing it"), and the drawer is now home's own code
  (malleability rule). apps-default/home/drawer.tsx draws the list (sorting, letter headers,
  columns, grab handle, scrubber) from kit building blocks (ItemCell, new LetterScroller export);
  the kit `Drawer` stays for other apps. A Gesture Handler pan runs alongside the list's native
  scroll (simultaneousWith, manualActivation, cancelsJSResponder false); drawerPull.ts decides on
  each touch move: once the list is at its top (offset <= 1 dp) and the finger has gone 8 dp down
  from its highest point since then, the pan activates and the drawer follows (drawerMotion's
  curve); release settles by flick, then distance (settleAfterDrag). A list scrolled down just
  scrolls, and the same swipe starts closing when it reaches the top. A finger still for 400 ms is
  a long-press (menus, dragging an icon out) and never becomes a pull. overScrollMode never, so no
  stretch while pulling. Tests: packages/kit/test/drawerGesture.test.ts "pull down on the drawer
  list" (at top closes and follows the finger, scrolled scrolls, flick closes, scroll then pull,
  nudge springs back, down-and-up stays, long-press never pulls). "Make it close faster" now only
  touches home's drawerPull.ts / drawerMotion.ts. Reaches the owner's phone through the default-app
  update step (their home is stamped at d491f21 and unchanged, so the new files are written).
  Not run on a phone: the pan beside a native scroll view inside a runtime-loaded bundle needs the
  manager's check (TESTING.md "Drawer: pull down at the top closes it").
- 2026-12-06: site/ made true for today (SPEC 14): launcher, Changes with go back/remove one, home
  reshaped by asking, actions from the bar, automations, overnight improvements, per-kind phone
  data asks, sending to a nearby phone; "coming" labels, step A2 line, two-phone game chips,
  engine size and plan list removed; download button replaced by "Early, invite only" (APK
  is private). Owner deploys.
- 2026-12-06: Hold to talk listens until release (owner: "the audio input stops listening shortly
  into the statement"). The recognizer ran one plain session, which ends at the first pause, so the
  bar sent the first sentence while the owner still held. Now (modules/hatch-voice) a hold lasts
  until stop or cancel: on Android 13+ the intent asks for a segmented session
  (EXTRA_SEGMENTED_SESSION = EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 10 min, plus 10 min silence
  hints); pieces come in onSegmentResults. Whenever a session still ends while held (onResults,
  no match, speech timeout, onEndOfSegmentedSession), a new one starts at once; busy/client/network
  errors retry after 150 ms x n, up to 5 in a row; permission, audio and language errors end the
  hold. From the first restart in a hold STREAM_MUSIC is muted (only if it was not muted already)
  and unmuted 400 ms after the hold ends, to hide the restart beeps; which stream carries the
  recognizer's beep on the S22 Ultra is not known yet. Release: stopListening, wait up to 1.5 s for
  the last piece, then send; JS sends what it has after 2.5 s regardless. Events carry a hold id.
  JS joins the pieces in app/src/bar/transcript.ts (empty pieces keep the partial words, repeated
  prefixes are dropped); tests app/src/runtime/test/transcript.test.ts. The default recognizer is
  kept (createOnDeviceSpeechRecognizer is not used: unknown quality on Samsung); logcat logs the
  recognizer service and on-device availability. Kotlin is compiled by CI only; not run on a phone
  (TESTING.md "Hold to talk listens until you let go").
- 2026-12-06: the drawer was "still impossible" on the owner's S22 Ultra (build 89) because the
  phone ran the home copied at first install (4d9bf77, 828 lines, no drawerMotion): DefaultApps
  skipped existing folders, so no home fix since install reached it. Three fixes:
  (1) Built-in apps follow the APK. The build writes apps-default-versions.json (per app: blob
  hashes of this build's files, a version id, and every version of each file the repo ever
  shipped; app/plugins/shippedVersions.js, CI checkout now fetch-depth 0). DefaultApps.kt stages
  the APK's copies in /sdcard/Hatch/.shipped/. hatchd (defaults.mjs) at start and on
  `updateDefaults` (sent by HomeHost after installDefaults): no stamp (<app>/.hatch/default.json)
  counts as old; files that match a shipped version are replaced, dropped ones removed, dist/
  copied from the APK, one commit "Hatch updated your home screen" (Hatch-Summary trailer, so no
  summary call), code paths only. Never touched: layout.json, .hatch/, node_modules/, owner-added
  non-code files. Owner-changed code (a file matching no shipped version, or an added .ts/.tsx/
  .js/package.json): nothing replaced, stamp records the skipped version, one line in the app log;
  chosen over a three-way merge because a merged home could break the launcher. A changed
  NOTES.md is kept, a changed app.json name/icon/color is kept, neither blocks. A never-tracked
  app gets a "before" commit first so Go back cannot delete it. Tests hatchd/test/defaults.test.mjs
  (10). Dry run on a pulled folder: scripts/default-update-dryrun.mjs; on the 4d9bf77 home it
  writes drawerMotion.ts, index.tsx, menus.tsx, settings.tsx, NOTES.md. Reset home now clears
  the stamp. Go back on home keeps the owner's layout.json unless a change in between touched it
  (git.restoreTo), so going back over the update does not undo their arrangement.
  (2) One landing page: after onboarding the Hatch icon (MainActivity) hands over to HomeActivity
  (HatchLauncher.showHome) and closes, default launcher or not; the A1 grid stays only as a
  fallback (no showHome, OPEN/RELOAD intents, a failed hand-over). Termux engine setup still shows
  on MainActivity.
  (3) Drawer gesture: kit swipeArea/useSwipeArea on home's whole surface (gaps, page dots, the gap
  above the dock, dock, At a Glance buttons, icons not long-pressed); pages stop scrolling sideways
  during a vertical swipe (a thumb's arc let the page scroll take the touch); a swipe taken away
  settles by position instead of closing; DRAWER_SNAP 0.5 -> 0.4 (opens past about 74 dp, 209 px)
  and closing uses the same distance. Thumb cases in packages/kit/test/drawerGesture.test.ts
  (flicks 250-400 px 80-300 ms straight and slowing, slow 300-600 px drags that stop, very slow
  400 px, arcs, 60 Hz). With the old 0.5 the slower 250 px flicks stay closed. Not run on a
  device: Kotlin (showHome, staging) is compiled by CI only.
- 2026-12-06: Phone data fixes from the owner's S22 Ultra (build 89, 46a40c6, "Up Next": next 5
  events and today's steps). (1) Health grants are per kind now: `health:steps`, `health:sleep`,
  `health:heartRate`, `health:exercise` (Grants.kt). One ask covers the kinds the app reads:
  app.json `"health": [...]` if set, else the `hatch.health.*` calls in its source, or
  dist/app.js for a received app with no source (HealthKinds.kt); a kind the scan missed asks on
  first use. Grants.checkFor takes `alsoAsk` so one dialog answers several kinds; Copy names them
  ("your steps", "your steps and sleep"). The Health Connect request asks only for those kinds'
  permissions (it asked for all four before, so HC listed Activity, Exercise, Sleep...). The old
  all-in-one `health` grant still counts for every kind, so apps allowed on build 89 keep working.
  (2) hatch.calendar.events drops repeats of the same title + start + end (the same event in a
  Google calendar and a Samsung/local copy showed twice); unit tests in personal.test.ts.
  (3) `hatch.health.hasStepData()`: false when Health Connect has no steps in 30 days, so apps
  show "no step source" instead of 0; in the mini-app guidance. Native code compiles only in CI:
  not run on a phone yet (TESTING.md "Phone data fixes").
- 2026-12-06: Automations (SPEC 6.9): Tasker without a screen. hatchd owns the list
  ($HATCH_PRIVATE/automations.json, history of 50 revisions, Undo by `<rev>^`); the bar manages
  them ("what automations do I have?", "stop the water nudge", "change it to 10pm") through one
  Haiku call with a JSON schema, validated in hatchd/src/automations.mjs (own apps' declared
  actions only, received apps refused, intervals 15 min or more, no data loops). App turns can ask
  for one with an `AUTOMATION:` line (sdk/miniapp-CLAUDE.md). Settings shows a read-only list with
  switches. The runner is Kotlin in the main app process (Automations.kt): one exact alarm for the
  next time slot (USE_EXACT_ALARM), power receivers, a Wi-Fi network callback, the notification
  listener and DataStore appends; WorkManager does the work. Conditions are checked in Kotlin;
  action steps start the shared React host and run a headless task; notify, write and open steps
  never start React. Notifications carry the automation's name as title. It never starts hatchd.
  Verified on the emulator (Medium_Phone_API_36, CI build of `auto`, mock Claude API): created
  "in two minutes" from turn.mjs, swiped Hatch away and killed it; at the minute the system
  started the app process for AutomationReceiver, the water action ran and the notification
  "Test nudge / 2 glasses today" was posted. Run record (n=1 each, emulator under host load):
  warm 5.3 s late, action 2.6 s, total 6.5 s, CPU 1.5 s; cold 2.1 s late, React start 71 ms,
  action 8.2 s (a failed first headless start, then the retry), total 8.4 s, CPU 2.2 s. After the
  fix (wait for an active React instance), cold again: 7.6 s late, React start 1.9 s, action
  6.0 s, total 6.3 s, CPU 4.4 s, no failed start. Lateness is mostly the loaded emulator. Not measured: battery on a real phone, Samsung alarm behaviour, Wi-Fi/battery/
  notification triggers on a device, Undo of an automation made inside an app turn.
- 2026-12-06: Phone data for mini-apps (owner decision; modules/hatch-personal, separate from the hatch.data store below): hatch.health (Health Connect: steps,
  sleep, heart rate, workouts, read only), hatch.calendar (read; add/change/delete only events the
  app added, with a separate calendarWrite grant), hatch.contacts (read), hatch.photos (system
  photo picker, no storage permission) and hatch.notifications (one grant per source app, on the
  existing notification listener). New native module modules/hatch-personal; every call checks the
  grant in Kotlin (Access.require -> Grants.checkFor) before touching data. Phone data is asked
  once per app for local apps too (Allow once / Always / No); the ask shows the app icon, title and
  an onboarding-style row (AskView.kt). Home long-press menu: Permissions (untick to take back).
  hatchd adds a note to each turn listing the app's saved grants (from .hatch/grants.json).
  Health Connect needs a privacy screen: HealthPrivacyActivity + ViewPermissionUsageActivity alias.
  Facade unit tests in app/src/runtime/test/personal.test.ts. Native code: see TESTING.md and the
  grants entry under Known issues for what is verified.
- 2026-12-06: Actions from the bar (SPEC 6.8) built. app.json `actions` (id, title, phrases with
  {param} slots, params) + `export const actions` in index.tsx; result string or {text, undo}.
  hatchd: phrase rules on every prompt before anything else (also through usage limits and
  sign-in, since no Claude call is needed); on home the Haiku classify gets the action list
  when the rules miss. `action` goes to the asking window only. The host (runtime/actions.ts,
  actionHost.ts) evaluates the bundle without mounting (loader.evaluateHeadless, cached per
  bundle text), runs it with a 5 s limit, refuses received apps (native received list), and
  the bar shows Working ("Adding a glass…"), Done with the result line, and Undo for 10 s when
  the action returned one. Turn check: every declared action must be exported (smoke check),
  else auto-fix. hatchd entry point for automations: `runAction(appId, action, params)` in
  hatchd/src/actions.mjs (also the `runAction` message), run by a connected window, home first.
  sdk/miniapp-CLAUDE.md teaches adding and keeping actions (and adding them to older apps on
  their next change). examples/water is the reference (typechecked, not shipped).
  Measured on the Mac: rules route 2.8 ms inside hatchd, 5 ms ws round trip (harness, n=1).
  Haiku classify with actions through the claude CLI: 13 to 45 s wall time (n=6; two hit the
  45 s timeout and fell back to "ask"), with API time 1.2 to 3.3 s (n=2): the Mac's load
  average was 37 to 50 from other agents, so CLI start-up dominated. The classify path cannot
  feel instant; the phrase rules are the instant path. All of it needs measuring on the S23.
  Found and fixed: hatchd's smoke check rejected any app that used the default `hatch` import
  at module top level (udp-ping's `hatch.device.info()`), which would have sent a working
  change to auto-fix.
- 2026-12-06: Personal data store (SPEC 6.7) built: `hatch.data.collection(name)` (add, update,
  remove, get, query, count, subscribe), `hatch.data.list/today/daysAgo`, kit `useCollection`.
  Native HatchData module (DataStore.kt, HatchDataModule.kt): JSON-lines file per collection in
  files/hatch/data, native compaction on load, each new line sent to the other React instance
  (onDataAppended). Another app's collection asks "{name} wants to use your {owner} data. Allow?";
  received apps need the new `data` grant and are checked natively. The host sends hatchd the
  catalog (names, owners, field types; never values or counts) on hello and when a collection is
  created; hatchd keeps it in ~/.hatch/collections.json and appends it to every turn's prompt.
  Tests: packages/kit/test/personal.test.ts (8), harness section 14 (5 checks). Measured on the Mac
  (bun): 10 000 records count 12 to 19 ms, load from lines 70 to 115 ms; Hermes on the S23
  needs measuring. Kotlin not compiled locally (swap nearly full): CI builds it. Not run on a
  device. Without an APK that has HatchData, hatch.data falls back to memory (nothing kept).
- 2026-12-06: Home cold start. Owner's screen recording: wallpaper and bar at +0.2 s, grey
  circles and stacked labels at +0.55 s, icons last at +0.65 s. Now: last run's app list, mini-app
  list, layout and icon file URIs are read synchronously at start (packages/kit/src/bootCache.ts,
  files in the app cache folder) and checked against live data in the background, keeping the
  same objects when nothing changed. Home stays invisible until the grid has its size and every
  icon on it has drawn its image (cap 500 ms after mount), then shows in one frame. The grid draws
  no cells before it has a height (that is what stacked the labels). Log line in the home app log
  and logcat: "home first full frame N ms" (N since process start, from the new native
  HatchLauncher.sinceProcessStart; needs an APK built after this commit). Not measured yet.
- 2026-12-06: UI polish from the owner's phone test. Drawer swipe: ease-out curve (22 % of the
  screen shows 80 % of the drawer), snap by flick speed (500 dp/s) then by position, spring
  carries the finger's speed (apps-default/home/drawerMotion.ts; kit swipe speed now from the
  last 80 ms, packages/kit/src/velocity.ts). Permissions step: wave lifts and fills as ticks
  come in, one row per permission with glyph, reason and state (to do, turning ring, filled
  tick) in app/src/onboarding/PermissionList.tsx. Not run on a device; the flick speed and the
  curve need tuning on the S23. Home changes reach an existing install only after "Reset home".
- 2026-12-05: A5 ("Make it feel unbelievably good") built: voice, the full Hatch bar, point-at,
  timeline sheet, onboarding for the v2 engine, Change it opens the bar. CI only: no device or
  emulator run (the Mac's swap was nearly full), so nothing here is measured on the S23 yet.
- 2026-12-05: A4 (launcher) built: HOME activity, HatchLauncher module, kit launcher components,
  the `home` app and safe mode. Not yet tried on the S23 (see TESTING.md owner steps).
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

- 2026-12-06: worklet audit after the ease() crash ("Tried to synchronously call a Remote
  Function", fixed in 1ea6545). Every UI-thread body in app/src, packages/kit/src, apps-default and
  examples was read and traced: no other synchronous call to a plain JS function, setState,
  callback prop, kit/registry, haptics or native module. New guard scripts/check-worklets.mjs runs
  in `bun run check`: it flags UI-thread code (worklets, animated hooks, Skia usePathValue,
  animation callbacks, gesture callbacks without runOnJS) calling a repo function that is not a
  worklet, a useCallback/useMemo function or a useState setter. It does not see member calls
  (obj.fn()) or calls to parameters and callback props.

- 2026-12-06: SPEC 4.4 step 1, checks before a change goes live (branch `improve`, on v2).
  After Claude's turn hatchd runs the bundle and smoke check, then in a child process
  (`hatchd --check-app <dir>`) one TypeScript program over the app: a strict typecheck against
  kit.d.ts, hatch.d.ts and the host libraries, and the UI-thread rule (shared with
  scripts/check-worklets.mjs as hatchd/src/worklets.mjs). The render report from the phone runs
  at the same time. Failures go back to the same session ("The checks failed: ..."), at most 2
  fix rounds; the bar says "Checking it over..." and stays calm. Type errors alone keep a change
  that builds and renders ("Small type problems left: N" in the sheet). The phone reads types
  from a type pack (hatchd/types/build-pack.mjs, built into the APK as engine-v2/hatchd/types.json):
  measured on the Mac 1823 files, 9.5 MB, 1.6 MB gzipped. hatchd.js grows to 11.9 MB (TypeScript).
  Check time on the Mac: 0.6 to 3.3 s per app warm, 5.2 s cold under Bun, 300 to 600 MB RSS in
  the child. Needs measuring on the S23: check time, child memory, APK size change.
  Harness: fake-claude scenarios BREAK_TWICE, BREAK_TYPES, TYPES_ALWAYS, BREAK_WORKLET; the
  harness now takes about 2 minutes (was about 20 s) because every turn runs the checks.
  The Termux (v1) engine has no type pack, so its typecheck is skipped.

- 2026-12-06: SPEC 4.4 step 2, self-test. Native SelfTest.kt shows the app as a React surface
  of the shared instance in a Presentation on a private VirtualDisplay (real size and density)
  backed by an ImageReader; it taps up to N kit-tagged elements with real MotionEvents, remounts
  between taps and writes half-size JPEGs plus report.json to <id>/.hatch/selftest/<tag>/.
  The app runs as "<id>.selftest": useShared/useStore read the real data and keep writes in
  memory (kit shared.tsx markScratch, unit test), hatch side effects and the gated or
  data-writing Expo libraries throw "Not used in a test run" (listed apart from real errors).
  hatchd asks a client that offered caps.selfTest in its hello (the host JS forwards to native).
  Used now as check (c) for apps not on screen: a render-only run ("Trying your app out...").
  Rejected options are in SPEC 4.4. Not verified without a device: that the shared ReactHost
  renders into a Presentation with no activity resumed (the test calls onHostResume(null) and
  pauses again after), that JS timers run then, that MotionEvents dispatched to the
  Presentation's decor view reach React Native and gesture-handler, and that frames reach the
  ImageReader with the screen off. Harness: a fake phone runs fake tests; a closed app's render
  error is caught off screen and fixed.
- 2026-12-06: SPEC 4.4 step 2.5, what Hatch learns from each app. The host's jsx-dev-runtime
  wraps onPress/onLongPress/onSubmitEditing/onValueChange (taps per source location, with a
  readable label, and handlers over 100 ms) and onChangeText (count and final length only, never
  the text). MiniAppHost records sessions, quick exits, first render time, errors and dead taps
  (a short touch on the root after which no handler ran, hit-tested against the kit tags). Kit
  AppBar titles are screens; kit Screen reports the deepest scroll point. Stored per app in
  .hatch/usage.json (30 days of daily aggregates, 24 h / 200 raw events), flushed every 30 s
  and at session end. Off during self-tests, for received apps and when the app's switch is
  off. hatchd turns it into a digest of about 400 characters (harness example) for the improve
  prompt and for the "What Hatch learns" block at the top of the History sheet (switch, digest,
  Clear). Cost measured on the Mac with bun (app/src/runtime/test/usage.test.ts): props
  transform 0.5 to 0.6 us per element that has a handler, 1.0 to 1.4 us per tap. Hermes on the
  S23 runs this without a JIT, so the phone number needs measuring on the S23.
- 2026-12-06: SPEC 4.4 step 3, overnight improvements and the visual history.
  hatchd (nightly.mjs): picks the most used app of the last 7 days that is switched on and was
  not improved in the last 3 days, takes a before test run, sends Claude the usage digest, the
  pictures and errors with the rule "never delete data or change how stored data is shaped",
  runs the normal checks plus a tap-through test run (fix rounds included), and commits with
  "Hatch-Auto: overnight" and "Hatch-Why: <reason>" (seam: Engine #landImprovement; autoApply
  false is not built, the pass then does not start). Overnight turns never show in a bar.
  Phone: Nightly.kt (hourly WorkManager job, charging + unmetered + idle, 02:00 to 06:00, once a
  night, foreground worker, runs the test runs itself), a quiet "Better this morning"
  notification that opens the app's history at last night's changes, the adb trigger
  (receiver guarded by DUMP), the "Improve my apps overnight" switch in home Settings.
  Visual history: every change as a card, picture zoomed to the elements written on the
  changed lines (historyFocus.ts, unit-tested), Before and After, one line, Overnight label,
  Remove (a normal turn with Undo) and Go back. Snaps are now half size for the zoom.
  Harness: overnight picks the app, the prompt carries digest, before run and the data rule, a
  crash after a tap goes back to Claude, the commit is marked Overnight with its reason and
  changed lines, pictures kept, no bar shows it, the app then rests 3 days.
  Not verified without a device: the worker running at night (constraints, foreground start
  from the background on One UI, Doze), SelfTest from a process woken by WorkManager, the
  notification tap reaching the home JS (OnNewIntent / takeMorning), the zoomed pictures'
  sharpness, the card look, snap size per change.
- 2026-12-06: fix after the device test (build 71, S22 Ultra): no usage was ever recorded.
  Two causes. (1) Sessions came from AppState, but home and every local app share one process,
  so AppState stayed "active" when the person went home: no session ever ended, so nightly saw
  "no app was used this week". Now MiniAppActivity onResume/onPause sends onAppVisible per app.
  (2) expo-file-system's File refuses to create a new file on shared storage (its write check
  asks File.canWrite(), false for a file that does not exist yet), and usage.ts swallowed that.
  The same affected the history pictures (snaps.ts), whose write() was not even awaited, so A5's
  timeline pictures were most likely never written on a phone either. Both now write through
  HatchRuntime.writeHatchFile (confined to <app>/.hatch/, tmp file then rename). A failure is
  logged once per app as "HatchUsage" / "HatchSnaps" (console and the app log; native logcat
  tag HatchFiles) and the counts wait for the next flush. Tests: flush with a failing write,
  and a guard that usage.ts and snaps.ts do not import expo-file-system.
- 2026-12-06: history pictures and card text after the device test (build 75). Pictures:
  (1) the phone's writes failed as above (fixed in 7e4ea21); (2) a change made while the app
  was not on screen had no picture at all; hatchd now keeps the test run's opening picture
  and element rects as that change's history picture; (3) SelfTest.kt skipped every app whose
  window was still alive in the background ("the app is open"), so test runs produced nothing
  after any visit; it now skips only an app in front (MiniAppActivity.inFront). Every test run
  outcome goes to the app log (/sdcard/Hatch/logs/<id>.log, "[hatchd] test run (check): ...")
  and logcat (HatchSelfTest), including missing frames and failed writes. Card text: every
  turn now ends with Claude's "SUMMARY: <under 8 words>" line (claude.mjs system prompt),
  kept as a Hatch-Summary trailer and shown on the card; the request stays the commit subject.
  Changes made before this have no summary and still show the request.
- Card line and digest wording (build 80, 2026-12-06). Claude did not write the SUMMARY line on a
  resumed session, so each turn's prompt now asks for it too, and hatchd looks for it in every
  text of the turn (not only the final reply). When it is still missing, hatchd/src/summary.mjs
  makes one small tool-less call (classifyModel, --json-schema) with the request and the diff,
  after Done, saves the line to <app>/.hatch/summaries.json, and sends a "summary" event; git
  history reads that file, and the open sheet refreshes. The client also drops the SUMMARY line
  from the live reply. Harness 8j covers a turn without the line. The usage digest now uses
  singular and plural ("1 session", "1 time") and plainer lines (COPY.md section 3, usage digest).
- History sheet after the owner's coin-flip-2 report (build 87, 2026-12-06). (1) Old changes
  had no card line: coin-flip-2's three changes (03:14 to 04:39) were made by a build from before
  1f4891a/0e4ff3e (build 87 was installed at 05:58), so they have neither a Hatch-Summary trailer
  nor a summaries.json entry. Opening an app's history now writes the missing lines (summary.mjs
  backfill: newest 10 without one, one small call at a time, after the history is sent; each
  commit tried once per hatchd run; skipped at the usage limit or signed out; never for overnight
  or "Go back"/"Remove <id>" commits). Each line is a "summary" broadcast, so the open sheet
  refreshes. Harness 8k. (2) The overnight change fbb8394 was missing from the sheet. A copy of
  the phone's apps repo (adb pull of .git, read only) shows fbb8394 as HEAD touching
  coin-flip-2/, and the bundled hatchd's history() run on that copy returns it first with
  auto:true and its Hatch-Why: the data path is right. The sheet kept one ScrollView across
  chat and History, so History could open at the conversation's scroll position (bottom, oldest
  cards) with the newest change above the fold; the ScrollView is now keyed by mode. Not
  reproduced on a device; if a fresh History still lacks it, capture what the sheet receives.
  Card words (historyFocus.ts cardText, unit tested): the line says what changed, the request is
  under it, small ("You asked: ..."); overnight cards show "{what}: {why}" with the label "Hatch
  made this overnight". Title "What you asked for" is now "Changes" (COPY.md section 3).
  Known: the overnight turn appears in the conversation sheet as a turn with the prompt
  "Overnight".

## Done
### Hatch's private files and gated libraries are closed natively (2026-12-16, arch/next)
- Before: `expo-file-system` reached every file of Hatch's own in any app, the person's "No" only hid a library in JavaScript, and an app from someone else could still call the native module. Both are closed in native code now (SPEC 13).
- Files: `patches/expo-modules-core` asks PrivateFiles.kt in Expo's one permission check, for every app. Nothing is allowed until Hatch has set it at process start.
- Found on the way: the older file library's resumable download was the one call that wrote to any path without asking. `patches/expo-file-system` adds the check; that one library is now built from source (app/package.json `buildFromSource`).
- Libraries: GatedModules.kt leaves the ones an app from someone else was not allowed out of its React instance. The app stops when the list no longer matches the library. The warm spare has none of them, so an app holding such a permission opens cold.
- A new Allow starts the app again (MiniAppActivity.restart); "Allow once" lasts across that. Taking a permission back does the same.
- JavaScript: denied.ts stands in for a refused library without loading it. The kit's boot cache, the onboarding and the rest of the host load gated libraries only when used (gates.test.ts).
- `examples/closed-doors` is the hostile test app. `scripts/perf/instances.mjs` is ready to measure 2, 4 and 8 instances, before one instance per app is decided; it ran against a fake adb only.
- Kotlin and patches, none of it built into an APK: GatedModules.kt, PrivateFiles.kt, Instances.kt, Grants.kt, MiniAppActivity.kt, HatchRuntimePackage.kt, Journal.kt and its calls, and the two patches. All of hatch-runtime, hatch-launcher and hatch-engine, and the patched files of both libraries, compile with kotlinc on the Mac against the jars of an earlier build; PrivateFilesTest passes there.
- What it left for later was built on 2026-12-28 (design/PER_APP_STORES.md).
### One journal (2026-12-16, arch/next, hatchd 0.8.29)
- `/sdcard/Hatch/logs/journal.jsonl` (SPEC 4.5): one line for everything Hatch did and how it ended. Every failure has a code and a reason, in the file and in the engine's `error` messages. No request, reply or person is in it.
- Every turn starts in one place now (engine.mjs `#start`), so none can end without a line. `turn.timing` is gone: `done` carries `phases` and `ms`, and the phases add up to the total.
- Phone side: Journal.kt plus one call each in SharedApps.kt, Share.kt, ShareLinkActivity.kt, JoinActivity.kt and Rules.kt.
- `bun scripts/journal.mjs journal.jsonl` prints how things ended, why some failed, and the median, p90 and share of each phase. No real numbers yet: needs measuring on the S23.
- hatchd.log, the app logs and the render log stay: they are for reading one problem, not for counting.
- Tests: journal.test.mjs; harness.mjs and review.mjs run with `HATCH_STRICT=1` and check the journal at the end (journalCheck.mjs).
### Built-in apps know which shipped version they have (2026-12-16, arch/next, hatchd 0.8.28)
- The exact shipped version a phone last took is kept in its own apps repository, `refs/upstream/<app>` (hatchd/src/upstream.mjs), and is the base of the next merge. Before, the base was guessed from file hashes in history. Files that are byte for byte a shipped one still take the new version without a merge.
- Go back moves the record back with the files, so what an undone update had added comes with the next one.
- An app from before the record gets its first entry from history at the first update; from then on it is exact.
- Replay of 330 journeys of updates and edits, 1544 replays (spike/merge-replay, the real defaults.mjs and upstream.mjs):

| Replays | | Today | Exact record only | Built: record and shortcut |
|---|---|---|---|---|
| All (1544) | clean and valid | 1284 (83.2%) | 1327 (85.9%) | 1389 (90.0%) |
| | conflict | 255 (16.5%) | 217 (14.1%) | 155 (10.0%) |
| | broken build | 5 | 0 | 0 |
| | wrong base | 598 (38.7%) | 0 | 0 |
| Both changed the same file (500) | clean and valid | 266 (53.2%) | 366 (73.2%) | 366 (73.2%) |
| The same, after an earlier update landed (324) | clean and valid | 151 (46.6%) | 251 (77.5%) | 251 (77.5%) |
| The person's file is a shipped one (89) | clean and valid | 72 | 6 | 68 |
| Go back, then the next update (245) | right | 178 | 0, record not moved back | 236 |
| | quietly wrong | 60 | 150 | 0 |
| Journeys with no conflict or broken merge | | 69.0% | 88.6% | 88.6% |

- Not solved: in the 89 replays where the person's file is a shipped one, 4 more conflict than today. Of 257 Go back cases that include those, 6 end quietly different from a straight update. A conflict still goes to one Claude turn, as before; that turn was not part of the replay.
- Tests: upstream.test.mjs (first record from a generated older repository, Go back, files added by an undone update, the shortcut). Phone steps: TESTING.md "Updates of the built-in apps".
### A change stays in the app it was asked in, unless you say otherwise (2026-12-16, arch/next, hatchd 0.8.27)
- hatchd/src/scope.mjs holds the whole policy. A turn writes its own folder and the apps the person's own words name (matched by hatchd). For another app Claude calls `change_part`, the bar asks "Also change Home?" (Yes, No), and a Yes is for that turn. The CLI's rules say the same (claude.mjs turnPolicy `open`, `closed`), so a fooled Claude can only ask. Turns nobody asked for change only their own app.
- Relax it with one setting: `{"otherParts": "home"}` (home always open) or `"open"` (all own apps, as before) in /sdcard/Hatch/engine.json. The owner has not confirmed the default yet.
- Different from the plan: a request on home may write Automations' rules without a question ("remind me at nine" names no app, and home could hold the same rule itself).
- PREFERENCES.md and theme.json are written by the engine only, from the tools `remember` (one line, 120 characters, 3 per turn, shown in the bar) and `set_look` (theme.mjs's keys). Both land with the change and leave with its Undo; going back further than one change leaves them. If the look was changed again since, Undo keeps the newer look.
- After an engine restart mid-turn every app the turn could write goes back to how it was before the turn (turns-running.json notes the uncommitted files of each), and folders it started for new apps go. Whether a turn had landed is read from its commit (`Hatch-Request`).
- Fixed on the way: stopping a change on home threw away icons moved since the last commit; stopping the first change of a received app with no commit deleted the app; a turn that lost its connection left half a change in the app.
- `node scripts/count-taps.mjs <apps folder>` counts, from git alone, how many past requests would have asked. Not run on real history.
- Tests: scope.test.mjs, walls.test.mjs (real CLI 2.1.346: refused writes to closed apps, other spellings, shared files; new apps on home), harness.mjs (sharedRun, askFirstRun, restartRun with home half written), client.test.ts, appStatus.test.mjs. Phone steps: TESTING.md "Also change Home?".
### Who made an app is Hatch's own record (2026-12-14, fix/walls, hatchd 0.8.25)
- The engine took `origin` from app.json, which a turn can write. Now received.mjs reads received.json (Android) and own-apps.json (engine) in $HATCH_PRIVATE, the same way as ReceivedApps.isReceived; unknown, unreadable or contradicted is locked. Used for the turn's walls, actions, rules, conversations, removing and cross-app changes; Android's Rules and the launcher's app list use it too (they also read app.json).
- First start: apps on the phone and removed ones in git are sorted once. In received.json: locked, whatever app.json says now. Else app.json "received": locked. Else the owner's. An app copied in by hand later is locked until Unlock.
- Turns on received apps no longer write PREFERENCES.md, theme.json or Claude's shared memory, and do not read that memory (claude.mjs).
- Git (git.mjs, config.mjs SAFE_GIT): a repository inside an app could start programs through `git status`; programs from its config are off, a nested `.git` is renamed `.git-set-aside` and its files are recorded, and `.gitattributes` in apps have no effect. ReceivedApps.unpack drops `.git` and `.hatch` at any depth and in any case.
- `.hatch/session.json` is used only when it holds a real session id (it goes on claude's command line).
- Tests: received.test.mjs (records, git, session, socket), harness.mjs (origin changed to local, then the next turn, a restart, Undo, Go back, Unlock), walls.test.mjs (real CLI 2.1.346). ReceivedApps.kt compiled alone on the Mac and gave the same answers as received.mjs in 7 states; no APK built.
- An unlocked app takes no new versions from its sender (SharedApps.leaveMaker, isOwn).
### Nothing a turn writes escapes Undo (2026-12-14, fix/walls, hatchd 0.8.25)
- claude.mjs: own turns write inside apps, PREFERENCES.md and theme.json only. Closed: apps/CLAUDE.md and every other loose file or dot folder in apps/, any app's `dist/` (the bundle the phone runs) and `node_modules/`. The CLI reads the rule `apps/*/**` as the loose files too (measured, 2.1.346); `apps/*/*` is right. An altered apps/CLAUDE.md is replaced by Engine.installFiles when home starts (it compares bytes; read, not run).
- A stopped, failed or cut-off turn puts PREFERENCES.md back as theme.json already was (theme.json now also after a restart), and removes a folder that cannot be an app.
- git.mjs: new files are found by Hatch's ignore rules alone (`ls-files -o -x`, `add -f`, `clean -x -e`), so an app's .gitignore neither hides its files nor lets .hatch/ in; names with accents are handled in Go back (`-z`).
- Deny rules name the real path also before the file or folder exists (claude.mjs realSpelling).
- walls.test.mjs sets the phone up afresh for every test.
- Open: a turn cut off by a restart puts back its own app and the shared files, not yet half-written changes in other apps. Claude's own memory stays writable for the owner's own turns (owner 2026-12-08), and no Undo covers it.
### An app's build reads only the app's folder (2026-12-14, fix/walls, hatchd 0.8.25)
- hatchd/bundler/inside.mjs: a file is read from its resolved path, only when that is in the app's folder, and looked at again after the read. Every file of a build goes through it (bundle.mjs ownFiles): imports of any kind, patterns, package.json redirects, pragmas, links, entry and worker. Refused imports say `"../x" is outside this app's folder`. tsconfig.json and sourceMappingURL comments are not read (no shipped app or example has or needs one); source lines of other files are never quoted.
- Same for the type check's files, app.json in builds, icon.svg, rules.json and the source scans. ReceivedApps.pack and the share-update copies (copyCode) leave out links (those functions compiled and run alone on the Mac; no APK built).
- The 3 built-in apps and 13 examples build to the same bytes; none imports another app's files. Tests: outside.test.mjs.
- A smoke check that could not run is said in the check tool's answer, the app's log, the Done line and the chat (the change still goes live, with Undo).
### The smoke check runs bundles in QuickJS (2026-12-14, fix/walls, hatchd 0.8.25)
- smoke.mjs starts smokeRun.mjs (`smokeRun.js` + `quickjs.wasm` next to hatchd.js in the v2 engine), which evaluates the bundle in QuickJS compiled to WebAssembly: strings in, one string out, no host function or object given. node:vm is gone. 5 s to load (a loop in a promise or timer counts), 128 MB, and the process is killed 2 s later if one built-in call never returns; hatchd is not blocked meanwhile. If the interpreter cannot start, the bundle is not evaluated, hatchd.log says "smoke check skipped", and the render check decides.
- The check processes ignore bunfig.toml and .env (config.mjs bareRuntime), and the check tool leaves the app's folder before it builds (checkTool.mjs).
- Same verdicts as before on the 3 built-in apps, 13 examples, all 147 checks in harness and review, and 25 small cases; engine error wording differs (QuickJS's own).
- Mac, 20 runs per app, median (range): home 67 ms (60-90), swapshop 61 (49-114), automations 48 (41-63); before 0.4 to 0.6 ms. Nearly all of it is starting the process. Adds 594 kB to the engine assets (253 kB gzipped).
### Walls hold against a fooled Claude (2026-12-11, fix/walls, hatchd 0.8.23)
- design/BLANK_SLATE.md disagreement 1: Claude ran with `--dangerously-skip-permissions` and Bash as the user that owns the grants and the person key. hatchd/test/walls.test.mjs runs the real CLI (2.1.337 pinned, and 2.1.345) against a local fake Messages API playing a fooled model, with a fake key and a fresh HOME (no login used). Before: it wrote a grants file (Write and Bash), the grants mirror, project and user settings and a git hook, read the person key, the engine token and the Claude sign-in, wrote engine.json, HOME and the engine's code, and curled a local server. After: all refused as tool errors, no hang; own-app write/read/edit, PREFERENCES.md, theme.json, another own app, sdk types, ../CLAUDE.md, Glob, auto memory and the check tool still work; an app from someone else cannot read or write other apps. ../CLAUDE.md is still loaded with `--setting-sources ''`.
- Rule questions (ruleAsk, notification text in the prompt) had `--allowedTools Read` (any file): now `readOnlyPolicy`, reads only rules/media; tested live too.
- New MCP tool `mcp__hatch__check` (hatchd/src/checkTool.mjs, `hatchd --check-mcp <dir>`): dry-run bundle + smoke, typecheck, UI-thread rule; writes nothing.
- Mac, CLI 2.1.337 with a fake API, 8 cold turns each of Write+Read+Edit: 8/8 both, medians 1201/1300 ms before vs 1725/1023 ms after (noise larger than any difference). Harness 311/311 and review 14/14 before and after.
- Not stopped by this: a bug in the CLI's rules; Claude writing auto memory that later turns read. The strong wall is a second Linux user (maintainer APK).
### Swapshop: the friends' app store ships built in (2026-12-10, feat/swapshop)
- New built-in app `apps-default/swapshop` (rebuild of the owner's phone-made "Shelf"; different id, Shelf untouched). One group per shop; each person opts apps in to their plank; friends tap Get, which opens Hatch's own "Add it?" (`device.openUrl`). Putting up uses `hatch.share.link`; icons go in the record as data URIs (144 px, 96 px over 24,000 base64 chars). Mac-rendered 144 px tiles were 18,500 to 22,300 chars; phone sizes are logged ("icon <id> <px> <chars>") and need measuring on the S23.
- "Got it" by link identity: `miniApps.list()` entries now carry `shareId` (the /a/ id of the link a received app came from).
- Kit `useBack(fn)`: Android Back runs `fn` for the app in front only (one React instance hears Back for every open local app), and not while a kit dialog is open. GroupSwitch uses it: Back from a group goes to the group list. Swapshop uses it for chooser -> shop -> shops.
- Registered in `bundle:defaults` and SHIPPED_APPS, so DefaultApps.kt installs it on phones that lack it. Seam for sending inside Hatch in swapshop/share.ts putUp.
- Render fixtures: research/premium/render/fixtures/swapshop-*; pictures in research/premium/swapshop/.
### Shelf gaps (2026-12-10, feat/app-links-api)
- `hatch.share.link(appId)`: the share link as a string (same link Share sends, made or reused). New personal grant `shareLinks`, asked once per app, never for received apps.
- `hatch.device.openUrl` on a Hatch link (/a/, /j/) starts ShareLinkActivity / JoinActivity explicitly, so the receive or join question opens even if Android would pick the browser.
- expo-clipboard reads (`get*Async`) go through a personal grant `clipboard` (app/src/runtime/clipboard.ts); copying and `has*Async` stay open.
- Kit FAB slides away while scrolling down and while a kit dialog is open (overlays.ts).
- Hatch bar: the idle bar steps aside while an app's own field has the keyboard (it rode the keyboard and took taps above the keys).
- Not done: a "shipped" flag on miniApps.list (owner: built-in apps count as yours). Sending an app to a group inside Hatch without links: design/SHARE_TO_GROUP.md (needs a packages/bare record type).
- Icons for other phones: no new API; `miniApps.icon` file read as a base64 data URI (sdk/miniapp-CLAUDE.md). Its size per icon needs measuring on the S23.
### Hatch updates reach a customised home again (2026-12-10, fix/home-update-merge, hatchd 0.8.16)
- Phone: update 2fe4a5c7 (8cffc6e, the drawer search lifted into the shipped home) waited with "checks: The app could not be built:" and nothing after it. Two causes. (1) resolveUpdate kept only the first line of the check error, which is the heading. (2) The owner's own SearchField (end of drawer.tsx) and the shipped one (higher up) were both added outside any conflict, so the merge declared SearchField twice and esbuild refused it. The conflict turn was told to change nothing outside the markers, and a merge with conflicts got no fix turn. Reproduced with the 3 phone patches applied to the 78c714b home, merged with 8cffc6e.
- Fix: bundleApp throws `file:line:col: what` lines (worklet plugin errors unwrapped, notes kept), never an empty message. Every failure reason is all its lines joined (checks.mjs failureLine), in hatchd.log, the app's log, the stamp (`reason`) and Changes (history.update.why, under the waiting note). The conflict turn is told to look for things the merge put in twice; failed checks after the conflict turn now also get one fix turn with the real error. The merge shows in the app's chat as one turn (fixing.merge.request, then Claude's lines or why it waits) and Claude's lines go to the app's log.
- Tests: defaults.test.mjs (duplicate function through the real build; a failure never waits without a reason), harness 24 (fake Claude: conflict turn leaves the duplicate, fix turn gets the build error; unfixable waits with the reason in stamp, log, Changes and chat; fixable lands as one change).
### One search in the drawer (2026-12-10, fix/drawer-one-bar)
- Kit `useHatchBarAside(on)`: while on, the Hatch bar's idle pill fades out (motion short) and takes no touches; typing, working, done, Undo and the sheet still show. Home calls it with `drawerOpen`, so the drawer's field is the only search on screen. A home that does not call it is unchanged.
- ItemCell: a release more than SLOP from the press is never a tap (a fast swipe right after home restarted, build 248, opened the icon it started on). Why JS saw no move for those swipes is not known yet: needs a touch log on the S23.
### Logo: Crack ships everywhere (2026-12-06)
- Owner picked direction 1, Crack (an egg whose crack is the Hatch wave, cap tipped open), from
  the 8 in design/logo/ (sheet in design/logo/png/). gen.py marks it CHOSEN and also writes
  icon-square.svg and mark-light/dark.svg for it; design/logo/export.sh rasterises it (rsvg-convert)
  into app/assets and site/assets. Rerun both after any change to the mark.
- Android: adaptive foreground (cream egg), jade background (#056b5b), Android 13 monochrome
  layer, legacy square and round from icon.png. Checked in a prebuild: mipmap-anydpi-v26 uses all
  three layers; the egg reaches 30.4 dp from the centre, inside the 33 dp safe zone. Circle,
  squircle, rounded square and teardrop masks, normal and themed: design/logo/png/01-crack-launcher-masks.png.
- Splash: new plugin withHatchSplash replaces the Expo template's placeholder splashscreen_logo.png
  (expo-splash-screen is not a dependency) with jade plus the egg; Android 12+ splash background
  is the same jade, so the system splash shows only the cream egg.
- Site: favicon.svg, 32 and 16 px PNGs, apple-touch-icon on every page; header is the Crack mark
  (assets/mark.svg, primary) next to the Bricolage word (the Fraunces lockup clashed with the
  Bricolage display type). og.png and marketing/visuals/square.png re-rendered from card.html.
  site/card.html and the live mempoolsurfer.com Hatch card use icon.svg.
- The in-app wave (bar, onboarding hero, mini-app badge) is the product mark, not the logo: unchanged.
### Groups and workers: apps with friends, real networking (2026-12-06, SPEC 6.10)
- Spike (research/p2p-groups, research/torrent-spike): Bun cannot run Holepunch (1.3.10 panics in
  uv_get_osfhandle; 1.4.5 stubs uv_udp_*, uv_getaddrinfo, uv_thread_create); Bare can. Mac, Bare,
  two processes on one LAN: paired 333 ms, writable 55 ms, round trip 28 to 34 ms, 4 MB blob at
  16.2 MB/s; idle Bare 29 MB RSS. WebTorrent under Bare (Sintel, 129 MB, peers only): metadata
  382 ms, first byte of a 1 MB range 155 ms, all of it in under 10 s, 16.8 MB/s peak.
- packages/bare: the groups engine (Autobase + Hyperbee per group, blind-pairing invites,
  Hyperblobs files, removal by moving to new keys, the app package in the group) and the worker
  host, one entry (`main.js groups|worker`). Tests: engine (6), processes under Bare (4: incl. an
  app reaching only its own groups, a crashing worker), the eight examples synced between 2 or 3
  engines on a local DHT, and the Torrent worker seeding 3 MB in one Bare process and
  downloading plus streaming it in another (metadata 258 ms, done 507 ms, Mac).
- Native (modules/hatch-runtime): BareHost (spawn, frames, logs), GroupsEngine (one process,
  restart with backoff, suspend 2 minutes after Hatch leaves the screen), GroupsCatchUp
  (WorkManager, about every 30 minutes), HatchBareModule (calls scoped to the app; workers need
  the `net` grant for apps from someone else), Workers (one process per app), JoinActivity (App
  Link target, "Jorik invited you to Trip to Lisbon"), GroupApps (creator publishes, members
  update with an Undo notification, a member's own change is a fork).
- JS: `hatch.group`, `hatch.worker`; kit `useGroup`, `useGroupList`, `InviteButton`, `GroupStart`,
  `InviteQr`, `groupStatus`. "Add someone" in the conversation sheet of apps with groups.
- Examples: trip-split, photo-feed, file-drop, group-chat, shopping-list, meetup-poll, chores,
  word-game, torrent. trip-split, group-chat and torrent ship as defaults.
- site/: `.well-known/assetlinks.json` (dev.hatch, release key SHA-256) and `/j/` (the invite
  page; Caddy must serve `/j/*` with `j/index.html`).
- Found on the way: bare-net's `listen()` without a host binds only `::1`, so no torrent peer
  could connect in; workers get a `net` that binds every interface, as Node does.

### Groups: open decisions
- **Share links: one data primitive** (review pending). shares.js is a plain Hypercore of sealed
  blocks with no group dependency; it can move onto an Autobase view or a group's blobs by
  replacing _seed/_header/_download.
- **Who can change a shared app** (owner, undecided). Now: the creator's changes reach every
  member automatically, each member can Undo (notification), and a member who changes their
  copy keeps their own version (updates stop for them). Alternatives: members propose changes
  the creator accepts; anyone's change reaches everyone.
- **Hosting the server** (`packages/mailbox`): built, nothing runs. Who hosts it, where, and whether Hatch ships its address
  (`SERVER` in GroupsEngine.kt) is the owner's decision.
- **Waking a phone** (push, not built). Without it a phone in a pocket hears of a change in its next background job, about
  every 30 minutes. `blind-push` can wake it through Google's messaging without the server or Google learning what changed, but
  Google then sees when each phone is woken, and it needs a Google project, its library in the APK and Play services.
  Recommendation: measure the server alone on two phones first; add it only if half an hour turns out to be too long.
- **WebRTC** (browser WebTorrent peers): out of scope. It would take `react-native-webrtc` in the
  app process (a native WebRTC build; its APK size needs measuring), data channels
  bridged into the worker over the frames, and a `webrtc-polyfill` shim in the worker that
  forwards to it. Not trivial.

### Bar: the idle mark draws again, "Ask Hatch" no longer sits off centre (2026-12-06)
- Owner (S22 Ultra, build 92): "Ask Hatch" had a lot of empty space to its left. The text centre
  was 18 dp right of the pill centre. Cause: the idle pill holds the Hatch mark, a 28 dp `Wave`,
  then an 8 dp gap, then the label, centred as a group (DESIGN 5.2, mark at left). `Wave` insets
  its path 16 dp from each end (tokens.wave.insetX), so a 28 dp wave had max(1, 28 - 32) = 1 dp to
  draw in and drew nothing: an empty 36 dp slot, half of which (18 dp) pushed the label right. The
  in-app idle pill (mark only) was an empty pill for the same reason, and so were the sheet's
  28 dp and 16 dp marks.
- Fix in the kit: packages/kit/src/waveGeom.ts shrinks the inset to width / 8 for small waves
  (full size waves keep 16 dp) and uses a finer sample step, so a small mark keeps 3/4 of its
  width. `Wave` has a new `still` prop; the idle mark uses it (DESIGN 5.2: "Still"). Test:
  packages/kit/test/waveGeom.test.ts (drawable width at the sizes the bar uses, and the home pill
  fits mark + gap + label with even sides).
- Build 94 follow-up (same day): the mark drew right after install, then was gone again at
  rest. Cause: `still` kept the path in a Skia `usePathValue` shared value that changed only
  once. Skia records a canvas with each shared value's JS-side value (the empty initial path)
  and pushes new values only when they change, so every re-record of the canvas (resume, home
  reload, the bar's ui.json load re-rendering it) left it blank. A moving wave changes every
  frame, so it never showed this. Fix: `WaveMark` (packages/kit/src/waveMark.tsx), plain SkPaths
  built once per size, no shared values or clock. It is also redrawn to read at 28 dp: three
  short parallel waves stacked so they never cross (tokens.wave.mark), instead of three
  overlapping layers that looked knotted. The `still` prop on `Wave` is removed again. Tests in
  waveGeom.test.ts: the strokes stay inside the box and apart, every render and remount gives
  the same mark, and a source guard keeps shared values and the clock out of the mark and the
  idle pill on `WaveMark`. Not verified on the phone by this agent.
- Malleability: the bar's look (idle pill layout, mark size, widths) is decided in APK-only code
  (app/src/bar/HatchBar.tsx and the kit tokens). It should move into editable code later, like
  home; not done in this fix.

### Phone polish: reply text, never-built apps, mock API cwd (2026-12-06)
- The reply is the text after the last tool use. hatchd joined every text block of the turn, so
  working talk ("Good. Now the notes.") led the chat answer and the Done line. #claudeTurn now
  resets the answer on each tool; the client's live answer resets on each tool too. Harness 16
  (fake claude TALKY) checks the done answer and the chat answer.
- A new app whose first making gives up (or is stopped) is removed and stays removed. git.discard
  removed the folder, then the chat line ("error"/"stopped") made .hatch/ again, and home lists
  every folder, so a stub icon opened "hit a snag". appendChat no longer creates a missing app
  folder; Engine.#discard drops the warm claude; `removed` is true on the error (and on a stopped
  done); Grid and HomeHost refresh on it. The chat goes with the folder (this matches the existing
  "a new app that never worked is removed" in engine.mjs and client.ts); the bar's gaveUp copy
  asks the person to say it another way. Harness 17 (fake claude NEVER_BUILDS) checks no folder and no list entry.
- scripts/engine/test/mock-api.mjs looked for "Working directory:", but Claude Code 2.1.337 says
  "Primary working directory:", so cwd was undefined and Write got a relative path. It now matches
  case-insensitively, with the probe's `pwd` line as a fallback. Verified on the Mac: hatchd +
  real CLI 2.1.337 + mock (EngineV2's env prefix) logs the cwd, writes an absolute path, bundles
  and commits. Not re-run on the emulator.

### v2 engine in its own process (2026-12-06)
Problem (owner's S23): removing Hatch from Recents killed the app process ("remove task", adj 900)
and with it hatchd, Bun and claude (phantom processes of that process), so a sign-in or turn died.
- EngineService runs in `:engine` (`android:process`, `stopWithTask="false"`) and hosts EngineV2.
  hatchd is now a child of the engine process. The app process binds to it (EngineClient: a small
  hand-written binder, CALL + LISTEN, status maps as JSON); hatchEngine's JS API is unchanged.
- EngineV2.start keeps the service started. AOSP 14 to 16 do not kill a process with a started
  service on "remove task" (ActivityManagerService.killProcessesForRemovedTask checks
  hasStartedServices). Foreground (dataSync, notification "Hatch engine") during turns, as before,
  and now during a sign-in too (hatchd holdWake around `claude auth login`). With a foreground
  service Android skips the remove-task kill for every Hatch process.
- HatchRuntimePackage skips Foreground, the Nearby receiver and the spare React instance in `:engine`.
- Emulator (API 36, release APK from CI): slow mock turn (SLOW_MS in mock-api.mjs), Home, then
  `am stack remove`: logcat "task removed; the engine keeps running (foreground=true)", engine,
  libbun.so and claude kept their pids, the turn ran to the end. Idle (no foreground): engine kept
  running too. App process killed and reopened: same hatchd pid, a new websocket from the app uid.
  Engine process JVM: 17.9 MB PSS.
- Not tested on device: One UI's remove-task path; the sign-in hold (needs a real login).
- Idle and in the background for about a minute, Android stops the started service; the engine
  process is then cached and can be frozen or killed. Hatch restarts hatchd when it reconnects.
  Keeping it always would need an always-on notification.

### A5: "Make it feel unbelievably good" (2026-12-05)
Built to design/interaction/INTERACTION.md with the owner decisions in its section 10 (manager
defaults). DESIGN.md, tokens.ts (design and kit copy) and COPY.md carry INTERACTION section 9.
- Bar (app/src/bar): HatchBar rewritten. BarWave draws the wave on the pill's lower edge, a spark
  per step, the Done sweep (reverse and secondary for Undo and Go back), the usage-limit dots and
  the hold charge in one Skia canvas per pill. One Reanimated frame callback integrates phases,
  amplitude, mic level and step boost; it runs only while the pill is expanded or listening.
  Status lines roll (10 dp in and out) and hold 1.2 s each; the heard capsule lifts the sent words.
  Done = settle 280 ms, sweep 420 ms with a drawn check and the `done` haptic at 280 ms, hold to
  1.8 s, then idle with Undo inside the pill (92 dp wider, 84 x 32 chip, 2 dp line draining over
  10 s). Undo and Go back are reverse turns ending in Done with Undo. Auto-fix is calm Working
  ("Fixing a small problem…"); red only when Hatch gave up (two lines, 76 dp, 4 s). Stop shows
  "Stopped. Your app is as it was." (hatchd already discards the half-done change). Usage limit:
  amber dots for 4 s, then idle with an 8 dp amber dot; tap opens the detail with "Tell me when
  it's back" (bar/notify.ts schedules the notification).
- Gestures: one Gesture Handler pan (worklets) on the idle pill: tap types, a 250 ms hold talks
  (charge circle, `talkStart`, voice glow), 64 dp sideways cancels, drag up 24 dp above the pill
  points at (apps only), swipe up opens the sheet. Home: a silent hold shows "Keep holding for
  home options" at 1.5 s and opens the menu at 3 s (replaces HomeHost's EscapeHold).
- Point-at (bar/PointAt.tsx): crosshair 56 dp above the finger, one outline gliding on `spatial`
  with a 12 % scrim cut-out, label chip, wavy thread back to the bar; cancel when the crosshair is
  over nothing or the finger drops below the pill's centre line; release with no words keeps the
  outline and opens typing "What should change here?". The hit test runs on the UI thread against
  rects measured from JS on entry and every 100 ms.
- Sources and tags: hatchd's bundler builds with esbuild jsxDev; the host's react/jsx-dev-runtime
  (app/src/runtime/jsxDev.ts) passes `hatchSource` to kit components and wraps Pressable, Image,
  TextInput, Switch and the Touchables. packages/kit/src/registry.ts registers every tagged
  element (kind, key props, source) and gives measureTags, changedTags and outermost. hatchd
  appends the target to Claude's prompt only; the chat keeps the person's words (harness checks).
- New app on home: a drop flies from the bar to the new icon (bar/Birth.tsx, `born` haptic, kit
  markBorn and the dotted ring from making.ts); the first look opens from the pill with a clip
  reveal; the app's bar is already Working because hatchd's hello now carries running turns and
  the client adopts turns started by another window.
- What changed (bar/Reveal.tsx): version wash down the screen and up to three afterglows on new,
  moved or restyled elements, measured before and 320 ms after the reload.
- Timeline sheet: rail with a picture of the app after each turn (bar/snaps.ts: quarter-size JPEG
  at <apps>/<id>/.hatch/snaps/<commit>.jpg), Now marker, live steps with a tiny wave, Stop, steps
  checklist, Go back to here without a confirm (dims later turns, closes the sheet, the bar runs
  Going back).
- Voice, Change it, onboarding and launcher polish (written by the manager from the A5 reports):
  - **Voice and native** (4f3afe0, 663480e; CI green in run 47584357155): hatch-voice uses
    SpeechRecognizer with prefer-offline, live partial words and a mic level of about 30 updates
    a second. An empty final result falls back to the last partial words. performHaptic(name)
    uses Android haptic constants with an expo-haptics fallback; a plain tap is VIRTUAL_KEY.
    Change it: a native launch extra opens the bar in Typing, dropped after 10 s so Recents
    does not reopen it. Mini-apps from home open with a clip reveal. Spoken replies are off by
    default. The "Claude is back" notification is in app/src/bar/notify.ts.
    Gap: sdk/hatch.d.ts types changeIt(id) without the optional rect (only the host uses it).
  - **Onboarding and launcher polish** (28d834c, d626b65, cb7a539; CI green in run 47584357155):
    packages/kit/src/making.ts draws the turning dotted ring while an app is being made and
    closes it when the app is ready. Spring press, lift and folder press. Haptics on page snap
    and icon drop. The home menu pops out of the icon, home scales back under the drawer, and
    a dark fade sits behind the status bar. app/src/onboarding/ has 7 screens with one hero wave:
    Hello, Getting Hatch ready (engine status), sign in, batched permissions (including
    "Allow restricted settings" and the Samsung "Never sleeping apps" link), backup, set as
    home, and the first-app finale. Grid.tsx and EngineSetup.tsx read the engine status.
    Gaps: Android cannot report whether install-unknown-apps is on, so there is no tick for it.
    Home-app changes reach an existing install only after "Reset home". The v2 error reasons
    show only after commit 9fdc57d (branch a5) lands, which waits for v2.
  - Nothing from A5 has run on a device yet. 60 fps is unmeasured; the fallbacks are listed above.

### A5 decisions
- hatchd 0.4.0: `prompt` takes `target` (point-at), `hello` returns `turns` (running turns for a
  late window), the tool event keeps `turn.status`. Bundles are built with jsxDev, so they
  require `react/jsx-dev-runtime` (in externals.json and hostModules).
- No cross-fade from a picture of the old version: Fabric swaps the new tree in one commit, so the
  wash carries the change.
- Elements without a source location (the host's own chrome) are never pointable or glowed.
- The new-app lead in Working is a letter tile, not the generated icon (no extra native call
  per render).

### Then 2: nearby, sharing and the sandbox (2026-12-05)
Status: builds in CI (see below). **Needs a two-device test** for everything Nearby; the
one-phone parts (.hatch round trip, locked-app prompts) need the owner on the S23. Not run on
an emulator: host swap was 14.0 of 14.3 GB used and the running emulator belonged to another agent.
- **New Google Play services dependency:** `com.google.android.gms:play-services-nearby:19.3.0`
  in modules/hatch-runtime (19.4.0 and later are built with Kotlin metadata 2.3/2.4, which the
  project's Kotlin 2.2 cannot read). Nearby (hatch.nearby and Send to nearby phone) needs Play services on
  the phone. The S23 has them; a de-Googled phone or F-Droid build would not.
- **hatch.nearby** (HatchNearbyModule + NearbyHub, Kotlin): P2P_CLUSTER, every incoming
  connection accepted. advertise, discover (`nearby:found` / `nearby:lost`), connect, send
  (`nearby:payload`, at most `maxBytes` = Nearby's BYTES limit), disconnect, stopAll, plus
  `nearby:connected` / `nearby:disconnected` / `nearby:stopped`. One client per process; Nearby
  allows one advertising and one discovery session per app, so the last caller takes over and
  the other gets `nearby:stopped`. Bytes cross the bridge as base64. It asks for the Android
  Nearby permissions itself. Everything an app opened closes when it closes or reloads.
  `dev.hatch.share` is reserved for Hatch.
- **Grants** (dev.hatch.runtime.Grants, native): keyed by the calling React instance
  (`Instances.idOf(reactContext)`): "local" for the shared instance and home (pass everything),
  "received:<appId>" for an app from someone else, "spare:<n>" for a warm spare (denied).
  Locked for received apps: shell, files, ble, nearby, wifiDirect, net (raw sockets), startIntent,
  openApps, location, camera, mic, contacts, calendar, ask. First use shows a native dialog
  "<App> wants to use <thing>. Allow?" with Allow once / Always / No (COPY.md section 6).
  Allow once and No last for that run of the app. Always is saved in Hatch's private storage
  (files/hatch/grants/<id>.json), which is what the check reads, and mirrored to
  `<app>/.hatch/grants.json` (never read back: the app's own folder is writable by the app).
  `shell` is never granted ("asked for something Hatch never allows").
  - `suspend fun checkGrant(instanceId: String, capability: String): Boolean` (runtime) and
    `Grants.checkGrantAsync(...)`. hatch-core's `Grants.checkGrant(instanceId, capability)` keeps
    its synchronous shape and now delegates: it waits for the answer off the main thread (Expo
    AsyncFunction bodies) and never waits on the main thread. hatch-core maps "net.socket" and
    "net.mdns" to the net grant; "net.http" and "net.info" need none.
  - HatchRuntime checks too: a received app can only name itself in readBundle, listApps, logs,
    shared state and store; it never gets the engine token or any Termux/setup call (the engine
    is a shell); openApp (other apps), launchApp and startIntent ask first.
- **Received apps run in their own React instance** (Instances.kt, like A4's HomeHost):
  MiniAppActivity uses a per-app ReactHost when the app is in Hatch's private received list
  (files/hatch/received.json), not when app.json says so. One spare instance is warmed 5 s after
  start when any received app exists, and again after one is used. The instance is destroyed
  when the app's activity finishes. The app gets `origin: "received"` as a launch prop: no Hatch
  bar, no engine calls, and no Fix it on its crash screen.
- **Send to nearby phone** (Share.kt): `hatch.share.sendNearby(appId)` zips the app folder
  (source, NOTES.md, app.json, dist/app.js; never .hatch/, node_modules/, .git) and shows a
  native sheet: "Send <App>" / looking / phones found (tap one) / "Sending to <phone>…" /
  "Sent to <phone>", or "That didn't send…" with Try again. Over `dev.hatch.share` it sends a
  JSON header, then the zip as a FILE payload; the receiver acks when the file is in.
  The receiver listens only while a Hatch screen is in front and no app is advertising. It shows
  "<phone name> sent you <App>. Add it?" (the sender is the phone's device name). Add it unpacks
  (safe paths only, 64 MB cap, needs app.json and dist/app.js), picks a free id
  (tip-splitter-2 if taken), sets app.json origin "received" and from, and toasts
  "<App> is on your home screen." The first time a Hatch screen opens without the Nearby
  permissions, Hatch asks for them once, so a phone can receive without having sent first.
- **Share as file**: `hatch.share.shareFile(appId)` writes `<App>.hatch` to the cache and opens
  the share sheet (through expo-sharing's FileProvider). ImportActivity opens .hatch files
  (VIEW for octet-stream/zip and paths ending .hatch; SEND for octet-stream/zip): "Add <App>?" /
  "Someone sent you this as a file. It starts locked."
- **The A1 grid** has a long-press menu (Send to nearby phone, Share as file) until A4's home
  takes over, and redraws on `HatchShare` `onAppsChanged`.
- **Background mode, the part nearby-chat needs** (BackgroundService): opening an app with
  `"background": true` starts a foreground service (type connectedDevice; the manifest declares
  connectedDevice|dataSync) and a partial wake lock. The notification "Running in the background"
  lists the apps, with a Stop action each (first three). Stop closes that app. The service stops
  when the last background app closes.
- **examples/nearby-chat** (`background: true`): both phones advertise and discover
  `dev.hatch.example.chat`; the smaller random tag connects. Messages are JSON; the last 200
  stay on the phone. When a message arrives and the app is not on screen, it posts a
  notification. Ships as a default app (bundle:defaults).
- **Tests:** `bun run check` passes, with new bun tests (app/src/runtime/test/nearby.test.ts:
  facade bytes and strings, release on close, gated-require scan) and d.ts conformance for
  hatch.nearby and hatch.share. App typecheck passes.

### Then 1: hatch.net + udp-ping, hatch.ble + ble-scanner (2026-12-05)
- **modules/hatch-core** (Kotlin, Expo modules; first CI build with them: run 47568498051, success):
  - `HatchNet`: tcpConnect, tcpListen (net:accept), udpBind with multicastGroup (net:data), send,
    close, http (OkHttp from react-android, so no CORS), mdns.register/discover (NsdManager,
    resolves queued one at a time), localAddresses. A WifiManager MulticastLock is held while
    any multicast socket is open (counted). Multicast joins the wlan interface.
  - `HatchBle`: advertise/stopAdvertise (BluetoothLeAdvertiser) and the GATT server
    (start, stop, setValue, notify; reads answered from the stored value; writes,
    prepared writes, CCCD subscribe/unsubscribe and connections reported as events).
  - Handles belong to the module instance (one per React instance); OnDestroy closes them all.
  - Sockets start reading only when the facade calls `resume(h)` after it has recorded the
    handle, so no data or accept event can arrive before JS knows the handle.
  - **Grants hook:** every call goes through `dev.hatch.core.Grants.require(appContext, cap)`,
    which calls `Grants.checkGrant(instanceId, capability)`. It allows everything for now.
    Capabilities: net.socket, net.http, net.mdns, net.info, ble. The instance id comes from
    the AppContext natively.
- **Facades** (app/src/runtime/net.ts, ble.ts, wired in hardware.ts and hatch.ts):
  - Scoped per app: an app only sees events for its own handles (accepted connections become
    its own). Events come through `hatch.net.on(name, fn)` and `hatch.ble.on(name, fn)` with
    the SPEC names (`net:data`, `ble:device`, ...).
  - hatch.ble scanning and the GATT client wrap react-native-ble-plx. Its BleManager is one
    per JS runtime, so a hub runs one scan for all apps (union of service filters, each app
    filtered to its own). Runtime permissions are asked for in JS; ble-plx calls first call
    HatchBle.check (the grants hook).
  - resources.ts: releaseApp closes an app's sockets, BLE connections, scans, advertising
    and server when its surface unmounts. On reload the old version's resources close only
    if the new bundle evaluates; a failed reload keeps them.
- sdk/hatch.d.ts has HatchNet and HatchBle. app/src/runtime/test/dts-conformance.ts makes the
  app typecheck fail if they and the implementation stop being assignable both ways
  (checked by breaking one return type on purpose).
- miniapp-CLAUDE.md: hatch.net and hatch.ble in the API section, one example each; Bluetooth
  guidance now says use hatch.ble and never create or destroy a BleManager.
- **examples/udp-ping** and **examples/ble-scanner**, built with the kit, typechecked against
  the sdk types and bundled by `bun run bundle:defaults` (8119 and 16305 bytes). They ship like
  the default apps (copied to /sdcard/Hatch/apps when missing).
- Tests: 16 bun tests (bytes, net facade, ble facade with fake natives) in `bun run check`.
- **Not tested on a device.** No emulator run (host swap 4.3 of 5.1 GB used). BLE and
  multicast need the S23 plus a second phone: see "Needs measuring on the S23".

### A4: "Become the launcher" (2026-12-05)
- **HOME activity** (modules/hatch-launcher, `dev.hatch.launcher.HomeActivity`; manifest and theme from
  app/plugins/withHatchLauncher.js): MAIN + HOME + DEFAULT, singleTask, own task affinity, not in
  Recents, `windowShowWallpaper` with a transparent window and React root. Every config change is
  declared, so palette, dark mode, density and font scale never recreate it.
  - Its own React instance (HomeHost.kt: a second ReactHostImpl built like ExpoReactHostFactory,
    packages from the generated PackageList by reflection). It is never destroyed. If it cannot be
    built, home falls back to the shared instance; `setHomeInstanceSeparate(false)` forces that.
  - Home pressed while on home: `onHomePressed {alreadyOnHome}` from onNewIntent (Launcher3's
    focus + BROUGHT_TO_FRONT test). Back: JS BackHandler first, then `onHomeBack`; home never finishes.
- **Native module** `HatchLauncher` (JS facade modules/hatch-launcher/index.ts, mini-apps get it as
  `hatch.launcher`, typed in sdk/hatch.d.ts). Every P0 and P1 item in design/LAUNCHER_FEATURES.md
  "Native items" is built; four are partial (marked there). Highlights:
  - apps.list across profiles with category, suspended, work, paused; `onAppsChanged` from
    LauncherApps.Callback; launch with a scale-up from the icon rect; shortcuts, pin, info, uninstall.
  - Icon cache (cacheDir/hatch-icons, PNG per package + options, dropped on package change):
    system mask, circle, squircle, rounded, square, teardrop, custom corners; legacy icons wrapped;
    themed (monochrome) icons; work badge; ADW/Nova icon packs (appfilter.xml).
  - AppWidgetHost (id 0x48A7): bind (silent, else ACTION_APPWIDGET_BIND), configure, reconfigure,
    resize (SizeF list on 12+), restore after backup, pin requests. `<HatchWidget>` views are kept
    natively by id, so they survive JS reloads and self-edits.
  - NotificationListenerService: counts per "pkg" / "pkg@user" (skips ongoing, group summaries and
    canShowBadge=false), now playing from media sessions.
  - Wallpaper colours with live `onColorsChanged`, wallpaper offsets for page scroll, the picker.
  - isDefaultHome / openHomePicker (RoleManager ROLE_HOME, fallback ACTION_HOME_SETTINGS);
    expandNotifications by StatusBarManager reflection, fallback to Hatch's accessibility service,
    which also does double tap to lock. Next alarm, battery.
- **Kit launcher components** (packages/kit/src/launcher.tsx, sdk/kit.d.ts): AppIcon, AppGrid, Dock,
  Folder + FolderIcon, Drawer (A-Z, letter scroller, search ranking), WidgetSlot (+ resize
  handles), WidgetPreview, NotificationDot, ItemCell (tap / long-press / drag / swipe), hooks
  useInstalledApps, useNotificationCounts, useIconUri. Mini-app icons are HatchRuntime.appIcon, the
  same PNG Recents shows.
- **Default `home` app** (apps-default/home): At a Glance (date, alarm, charging, now playing),
  4 x 5 pages with dots and wallpaper scroll, dock, folders, widgets with picker and resize, dots,
  swipe-up A-Z drawer, swipe down for the shade, long-press menus (app: shortcuts, App info,
  Uninstall, Hide; mini-app: Change it, Send to nearby phone, Share as file (hatch.share), History
  (the bar's sheet, A3), Delete; "From {sender}" on received apps), drag and drop (move, dock, folder, remove, page flip at the edge),
  Home settings (grid, labels, shape, themed icons, icon pack, dots, double tap to lock, hidden
  apps, use as home screen). Search is the Hatch bar: typing filters the drawer, the last row is
  "Make: <text>", Enter opens an exactly named app (app/src/runtime/barSearch.ts) or goes to Claude.
  `layout.json` holds where things sit (schema in layout.ts and miniapp-CLAUDE.md).
- **Safe mode** (SPEC 3.3, app/src/home): the fallback home (SafeHome.tsx) is compiled into the APK:
  an A-Z grid of every app plus the banner Undo last change / Fix it / Reset home. It takes over when
  the home bundle fails to load, throws while rendering (a new build that breaks while an older good
  one is on screen keeps the older one instead), or the home instance crashes twice in 30 s
  (SafeState.kt, counted natively). Holding the Hatch bar 3 s opens the same menu on any home.
  Undo = restore to History's second row; Fix it = hatchd fix turn with the error; Reset = copy
  apps-default/home back from the APK (keeps .hatch).
- **Self-editing home**: hatchd's classifier already routes home requests to `home`. The home rules
  in sdk/miniapp-CLAUDE.md now give the layout.json schema and say never remove the drawer or the
  ability to open apps.

### A3: "Change an app" (2026-12-05)
- **Hatch bar in every mini-app** (app/src/bar/HatchBar.tsx), host-rendered above the surface:
  - Resting (DESIGN 5.2a): after 3 s idle in an app the pill morphs (300 ms) into RestingLine.tsx,
    a 56 dp living wave line with a blurred glow, 16 dp above the navigation inset. It is mounted
    only while resting. A touch within 48 dp brings the pill back: MiniAppHost sees every touch start
    with onStartShouldSetResponderCapture (returns false, so it never takes the touch) and sends
    `bar:touch`. "Remove animations" draws the line still.
  - app.json `"bar": "hidden"`: nothing shows while idle; the bar appears for Working, Done, Needs
    and Error. useHatchBarInset() and `<Screen>` drop the 64 dp reserve (kit HatchBarProvider).
  - Two-finger long-press anywhere in an app (RNGH 3 useLongPressGesture, 2 pointers, 500 ms) opens
    Typing via the bus (`bar:open`).
  - Swipe up on the bar (PanResponder capture, vertical only) opens the sheet. Tap while Working
    opens the sheet to watch live (DESIGN 5.6).
  - Auto-fix: hatchd sends `fixing`; the bar shows Error ("That didn't work.") for 2 s, then
    Working "Fixing it…".
  - Bus `bar:sheet` {appId, mode, target?, targetName?} opens the sheet from elsewhere (for A4's home
    long-press History).
  - Screen gets a `top` prop (pads the status bar when there is no AppBar).
- **Hatch updates reach hatchd:** start.sh only syncs new hatchd files when hatchd starts, so after an
  APK update the old daemon kept running. hatchd VERSION is now 0.3.0; when `hello` reports another
  version, the app copies the engine files and restarts hatchd once (`bun run check` keeps the two
  version strings equal).
- **Prompts inside an app** go to that app's persistent session (A2 wiring; the harness checks the
  session id stays the same and is marked started).
- **Conversation sheet** (app/src/bar/Sheet.tsx): chat from `.hatch/chat.jsonl` via hatchd `chat`
  (now also returns `turns`: one entry per turn, steps collapsed by hatchd into COPY.md lines such as
  "Changed the main screen · 2 edits"). Live turn with Stop. "Go back to here" per turn (restores
  that turn's commit; hidden on the newest). New conversation with the COPY.md confirm dialog (a new
  session id; NOTES.md stays; a divider marks it). History mode (one row per change, Go back to here).
  On home: "Recently made" (hatchd `recent`, apps by newest change; tap opens). Back closes it;
  drag the handle down to close.
- **Undo and History:** the Done Undo chip for 10 s (A2) now also undoes theme changes. Restore =
  git checkout <commit> -- <id>/, rebundle, commit (A2), checked again by the harness.
- **Auto-fix hardening** (hatchd/src/engine.mjs):
  - Once per turn, with the error and the tail of logs/<id>.log.
  - Live bundles stop before the end-of-turn bundle (one used to land after it and race it).
  - Every bundle starts with `// hatch-bundle <seq>`; the host reports renders with that seq, and
    hatchd ignores reports about older builds.
  - The host counts a build as good after 1 s without any error (render, effect, timer or handler);
    an error in that window reports `rendered ok:false` and puts the last good build back on screen.
  - A change that still fails after the fix is discarded and the last commit is rebuilt, so a bundle
    that built but failed to render never stays on disk.
- **Error boundaries and the crash screen** (MiniAppHost.tsx, errors.ts, guard.ts): crash.* copy with
  Undo last change (restores History's second row; hidden when there is none), Fix it (hatchd `fix`:
  one turn with the error and the log tail, shown in the chat and History as "Fix it"), Try again and
  Close. Errors in event handlers and timers are attributed per app in the shared instance: each
  bundle gets its own React (createElement), react/jsx-runtime and timers (setTimeout, setInterval,
  requestAnimationFrame, setImmediate, queueMicrotask, passed as function parameters). Every on*
  function prop is wrapped (cached per function, so identity is stable; worklets and functions with
  own properties are left alone). A caught error goes to that app's crash screen and is not
  rethrown. A rejected async handler is logged to the app's log, not a crash. Unattributed errors
  fall back to the sourceURL marker, then to the only open app.
- **theme.json** (packages/kit/src/theme.tsx, HatchRuntimeModule readTheme/watchTheme):
  - The kit reads /sdcard/Hatch/theme.json natively and watches it with a FileObserver on
    /sdcard/Hatch (CLOSE_WRITE, MOVED_TO, DELETE; 100 ms debounce) -> `onThemeChanged`. Every
    ThemeProvider re-renders, so every open app restyles live. A broken file keeps the last good look.
  - Overrides (DESIGN 10): mode, seed, colorfulness (Neutral, TonalSpot, Vibrant, Expressive),
    roundness (radius sm/md/lg; Paper roundness), density (space x0.75/1/1.25), textScale, fontFamily.
  - Seed precedence: `<ThemeProvider seed>` prop, then theme.json seed, then the wallpaper.
  - Amber attention family: tokens.attention.seed harmonized to the current primary
    (Blend.harmonize), tones 40/100/90/10 light and 80/20/30/90 dark.
  - **Routing in hatchd** (hatchd/src/theme.mjs): "make everything rounder" (on home or inside an
    app: "everything/all my apps" plus a look word, and no dock/icons/grid words) becomes a theme
    turn. Common requests (rounder, squarer, denser, roomier, dark, light, bigger or smaller text,
    more or less colourful) are decided by rules with no claude call; anything else (a colour, a font,
    "cosy library") is one tool-less Haiku call with a JSON schema. hatchd validates and clamps, then
    writes theme.json atomically. theme.json is outside the git repo, so hatchd keeps its own history
    in /sdcard/Hatch/.theme-history.json; Undo restores `<id>^`, History works with appId "theme".

  - **Token off shared storage** (security fix): the hatchd token was /sdcard/Hatch/.token, which a
    received app could read through expo-file-system and then drive hatchd. Now Hatch keeps it in its
    private files (Engine.token), passes it to Termux in the RUN_COMMAND start (`start.sh --token`),
    and start.sh stores it in ~/.hatch/token (Termux private home, mode 600), where hatchd reads it.
    The old /sdcard token is deleted by both sides and never reused. A changed token restarts hatchd,
    which is how a pre-0.3.0 hatchd is replaced on upgrade. Hatch refreshes ~/.hatch/start.sh from the
    engine folder on every start, because older installs have a start.sh without --token.

### A3 tests
- **hatchd harness** (hatchd/test/harness.mjs + fake-claude.mjs; part of `bun run check`, so CI
  runs it). A fake claude speaks stream-json and edits files; the harness plays the phone (opens
  apps, reports renders late and out of order on purpose). About 20 s. 29 checks pass, including:
  new app, change in the same session, live and stored collapsed steps, Undo and Go back to here
  (files and bundle), render error -> fixing -> fixed, BREAK_ALWAYS -> exactly one fix -> calm
  give-up with the working bundle and source back, bundle error fixed, Fix it committed as "Fix it",
  New conversation (new id, NOTES.md kept), cancel, theme turns from an app and from home (rules,
  2 ms), theme Undo, clamping of bad values, Recently made. It found two real bugs, both fixed: a
  live bundle landing after the final one, and a render-broken bundle left on disk after a give-up.
- **Real claude, once:** "make everything look like a cosy old library, with a serif font" style theme
  request through hatchd with the real CLI: done, theme.json written. An earlier real run of the
  theme call took 44153 ms on the Mac (n=1); that is why common requests now skip claude. Needs
  measuring on the S23.
- **Kit:** bun tests for validOverrides, token scaling (rounder/roomier/bigger text/font),
  colorfulness, the jade-teal primary #056B5B, and the attention family (theme.test.ts). Guard tests
  (app/src/runtime/test/guard.test.ts): handler and timer errors are attributed and swallowed,
  wrappers keep identity, worklets are untouched, async rejections are logged.
- Typecheck (app, sdk) passes.
- **Not tested on a device:** no emulator run (host swap 6.2 of 7.2 GB used). The bar, resting line,
  sheet, crash screen, two-finger gesture, theme FileObserver and the guards inside Hermes are only
  proven by typecheck, unit tests and the CI build.

### A2: "Ask for an app" (2026-12-05)
- **hatchd** (hatchd/src, Node, ws 8.23.1). Protocol header in index.mjs:
  - Connects on ws://127.0.0.1:7457. Hello token auth (timingSafeEqual; token file moved off /sdcard in A3;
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
- Who made it (hatchd 0.8.25): the first start's log line "apps made on this phone: ..." names all of the owner's apps and no received one; own apps still open unlocked; Unlock on a received app works and its next turn may change other apps; what the two extra file reads per app cost in listApps.
- The received app's refusal message (a PreToolUse hook run by the phone's shell): if it does not run, the write is still refused, with the CLI's own words.
- App folder rule (hatchd 0.8.25): that every app on the phone still builds under /sdcard (search hatchd.log and the app logs for "outside this app's folder"); an owner's app that imports from `../<id>/` would now be refused.
- Smoke check (hatchd 0.8.25): that `smokeRun.js` starts (no "smoke check skipped" in hatchd.log), its time per check, and that home loads well inside the 5 s limit.
- Walls (hatchd 0.8.23): a real turn on the phone with the new flags (CLI 2.1.337 linux-arm64-musl): that turns still succeed without Bash, that `/sdcard` vs `/storage/emulated/0` paths match the rules, the extra start time of the `hatchd --check-mcp` process per warm Claude, and how long `mcp__hatch__check` takes.
- Groups: hole punching between two phones on mobile data (CGNAT) and phone to Mac; reconnect
  after a Wi-Fi to mobile switch; throughput phone to phone; that addons load from
  nativeLibraryDir with LD_LIBRARY_PATH; RSS of the groups process and of a worker; time from
  tapping Join to the app open; APK size with Bare (estimate from the pack: 21 MB more
  compressed, 57 MB installed); battery of the 30-minute catch-up job.
- Workers: torrent download speed and video start time on the phone (Mac: first byte 155 ms).
- A5: frame times of the bar while Working with sparks, while listening (mic level at about 10
  updates a second), during point-at (outline spring + thread + UI-thread hit test), and during
  the wash and afterglow. Nothing has been measured; INTERACTION 8.1 fallbacks if a state drops
  frames: sparks without glow, thread as a straight line, measure tags on entry only, no
  afterglow boxShadow blur.
- A5: cost of measureTags every 100 ms while pointing in an app with many elements.
- A5: timeline picture size and time per change: the app log has "snap <commit> <bytes> B <ms> ms".
- A5: mic level mapping (floorDb -2, ceilDb 10 are starting values) and speech recognizer start
  latency with EXTRA_PREFER_OFFLINE.
- A5: that Fabric views from mini-apps give measureInWindow coordinates matching Gesture Handler's
  absoluteX/Y (edge-to-edge window), so the crosshair lands on what is under it.
- Then 1 (needs device test): udp-ping between two phones on one Wi-Fi (multicast through the
  MulticastLock, broadcast fallback, round trip in ms), and ble-scanner (scan, connect, read,
  Live notify, and "Be a test device": advertise + GATT server). None of it has run on a phone.
- Then 1: whether scanning returns results without location services on (BLUETOOTH_SCAN has no
  neverForLocation, so Android may filter results).
- A4: home shown within 400 ms of pressing Home (SPEC target). Not measured anywhere yet.
- A4: memory of the second (home) React instance.
- A4: widget configure flow on Android 14+ (Lawnchair had a regression there), and that widgets
  come back after a JS reload of home.
- A3: frame rate and battery of the resting line (DESIGN 5.2a says drop the blur first if it costs).
- A3: theme request time through claude (44 s on the Mac, n=1) and FileObserver delay to restyle.
- A3: cost of the per-app jsx prop wrapping on a long list.
- A2: setup.sh total time on Wi-Fi (target under 3 min, SPEC §5). The download is about
  575 MiB (see above).
- A2: first-turn latency through proot (cold) vs a warm turn, and hatchd start time in Termux.
- A2: the claude login callback on 127.0.0.1 reached from Chrome while claude runs inside proot.
- A2: does One UI Recents show the TaskDescription bitmap icon? Answered 2026-12-06: no (One UI Home never reads it).
- Open time per app (emulator read+eval was 56 to 2048 ms under heavy host load; not meaningful).
- Memory per MiniAppActivity instance (SPEC §6).
- The S23 was not connected to adb during A1.
- Then 2: memory of a received app's own React instance and of the warm spare; open time of a
  received app with and without the spare; Send to nearby phone time for a typical app; whether
  nearby-chat keeps receiving for 10 minutes with the screen off (SPEC 12 item 15).

## Next

- Finish A1: get the staged fixes committed and pushed (blocked on GPG/SSH agent), then green CI and
  hatch.apk on the `latest` release.
- A2 (hatchd) reuses hatchd/bundler/bundle.mjs and externals.json.

## Known issues
- Clipboard grant is a JS-level gate like GATED_MODULES: an app that reaches `globalThis.expo.modules.ExpoClipboard` directly skips it. A native check needs a patch to expo-clipboard.
- A4, transitions: a third-party launcher cannot use Quickstep's window morph (icon to app and back,
  swipe-up-to-home animation into the icon). Opening uses ActivityOptions.makeScaleUpAnimation from
  the icon rect; going home uses the system's default animation. Recents stays the system's.
- A4, notification dots need notification access. On Android 13+ a sideloaded app's request is
  blocked as a "restricted setting" until the owner opens Hatch's App info, taps the three dots at
  the top, and taps "Allow restricted settings". The same applies to the accessibility service
  (double tap to lock, shade fallback). Onboarding must walk through this step before the switch.
- A4: Home settings and menu strings marked PLACEHOLDER have no COPY.md key yet (remove, add to
  home screen, move to home screen, resize, widget settings, settings rows, shape names). res/values/strings.xml hatch_accessibility_description is placeholder copy.
- A4: dragging an icon out of an open folder is not supported; the menu has "Move to home screen".
- A4: live wallpaper colours reach home only. Other open mini-apps re-read the palette on the next
  light/dark change (kit ThemeProvider, A3's area).
- Sandbox gaps (received apps), found while building the grants:
  - **Expo libraries are gated in JS, not natively.** For received apps, expo-location, -camera,
    -audio, -contacts, -calendar, -file-system, -media-library and -intent-launcher are asked for before the bundle runs, and a "No" swaps in a stub. A
    bundle that reaches `globalThis.expo.modules` or React Native's NativeModules directly gets
    past that (react-native-ble-plx is always stubbed for received apps; they use hatch.ble). Closing it needs a per-instance native filter (for example a filtered Expo module
    registry in Instances.create).
  - 2026-12-06: the new personal-data APIs (modules/hatch-personal) do not have this gap: the check is
    inside Hatch's own Kotlin. The old Expo libraries cannot be closed the same way (their native
    code never calls Grants). They can be closed differently: build each received instance with
    its own ExpoModulesPackage whose ModuleRegistryAdapter gets a ModulesProvider without the
    gated modules (LocationModule, CameraViewModule, ContactsModule, CalendarModule, ...), so the
    modules do not exist in that instance at all; an "Allow" then needs that instance restarted.
    Not built yet. Simpler for contacts and calendar: drop expo-contacts / expo-calendar for
    received apps (always stub) now that hatch.contacts / hatch.calendar exist.
- Phone data (2026-12-06):
  - Local apps share one React instance, so for them the app id in a grant comes from the app's
    own facade: a local app could claim another local app's grants. Received apps cannot (their
    id comes from their instance). The owner's own apps are trusted (SPEC 1).
  - Health Connect: reads work only while Hatch is in front (no READ_HEALTH_DATA_IN_BACKGROUND)
    and reach back 30 days before Hatch was first allowed (no READ_HEALTH_DATA_HISTORY).
  - Home menu changes reached an existing install only after "Reset home" (fixed 2026-12-06:
    built-in apps follow the APK unless the owner changed them).
  - Revocation takes back Hatch's grant only; Hatch keeps its Android permissions (contacts,
    calendar, Health Connect) for other apps.
- Background mode is the minimum for nearby-chat. Still to do from SPEC 8: keep the service up
  while an app holds an open BLE, Nearby or socket handle (not only `background: true`); the
  headless `backgroundTask` per app; Stop for more than three apps; a monochrome Hatch glyph for
  the notification (it uses a system sync icon); JS timers pause while the app is not on screen
  (React Native's timer manager follows the host's pause), so background apps must be event driven.
- Updating a received app (same app sent again) installs a second copy (`-2`), it does not replace.
- The share receiver does not listen while an app on that phone advertises with hatch.nearby.
- Sending needs Hatch open on the receiving phone (a Hatch screen in front).
- Release APK is about 115 MB: R8 is off (it removed WorkManager's WorkDatabase_Impl constructor and
  the app crashed at start). A keep-rules pass can bring R8 back later.
- The GitHub runner for private repos has about 7.7 GB RAM; the Gradle build was OOM-killed (exit 143).
  The workflow adds 12 GB swap and a 3 GB heap. Not yet proven in CI.
- Local emulator runs were unstable when the host was short of memory (FUSE "Transport endpoint is
  not connected", ANR dialogs while system load was 40 to 70). These came from the host, not Hatch, but this
  needs a check on the S23.
- Local Gradle builds need JAVA_HOME set to Android Studio's JBR; the zerobrew JDK lacks harfbuzz and
  lintVitalAnalyzeRelease crashes.
- hatch.app.ask, wifiDirect, fs and shell throw "not available yet".
- A2: the app.json `icon` uses Material Symbols names, drawn with the Material Icons font (classic
  names). Symbols added after Material Icons froze fall back to the letter.
- A2: Claude sometimes writes files through Bash heredocs instead of Write/Edit. hatchd parses the
  command to show "Changing the main screen…" and re-bundles after Bash steps too.
- A3: errors in gesture-handler callbacks and Reanimated worklets are not wrapped per app; they fall
  back to the sourceURL marker, then to the only open app. Whether Hermes keeps the sourceURL name
  for `new Function` code is not verified.
- A3: theme.json changes made by Claude inside an app session (not through the theme turn) have no
  Undo entry.
- A3: no "Synced" indicator in the sheet yet (sync is later, SPEC 6.6).

## Decisions not in the spec
- The tour (2026-12-07): it lives in MainActivity (Grid), not in home's instance, so a broken
  home cannot stop it and it needs no native change; "Show the tour again" opens MainActivity
  with a flag (used up when the tour shows). The Google backup screen became an optional button
  in the "Yours" scene instead of its own step. The finale's third idea is "A packing list for my
  next trip" (everyday, silly, list; the phone-to-phone chips stay hidden). Words said to the
  practice card that match no demo change still change something (the next untried one), with a
  line that Hatch itself does what you ask, so talking always gets a visible answer. The
  practice bar is 56 dp tall (the expanded height) at the real bar's position, so the finale's
  wave lands exactly where home's bar will be.
- Working away (2026-12-06): no ongoing notification of its own while Claude works; the engine's
  required foreground notification already exists and now carries the working line, so one
  silent notification, not two. Ready and needs-you notifications are low importance (no sound,
  no pop-up) and only when no Hatch screen is in front. A question that changed nothing leaves no
  ready mark. Home, theme and automation turns get no entry (no icon to mark). Ready for a change
  to an existing app says "{name}: done" (COPY notify.changed.title).
- Data and actions (2026-12-06): collection names are 2 to 4 lowercase dot-joined words. The
  catalog sent to Claude has names, owners and field types only (no values, no counts). One
  grant covers reading and writing another app's collection. "Allow once" lasts until Hatch
  restarts. Received apps' actions are never offered or run. Actions inside an app use the
  phrase rules only (no Haiku call per change). Action runs are not committed or added to the
  chat. Undo of an action is the action's own closure, kept in memory for the bar's 10 s.
- Then 1: hatch.ble.advertise takes `includeName` (the phone's own Bluetooth name) instead of
  `name`. Android has no API for a custom advertised name without renaming the phone.
- Then 1: handles are numbers for net and the device id for ble. tcpListen and udpBind resolve
  to {handle, port} so port 0 works. hatch.net.text/bytes are UTF-8 helpers (Hermes may lack
  TextDecoder). send also takes a string (sent as UTF-8).
- Then 1: GATT server reads are answered natively from the stored value; ble:serverRead is a
  notice, not a request to answer.
- Then 1: examples/ ship as default apps (installed when missing) so the owner can test them.
- Then 1: a received app could import react-native-ble-plx directly and skip the grants hook.
  The received-app sandbox must leave it out of that instance's require map.
- A4: HomeActivity is separate from MainActivity. MainActivity keeps the LAUNCHER entry (app list,
  onboarding, engine setup); `home` is hidden from that list.
- A4: the home host does not put `home` in hatchd watch mode, so drags (layout.json writes) do not
  rebuild it. When a rebuild's code is unchanged apart from the build banner, home is not reloaded,
  only told to re-read layout.json.
- A4: layout.json is read and written through readHomeFile / writeHomeFile (apps/home only,
  plain file names, tmp + rename).
- A4: new installs and new mini-apps get a home screen icon (Pixel default); mini-apps always,
  Android apps when "Add new apps" is on.
- A3: theme requests are routed before the home/new classification, from home and from inside apps.
  Rules first, then a tool-less Haiku call; not a full claude session (no files to edit but one).
- A3: theme.json history lives in /sdcard/Hatch/.theme-history.json (last 200), ids are short hex so
  the existing restore message works with appId "theme". "theme" is a reserved app id like "home".
- A3: the crash screen keeps "Try again" and "Close" next to Undo and Fix it.
- A3: "Go back to here" restores the commit made by that turn (the app as it was right after it).
- A3: a build is "good" after 1 s with no error; errors in that window count as a failed render.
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

## Smoothness on build 240, S23 Ultra at 120 Hz (2026-12-09, adb gfxinfo, 3 rounds each)
- Cold first round after install (drawer + sheet together): 1736 frames, 4.8% missed the deadline, p50 12 ms, p95 22 ms, p99 34 ms, 73 slow bitmap uploads (icons uploading the first time).
- Warm drawer (open, scroll down and up, close): 965 frames, 2.1% janky, p50 11 ms, p95 13 ms, p99 16 ms, GPU p99 5 ms.
- Warm conversation sheet (open, scroll, close): 1402 frames, 1.1% janky, p50 12 ms, p95 15 ms, p99 19 ms, GPU p99 8 ms.
- Next: the cold first open (icon bitmaps) is where jank is; prewarm the drawer icons after start.

## Build 240 import on the phone (2026-12-09)
- `HatchImport`: home/vaping.puffs 25 and home/vaping.cravings 1 came over; the top-up added 0 because every old line was written by home (the home buttons). So the re-homing rule cannot tell a home button's records from home's own.
- Wean Off was changed by Hatch (e42d50a) to copy them from home's records once; that needs the owner's data answer (asked).
- Last night's after-update reply claimed "it keeps your logged puffs" without having seen them: fix replies must not promise data they did not check.

## Open regression after build 241 (2026-12-10, branch perf/open-regression, not measured on the phone yet)
- Build 249 opened apps with 7-27 % janky frames and p99 up to 129 ms (build 241: 8.6-8.8 %, p99 32-38 ms on Automations). Read of the open path since 84fe7d5; suspects, most likely first:
  1. The drawer's search field (142cc80) is focused with the keyboard up whenever the drawer is open, so every open "from the drawer" now also hides the keyboard. The Hatch bars in the one React instance get keyboard events, and home's bar re-renders during the hold. This changes the measurement itself: compare opens from the home grid and from the drawer (TESTING.md "Open regression").
  2. Kit components that animated on mount, during the clip reveal (cff4e4b): Ring filled from 0 with animated Svg props (on Android each Svg frame is a software redraw on the main thread plus a texture upload); SegmentedButtons slid its thumb in from the left after its first layout. Now Ring opens at its value and springs only on later changes; SegmentedButtons places the thumb at once and springs only on a new choice.
  3. Hero's glow became a react-native-svg gradient: react-native-svg draws each Svg into a software bitmap the size of the view on the main thread, in the first frame. Now an expo-linear-gradient (a native shader).
  4. Recents icon recipe 2 (blurred shadow) was rendered again on every open on the background describer thread. Off the main thread, so a small effect at most; now cached per app in memory.
  5. App code: the new miniapp-CLAUDE.md "Design" asks for Svg signatures and springs. Apps rebuilt since then may animate on mount themselves. The doc now says: open at rest, spring on changes, move Svgs with an Animated.View transform.

## Open jank (2026-12-09, branch perf/open-jank, not measured on the phone yet)
- Opening Budget had 5-9 janky frames (perfetto: empty first frame 54.9 ms, ~6 premount frames of 10-12 ms, one 39.6 ms mount+draw frame, all while the system clip reveal ran). MiniAppActivity now holds its first draw (OnPreDrawListener, like androidx SplashScreen) until MiniAppHost calls `HatchRuntime.contentReady` after its first screen commits, capped at 1 s, and logs `HatchOpen <id> held <ms> ms (content|cap)`. The Recents task description (app.json, glyph, icon bitmap) is built on a background thread instead of in onCreate and every onResume. Device numbers: TESTING.md "Opening an app without jank".

## Home and drawer responsiveness (2026-12-09)

- Home runs in its own long-lived React instance. The host reads and evaluates the editable Home bundle, which draws the wallpaper layout, bar and drawer. Local mini-apps use a separate, shared React instance. Android and mini-app icons are generated natively as cached PNGs.
- Pixel 7, build 241, personalized Home with search focused during the swipe. An 18 s Perfetto capture of two warm drawer openings, one four-character search and two closes showed 7 app-deadline misses in 98 Home frames. The worst frame took 71.5 ms against a 16.6 ms scheduled duration. Its UI thread spent 58.2 ms mounting Fabric views, including 28.9 ms processing 454 layout updates.
- Home now draws before filling the drawer. The shell and search field stay mounted. The list keeps one viewport of rows on each side of the visible one. Search reuses the alphabetical sort and ranks each match once. Icon cells skip repeated renders and no-op springs during keyboard resize. In a Mac Node benchmark with 255 synthetic entries, median section-building time per query went from 0.460 ms to 0.046 ms, with matching result order across 42 cases.
- Icon lookups share in-flight requests and notify the affected cells. Mini-app icon generation runs on a bounded native worker. Engine file installation runs on the IO dispatcher so Home can read its bundle while the files are copied.
- The changes to the two editable Home files merge cleanly against the Pixel's shipped base and customized sources. The repeat device comparison is recorded below.

## Phone-wide performance (2026-12-09)

- Pixel 7 build 241, 30 s Perfetto trace while an unrelated test app stayed in front. The complete process tree used 705.02 ms of CPU: Bun 465.86 ms, esbuild 142.94 ms, Bare 71.20 ms, the app 21.34 ms and the Android engine service 3.68 ms. Android recorded child process names as full executable paths. Matching only bare names originally missed 680 ms of CPU.
- Android reported 570 MiB proportional memory for Hatch's main process in a nearby snapshot, including 115 MiB attributed to graphics, and 12 MiB for the engine process. The phone had about 790 MiB available RAM and 8 MiB free swap at the time. Concurrent tests contribute to system-wide pressure. These are baseline observations.
- React registers the screens and the automation task without evaluating their modules in every instance. The first use of each screen loads its module and error handler. The Hatch bar suspends its wave and usage-limit timer on the activity's own visibility signal. The isolated received-app spare warms after foreground activity and is trimmed on Android's UI-hidden memory callback. Home, local app state and running automations keep their existing lifecycle.
- TESTING.md covers launch latency, interactions, pressure while switching apps, received-app isolation, sustained battery and automation.

## Runtime and compiler follow-up (2026-12-10)

- Fabric performed 454 layout updates on the 71.5 ms drawer frame. The editable Home stays in React Native. Its drawer uses a smaller native view window, and the app's compiled host still separates the launcher from mini-apps for crash recovery. A shared runtime amortizes loading for local apps. Received apps keep independent runtimes for grants, with the unused spare eligible for trimming.
- The background trace attributes 331 ms of Bun CPU to `mi-scavenger`. That allocator thread reclaims memory. Disabling it would require a controlled RAM and battery comparison. The Android service remains available for rules and active changes. Native notifications and media use callbacks, usage-access rules poll only when needed, and scheduled sync and update work use WorkManager.
- A second background capture on build 241 gave 995 ms of CPU over 45 s across the process tree, including 481 ms from Bun and 152 ms from esbuild. Hatch presented no activity frames. The battery was charging, so neither capture measures power drain.
- esbuild now exits 30 s after the final build. The next edit can restart it, including after failed or concurrent builds. On the Mac, median minimal esbuild requests took 0.36 ms with the service warm and 5.09 ms after restarting it in 31 paired samples. The handset restart cost needs measuring.
- Android icon generation uses its own queue, the recent-app sheet requests icons asynchronously, and icon sizes no longer evict each other. The app inventory reuses the manifest already read for each app when building its icon stamp. Home saves inventories only when the result changes.
- `scripts/perf/android.py` records a handset trace and reports the full process tree, frame deadlines, memory, scoped native spans and trace data loss.
- The first native candidate build caught ambiguous zero-argument Expo coroutine registrations and two receive paths still using the old spare function. The registrations now declare zero arguments explicitly. Both receive paths use the foreground-aware warm-up.

- Virtual-display traces showed Home continuing to draw after the last swipe with a static sign-in prompt. The bar now runs its frame loop only for the wave, the completion sweep and usage-limit dots. Static prompts, errors and the typing field keep their existing presentation.
- The Pixel's post-update check rejected Home on upstream and on the candidate. The on-device bundle worked. esbuild reads the default export from the module's own properties and the smoke mock only supplied it through the proxy. The mock now exposes an enumerable default export. The defaults tests bundle the real Home and verify it through the post-update smoke check.


## Pixel 7 performance comparison (2026-12-10)

The upstream and candidate were release builds installed in separate app sandboxes. They ran on the same virtual display while the phone's other tests continued. App frames are Perfetto FrameTimeline records. The personalized trial used a copy of the Pixel's editable Home and a clean merge for the candidate. Screenshots confirmed that the early keyboard and the same search matches appeared in both editions.

| Scenario | Upstream | Candidate |
| --- | ---: | ---: |
| Personalized drawer and keyboard, median trace p95 | 22.88 ms | 12.39 ms |
| Personalized drawer and keyboard, app-deadline misses | 121 / 1,650 | 32 / 1,741 |
| Personalized drawer and keyboard, median Fabric mount time per trace | 614 ms | 260 ms |
| Default drawer, median trace p95 | 15.08 ms | 12.07 ms |
| Hot return to Home, median Android window time | 139 ms | 68 ms |
| Automations first draw hold with a cold shared runtime | 220 ms | 188 ms |
| Automations first draw hold with a warm shared runtime | 55 ms | 29 ms |

- Each interaction scenario was run three times per build. The default Home's first full frame took 1,194 ms in the median cold baseline and 891 ms in the median cold candidate after priming. The candidate had two process-cold starts and one Android-classified warm start, which was excluded from the cold median.
- The longest personalized frames took 82.39 ms upstream and 79.14 ms on the candidate. The candidate's longest still spent 48.17 ms mounting Fabric views, with one batch applying 92 layout updates. Mounting and layout remained the largest cost in that frame.
- In two 15 s captures per side with a static sign-in prompt, the median full-process-tree CPU time fell from 13.46 s to 3.57 s when the bar frame loop stopped. The median count of Home frames fell from about 1,351 to 238 in the same mode. These captures used the virtual display encoder and a charging phone. A controlled battery and thermal comparison is pending.
- On the candidate, an isolated received app opened and updated its counter. The spare warmed after the foreground delay. A UI-hidden memory trim released the spare and the open app resumed with the counter intact. The first open before the spare warms can require starting a new Hermes instance.
- Process activity varied in background samples. A package mismatch caused one test-only updater download, so that capture was repeated. The repeated captures leave total background CPU improvement unverified.
- The final native release build and full repository checks passed [fork CI](https://github.com/swapnilraj/hatch/actions/runs/48445318256). The compiler and update fixes ship in hatchd 0.8.12 so an older running daemon picks them up.
- A separate native test app scrolled for 10 s in nine balanced trials, three per condition. Its median p95 was 5.12 ms with both benchmark Hatch packages stopped, 5.18 ms with upstream Hatch in the background, and 5.18 ms with the candidate in the background. All three conditions had zero missed deadlines. This isolates a second app's frame timing on the virtual display.
- On the Pixel, test APK 208 upgraded APK 205. All six shipped apps passed the after-update check, including Home. The process tree showed esbuild start during the checks and stop after the idle period while hatchd and Bare stayed up. Automations and the received fixture both subsequently opened to content on the final APK.

## Making Hatch light: the plan and the measuring (2026-12-18, branch perf/lean)

- `perf/PLAN.md`: where memory, time and size go, budgets, a ranked list with how sure each gain is, and what the owner decides. From reading the code and the APK of build 399; nothing new was measured on a phone.
- `scripts/perf/table.mjs`: the whole table from a phone with one command. It only reads unless given `--drive` or `--cold`, and prints no app names. Tested against a pretend phone only.
- `scripts/perf/apk-size.mjs`: a ceiling for each part of the APK, checked in CI on every release build. Build 399 is 187.1 MB and passes; 7.5 MB of growth since 273 is the app copier.

## One sheet on home (2026-12-30, branch glass/next)

- The bar and the list of apps are one sheet of frosted glass at three heights (SPEC 3.5: who owns what, where each state went). `app/src/sheet` (movement, search, contents), `app/src/glass` (Frost only; the other two materials are gone), kit `AppSheet`, home's `appList.tsx`. Home's own drawer and its search field are gone.
- Finding and opening works signed out and offline; "Sign in" is on the button for a wish, which goes by itself afterwards.
- Apps you made are lenses of their colour (`icons.style` `lens`, LensIcon.kt and glyph.mjs). Glass and lenses are the defaults (ui.json, hatchUi.ts and its test).
- A changed file that an update drops (a home whose old drawer.tsx was changed) goes to the merge turn (`gone` in defaults.mjs), and home stays as it was when that fails.
- Checked: stage pictures beside the prototype (`research/premium/render/stage/glass.mjs`), dark, light, solid and 200 % text. That says nothing about speed.
- Trying states without an account on a branch build: `adb shell setprop debug.hatch.state working` (names in `app/src/engine/testState.ts`).
- To be measured on a phone: frames while the sheet rises, scrolls and closes, against the old drawer's 11 ms p50 warm; the picture of home taken at touch-down; memory; everything `scripts/perf/glass.mjs` prints.
- People and things inside apps come from apps' own shortcuts (`sheet/inside.ts`, `findShortcuts`); which apps offer what is to be seen on a phone. Old icons with colours of their own are shown as lenses on this phone only, unless the person had a say in them; `iconLook` brings the drawing back. A light follows the caret, a 3 dp bar shows where the list is, lists fade under the handle.
- Pages stand on the sheet (`sheet/page.ts`, example in `sheet/pages`). The bar is split by state (`bar/rows`, `bar/use*.ts`), its conversation sheet by content (`bar/conversation`).
- Next: the four parts in design/next/BUILD.md.

### Home, menus, folders and settings (part B)

- `sheet/over`: the held icon, menus, folders, names measured on the wallpaper (`ink.ts`, tested). `sheet/settings`: Hatch's settings and every page under them; home's old settings.tsx is gone. Kit: `homeOver`, `HomeMenu`, `HomeFolder`, `HoldDrag`, `HomeLook`.
- A home from before (stock d4664b0) works under the sheet: Hatch's own list, no second drawer, 12 dp between its dock and the field.
- Different from the prototype: the wallpaper there is and Android's picker instead of six pictures; no "Sign out" of Claude (Hatch has none); "More" in menus; pages "Home screen" and "Your Android apps"; behind a deeper page the wallpaper alone; text at Android's full 200 %.
- To be measured or tried on a phone: everything under the finger (lift, drag, dropping into a folder, turning pages), what copying home costs at a hold, frames while settings move home, TalkBack through menu and folder, the wallpaper picker, and that touches pass where nothing is drawn.
- Nothing of home passes the clock while settings are open: home ends under it (SheetArea.tsx `clockEdge`, a straight edge, no fade). The field never cuts its words: they grow to 1.27, get shorter or smaller, or take two lines inside the field as it is, so it never reaches the dock (sheet/fit.ts).
- A press that became a drag keeps its view until it ends (moves.ts `withLifted`), and a menu or folder on its way out takes no touches: otherwise the next tap on home is lost. Letting go does what was shown last (moves.ts `makeDrag`). A home update that needs Claude waits, unmarked, until somebody signs in (hatchd index.mjs `updateAfterLogin`).
- Known: A flying icon can only be caught where it lands. Dragging out of the list runs through JS.

### A home changed in many places gets the update (part B)

- Where at least 3 of the person's changed places in a code file touch something the update changed, and those are more than half of them, the update's file is taken whole and the one Claude request has their own diff (from the version they started from) to do again in it, with "Where things went" of the new NOTES.md. Other files keep the marked places. `redo` in defaults.mjs planMerge, `resolveUpdate` in engine.mjs.
- Measured with git, one invented line at every tenth line of stock d4664b0, one at a time: index.tsx conflicted at 66 of 106 places, menus.tsx 25 of 29, glance.tsx 11 of 13, appCopy.tsx 5 of 19, the other four files none.
- Claude must end with a list of every wish that came along and every one that could not; the chat of home shows it. No list after asking once more, or checks that fail after one fix: their version is back as it was. Their own files that nothing uses are put back if the turn touched them.
- Time limit of that turn: 180 s plus 2.5 s for each line they changed, never over 10 minutes (170 lines: 10 minutes). Chosen, not measured: to be measured with a real model on a large home.
- Tested with the fake claude only (harness 24b, 170 changed lines). Whether a real model carries the wishes over well, and lists them truthfully, is not known.

### A thing's place (part A)

- `sheet/place`: the page (Place), its past as pictures (Strip), what was said (Said), people, what it can use with what Hatch learns, automations, sending. Two pure files with tests: `life.ts` (history to versions and words, also through undo and going back) and `doing.ts` (what is going on and the one button).
- New in Kotlin: `HatchGrants.uses` and `askAgain`. Not compiled here.
- To be measured or tried on a phone: the strip's swipe inside the sheet, its fading edges, pictures' load while the sheet rises, TalkBack through the page.

## Hatch inside apps, talks and the states of the field (2026-12-30, branch glass/d)

- One field for everything Hatch says (SPEC 4.0). `app/src/bar`: `say.ts` (the sentence and its button), `restsAfter.ts` and `usePresence.ts` (the small mark), `rows/{field,said}.tsx`. `app/src/sheet/talk`: talks, What you asked, a question, the limit, your own words, and the solid panel they stand on in an app.
- What moved: conversation sheet -> a talk on the sheet; Recent -> What you asked; the limit dialog -> the limit's page; choices in the bar -> the question's page; the resting line and its backdrop -> the small mark; the amber and red pills -> the same field with one button; the live words in the pill -> large over the field. History stays in `bar/Sheet.tsx` until part A takes it.
- Pictures go with a request: `turn.picture`, `apps.hasPicture`, `.hatch/pictures`. An app or a knob is never run by its words when a picture came with them.
- Permission questions (`AskView.kt`, for `Grants.kt` and `HatchDataModule.kt`) and the bubble's cards have the solid look. Who asks and what an answer means did not change.
- Not built, proposed in `design/next/ASKS-D.md`: what Hatch understood, going on after the limit, a picture inside an app.
- Checked: stage pictures beside the prototype, dark and light, 100 and 200 % text (`stage/glass.mjs`, states `app*`, `talk*`, `hear`, `picture`), tests for the sentences and the mark.
- To be seen on a phone: every movement, the hold while the mark opens, the picture picker and its memory with a large photograph, the permission question, the talk above a keyboard, TalkBack.
