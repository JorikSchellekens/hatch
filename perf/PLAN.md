# Making Hatch light

2026-12-18, branch `perf/lean`, read from `test/next` 9dc8ded and the APK of build 399.

Every number says where it comes from:
**M** measured (with the place), **C** calculated from measured sizes or from code, **G** a guess.
"Needs the phone" means nobody knows yet. Nothing in this file was measured on a phone by this
study; phone numbers are from build 273 on a Galaxy S22 Ultra, read once in the middle of a test.

## 1. Where it goes today

| What | Number | Source |
|---|---|---|
| Main process, PSS | 1,066 MB, of it 260 in swap | M, 273 |
| of that: graphics / "system" / native heap / private other / code / Java | 397 / 281 / 214 / 127 / 27 / 18 MB | M, 273 |
| Other processes, RSS: Claude / `:engine` / bun / Bare | 122 / 71 / 70 / 50 MB | M, 273 |
| App open, median; drawer open frames p50, janky | 258 ms; 11 ms, 14.4% | M, 273 |
| hatchd start until it listens, after an update; the check of 19 apps | about 10 s; about 73 s | M, 273 |
| APK / native libraries in it / classes | 187.1 / 97.6 / 65.5 MB | M, 399 |
| On the phone once installed: APK + unpacked libraries | 431 MB, before compiled code and data | C |

Two of these need care:

- **"System" is mostly Hatch's own memory.** Android computes it as the total minus private
  pages, and the total includes swapped pages. 260 of the 281 MB fit that (C). So the phone has
  already pushed about a quarter of Hatch out to swap: that is what "slows my phone down" looks like.
- **Graphics (397 MB) is not explained by the bitmaps** (194, 20 MB). A screen buffer is 10 MB at
  1080 x 2316 and 18 MB at 1440 x 3088 (C); windows, Skia canvases and the GPU caches hold the
  rest in unknown shares. The table below splits it. Do not guess a fix before that.

## 2. How it is measured

One command, the same each time:

```
bun scripts/perf/table.mjs --serial DEVICE --json before.json                         # only reads
bun scripts/perf/table.mjs --serial DEVICE --drive --apps swapshop,pomodoro,plants --json before.json
bun scripts/perf/table.mjs --compare before.json after.json
```

- It prints median, worst and the number of reads, with battery temperature and thermal status at
  both ends, what was in front, free memory and the screen size. App names never leave the phone.
- `--compare` says so when two tables are from different states or different heat.
- **Same state:** release build, same phone, same apps open, Hatch open 2 minutes, thermal status
  the same on both sides. Three reads of 20 s still; five opens per app.
- **Four states**, because Hatch costs different things in each: home, a mini-app left alone,
  another app in front for 5 minutes, screen off for 10 minutes.
- A pass counts when its own row gets better by more than the spread between two tables of the
  same build, and no other row gets worse by more than that. So the first phone job is two
  tables of the same build.
- `scripts/perf/android.py` (traces) explains a number; `scripts/perf/instances.mjs` measures one
  instance per app. `scripts/perf/apk-size.mjs` needs no phone.

The script was tested against a pretend phone. Its first real run may show a line Android prints
differently; such a row says "-", not 0.

## 3. Budgets

Chosen targets, not predictions. Each is confirmed or changed after the first two tables.

| Item | Today | Budget | Why this number |
|---|---|---|---|
| Frames drawn when nothing moves | needs the phone; the code says every screen refresh (item 1) | 0, or the rate the owner picks for the line | A still screen should cost nothing |
| Frames drawn by an app that is not on screen | same | 0 | Nobody sees them |
| CPU with Hatch hidden, all processes | needs the phone | under 600 ms a minute (1% of one core) | Below what a person can notice in battery use (G) |
| Main process PSS on home | needs the phone (calm) | half of the calm baseline | Chosen. The phone had already swapped a quarter of it out |
| All of Hatch after 5 minutes hidden | needs the phone | no Claude, no spare instance, no image cache | All three come back by themselves |
| A frame | p50 11 ms (drawer open) | p50 under 8.3 ms, p90 under 16.6 ms | One and two refreshes at 120 Hz |
| Janky frames, drawer open | 14.4% | under 5% | Chosen |
| App opened again | 258 ms median | under 200 ms, never worse than today | Chosen; needs a trace to say if it is possible |
| Home, cold | 891 ms median on a Pixel 7 (M, PROGRESS) | not worse; target after the first table | No S22 number yet |
| hatchd start, no update | needs the phone | under 2 s | A bar that answers "starting" longer feels broken (G) |
| After-update check | 73 s for 19 apps | under 20 s, no app slower than today | 3.8 s each today is mostly starting the checker again (C) |
| First read of personal data after a start | 815 to 880 ms on a hot phone (M, bench) | under 400 ms | The empty process alone takes 329 ms (M) |
| APK | 187.1 MB | 130 MB, then lower | 49 (Bun) + 8.6 (app copier) out is 129.5 (C) |

## 4. The list, by what a person feels

Gain, risk and the guard that keeps it from coming back.

### A. The phone gets slow and warm

**1. The resting line draws on every screen refresh.** `app/src/bar/RestingLine.tsx` runs Skia's
`useClock` and redraws two strokes, one blurred, in its own texture. It shows in every mini-app
3 s after the bar was last touched, and does not stop when that app is hidden: local apps share one React
host, so Reanimated pauses only when all of it does. Read in the code, not yet seen on a phone.
- *Gain:* up to 120 frames a second to 0 for hidden apps (C). CPU and battery need the phone. The
  same kind of fix on home took CPU from 13.46 s to 3.57 s in 15 s (M, Pixel 7, PROGRESS).
- *Do now:* stop it when its app is not in front. That changes nothing anyone sees. Two more steps
  change the look and are the owner's: breathe at 30 a second, or rest still after some seconds.
- *Risk:* low. *Guard:* the table's "frames drawn" row; a test that a hidden bar has no clock; a
  lint that `useClock` takes a stop condition.

**2. Nothing is given back when you leave Hatch.** The only handler is for the spare instance. React
Native does nothing for "UI hidden" (`ReactInstance.cpp` 712 to 717) and collects garbage only at the
severe levels. The image cache is cleared only when a host is destroyed.
- *Gain:* needs the phone. One Hermes collection per instance, the image caches not on screen, the
  GPU caches.
- *Do:* some seconds after Hatch is hidden: release the spare, clear the image memory cache, trim the
  GPU caches, ask each runtime to collect. Never drop an app's screen or state.
- *Risk:* medium: returning must not be slower or show empty icons. *Guard:* open time again after
  5 minutes away, in the table.

**3. Claude stays for 10 minutes, up to three times over.** `maxWarm: 3`, `idleCloseMs` 10 min. Each
is 122 MB (M, RSS) and has a second bun with all of `hatchd.js` as its tool server.
- *Gain:* 122 MB for each one closed (M), plus its bun (needs the phone).
- *Do:* keep one warm; close idle ones soon after Hatch is hidden or memory is short. The
  conversation continues with `--resume`. Give the tool server its own small file.
- *Risk:* the next change starts slower (Mac: 1,934 ms against 1,320 warm, M). Never close one with
  a turn or a question open. *Guard:* a hatchd test for the closing rule, a size ceiling on the file.

**4. The friends' network can stay on in the background.** `GroupsEngine.kt` 121: any call wakes it,
and only leaving Hatch starts the timer that suspends it. A rule or the data report that runs while
Hatch is hidden leaves it on, with 5 s ticks. A forgotten invite polls about every 15 s for 7 days.
- *Gain:* needs the phone (CPU hidden, radio). *Do:* local reads and writes do not wake the network;
  a write others wait for wakes it for a short, fixed time.
- *Risk:* medium: a write made in the background must still reach friends. *Guard:* a test that every
  background call ends suspended.

**5. Every app ever opened stays alive.** Each has its own window, view tree and icons until the
system ends it; a received app also has its own runtime. This is also what keeps the place, so
only what comes back unseen may go.
- *Gain:* needs `instances.mjs`. It decides whether one instance per app, which the architecture plan
  wants, is affordable at all. *Do:* measure first. If needed: a limit on hidden instances, oldest
  first, only for apps that can be restored to the same place.
- *Risk:* high for keep-the-place. An owner decision, not a quiet change.

**6. Small wakes.** Bubble reads usage every 1 s and rules every 2 s, both with the screen on; 10 s ping
per instance; `BackgroundService` takes a wake lock with no time limit. One shared reader, ping only
during a change, renew the lock. *Gain:* Bubble already logs its cost per read: read it first.
*Guard:* `queryEvents` in one file only; no `acquire()` without a time.

### B. It takes long to be ready

**7. The after-update check starts everything again for each app** (`afterUpdate.mjs` 207): a new bun,
TypeScript and 9.4 MB of types, one app at a time.
- *Gain:* 73 s to under 20 s (G). *Do:* one checker process for all apps; skip the type and bundle
  steps when source, types and checker are the same as at the last pass. The drawing test always runs.
- *Risk:* a wrongly skipped check. Only passes are kept, only hatchd's own. *Guard:* tests that N apps
  start one checker and that each part of the key forces a new check.

**8. hatchd does old work before it answers.** `index.mjs` 788 searches the whole history for removed
apps on every start, then throws it away when `own-apps.json` exists. 26 or more git runs in a row (C).
`copyHatchd` and `Engine.installFiles` read all their files twice on every start to see if they changed
(about 43 MB for two of them, C).
- *Gain:* the split of the 10 s is unknown: log each step first. *Do:* ask only when the record is
  missing; one git pass; a stamp per build written last.
- *Risk:* low. *Guard:* a ceiling on git runs before "ready" in `hatchd/test/start-time.mjs`.

**9. The data engine opens everything before it answers anything.** 329 ms is an empty process, 663 ms
loading the bundle, about 300 ms opening (M, bench; hot phone). *Do:* personal data first, groups and
shares after; load the network code only when it is used. Then let it stop after some idle minutes:
50 to 57 MB (M).
- *Risk:* medium: a removed device must still be refused before any write. *Guard:* a size ceiling on
  the bundle, a Mac benchmark with 0, 10 and 50 groups.

**10. No start-up profile for Hatch's own code.** The APK has 12.9 KB of profile, all from libraries.
- *Gain:* needs the phone: home cold with and without. *Risk:* low. *Guard:* the profile is checked
  for `dev.hatch` classes in CI.

Opening one app also lists all apps, and fingerprints every icon (`MiniAppHost.tsx` 263). Read one
manifest instead. Compiling mini-apps to bytecode is **not** planned: they are 15 to 35 KB (Home 180),
and the log already has the time they take ("eval N ms"); do it only if that time is worth it.

### C. The stores

**11. Large messages to and from the data engine.** Files and long lists go through one pipe as text.
- *Do:* files by path, long messages in parts, lists cut by size, clear errors. *Risk:* low to medium, the
  same access checks apply. *Guard:* a 3 MB file and a 2 MB list through the real pipe.

**12. Swapshop.** All rows drawn at once, icons as text inside every record, the whole folder read
every 4 s for up to 3 minutes after Get. *Do:* a real list, icons beside the record, the change event
that already exists, last time's list first. *Gain:* needs the phone. *Guard:* a drawing test with 200
apps; no polling in shipped apps.

**13. One saved record updates the screen three times** (`records.ts` 305, 413, 421) and reloads up to
500 records. *Do:* send the changed record, keep the unchanged ones. *Guard:* a kit test: one save, at
most two updates, no full reload.

**14. What only grows:** about 1.67 KB for each 100-byte save (M, bench), opened files kept unlocked
for good, `chat.jsonl`, the git history (its size needs the phone). Cap the opened files. The rest is
people's data: nothing is deleted without the owner.

### D. Size

| Cut | APK MB | Sure? | Risk |
|---|---|---|---|
| 15. Bare instead of Bun for hatchd (PLAN step 13) | 49 (M) | size yes, speed needs the phone | the Claude CLI's pipes; two failed starts in the spike |
| 16. App copier as a download or a second APK | about 8.6: 6.2 classes (C), 2.4 frameworks (M) | yes | where it runs is a security wall |
| 17. Shrinking classes (R8) | needs a build; names alone are 19.5 of 65.5 (M) | no | broke WorkManager before; mini-apps reach native code by name |
| 18. Compose, only there for `react-native-pager-view` | about 7 (C) | after a build | Hatch promises pager-view to mini-apps |
| 19. Termux engine | 0.3 (M), and a full file comparison on every start | yes | phones where the built-in engine fails |
| 20. Icon fonts no one uses | up to 2 (C) | after a search of shared apps | a shared app may use one |

Nothing to win: debug symbols (0.07 MB), duplicate classes (0), the React bundle being copied per
instance (it is mapped from the APK; keep it uncompressed). Duplicate files are 0.2 MB in all.
*Guard:* `scripts/perf/apk-size.mjs` in CI, a ceiling per part, lowered after each cut.

### E. Drawing

The drawer fades a full screen at 96%, home fades and scales as one layer, labels have blurred
shadows, each wave has its own texture even when still. All of it is design's ground: section 6. One
trace of the drawer on the new build comes first; on the Pixel mounting views, not drawing, was the
largest part of the longest frame (M, PROGRESS).

## 5. Phase 2, in order

Each pass: table before, change, tests, table after, kept only if its row moved.

1. Two tables of the same build in the four states, `instances.mjs`, one drawer trace.
2. Large messages (11).
3. Resting line when hidden (1), give back on leaving (2), Claude sessions (3), network (4).
4. Engine start (8), after-update check (7), then the data engine (9).
5. Swapshop and saves (12, 13).
6. One native build with the start-up profile (10), one with R8 on (17). One change per build.
7. What the owner decided from section 7.

## 6. Overlap with the design work

`app/src/bar/RestingLine.tsx` and `HatchBar.tsx` (a stop condition), `packages/kit/src/launcher.tsx` and
`apps-default/home/index.tsx` (image cache, drawer layers), `apps-default/swapshop/index.tsx` (the list).
Phase 2 only adds conditions there. Anything visible goes to the design agent as a measured request.

## 7. Decided, and still open

Decided by the owner, 2026-12-18:
1. The resting line lies still, and moves when touched, listening or working. Done.
2. One warm Claude, closed on leaving, started by the first touch on the bar. Done.
3. Hidden apps may give their screen back when memory is short. Done; their code and states stay.
4. The Termux engine goes once nobody needs it. Step one is done: a phone on it tries the built-in engine
   again after each update of Hatch and after a restart of the phone, at most 3 restarts per build
   (`EngineRetry.kt`). Termux serves during the check. The change-over waits until hatchd says nothing is
   running or waiting; no answer counts as busy. Until the built-in engine has been ready once, any
   failure, also a crash, ends on Termux again. Settings > Developer shows the reason and shares it when
   asked; nothing is sent by itself. **Sign-in:** it lives in Termux's private files, which Hatch cannot
   read, so the person signs in once more; until then changes ask for it and overnight runs wait. Apps,
   history, chat and records stay. Claude's memory of earlier conversations does not come along: the
   next change starts a fresh one (before, resuming a missing one was tried). Left: a prompt sent in the
   moment between hatchd's "not busy" and its stop is cut off and shown as such. Removal: a release
   after this one, if nobody reports a phone that still needs it.
5. The app copier stays in the APK.

Open until there are phone numbers: fewer libraries for mini-apps (a search of existing apps comes
first), and Bare instead of Bun.

Done from section 4: 1, 2 (not the GPU caches), 3 (not the smaller tool server), 4, 5, 7 (one
process, no skipping), 8 (the history search), 9 (not the idle stop), 11, 12 (icons still travel in the record).

Unused code found, to remove with a yes: `dropTypeCache` (typecheck.mjs), `recentRuns` (rules.mjs),
`rows` and `shopLine` (Swapshop `logic.ts`). Tests may use some of them. `legacy.js` and the old record
formats stay: phones and groups that have not moved yet need them.

## 8. What the design/polish merge must keep

- **Drawing:** `RestingLine` gets `visible` and `moving` (`lineMoves.ts`); nothing that moves by itself runs
  off screen or at rest (`onScreen.ts`, `OnScreenProvider`). Guard: `clocks.test`.
- **View tree:** `collapsable={false}` on views whose style or handlers depend on state; `withMountOrder` in
  `app.config.js`. Guard: `flattening.test.ts`.
- **Keyboard:** `useKeyboardInset`, with its probe rendered in the same window (inside the Modal). No keyboard
  event listeners. Guard: `keyboardRest.test.ts`.
- **Claude's head start:** `engine.warm(...)` on the first press of the bar and when the sheet's field gets focus.
- **Hosts:** `MiniAppHost`'s away and wake, `keptLibrary` for sound, the put-away list. Guards: `putAway.test.ts`, `keepTest`.
- **Swapshop:** the FlashList and `shopRows`.
- **Settings:** the fallback's reason in Developer.
- In design's own render tool: the `useFrameCallback` stub returns an object with `setActive`.

## 9. Hidden apps, sound, and the order of view changes

- Putting an app away is one commit that deletes its views; opening it again is a later commit with a new
  key. If Android joins the two, the kept order runs them as committed, delete then create. Without it a
  join would be the bug the switch was made for. Read in the source, not run on a phone.
- An app that uses `expo-audio`, `expo-video` or `expo-speech` is never put away, playing or not. Tested.

## 10. Friends' changes while Hatch is not in front

Read in the code (test/next 9dc8ded against this branch); nothing timed on a phone.

| | Before | Now |
|---|---|---|
| Hatch on screen, and 2 minutes after | at once | the same |
| Screen on, in another app | at the next catch-up, about every 30 minutes for one. Sometimes at once: any background use of the data engine put the network on until the next visit or catch-up | at the next catch-up, or within the 30 s after this phone writes in a shared group |
| Screen off | the same; Android may stretch a catch-up to hours | the same |

- What a person notices: an app opened after a while shows the old state first, then fills in. The lucky
  early arrivals are gone. Nothing is lost.
- **Automations:** a friend's change starts none, before or now: data triggers listen to the owner's own
  records. A change made on the owner's other phone does start them, with the delays above.
- **Both phones must be online in the same minute** (or a third member who has the change). Two phones in
  pockets wake at their own times and can miss each other round after round, until someone opens Hatch.
  So there is no upper bound today, before or now.

**Proposal (not built):** wake on the clock, at :00, :15, :30 and :45, so all phones are online in the same
minute. An exact alarm that also works in deep sleep, as timed rules use now, and only on a phone that
shares a group or has a second device. Bound: 15 minutes plus the time to connect, if both phones have
a network, the exact alarm right and no battery limits for Hatch (asked with the first automation). Cost: up to 96 wakes
a day instead of 48; battery needs measuring on the S23, and so does whether 20 s online is enough.
Only shortening the current job to 15 minutes (its minimum) is one number, but bounds nothing: deep
sleep still delays it and phones still miss each other. At once with the screen off needs a server
(SPEC 6.10, always-on mirror).
