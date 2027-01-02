# Hatch: spec

Hatch is an Android **home-screen launcher you can talk to**. It shows your normal apps, and next to them, mini-apps you make by asking. You say "make me a tip splitter", and about a minute later a working icon appears on your home screen. Open any mini-app and say "make the buttons bigger", and it changes while you watch. **The home screen itself is a mini-app too**, so "make my dock smaller" or "put the weather at the top" works the same way.

Mini-apps are React Native JavaScript running on a fixed native shell. They draw real Android views, using a Material 3 kit themed with your wallpaper's colours. They also get native superpowers through one API, `hatch`: Bluetooth LE, Nearby Connections, Wi-Fi Direct, raw sockets, files, sensors and a shell. The shell is installed once. Everything after that is JS that Claude writes and Hatch loads instantly.

It's for one owner's phone, a **Samsung Galaxy S23 Ultra** (One UI, Android 14+). It's sideloaded, not on the Play Store. Security hardening for the owner's own apps is out of scope; apps received from other people are sandboxed (§13).

**The bar:** someone installs it, sets it as their home screen, makes an app by voice in about a minute, and sends it to the phone next to them. Speed from asking to running is the product. Everything else is secondary.

**Design principle: normal Android, unbelievably good.** It should look and feel like a clean stock Pixel-style launcher: Material You colours from the wallpaper, standard gestures and icon shapes, and native scrolling and motion. Nothing should feel like a web page, a terminal or a hacker tool. The AI lives in one place, the Hatch bar (§4.0), identical on the home screen and in every app. Terminals, git, bundles and Termux are invisible unless the user opens Settings → Developer.

**Compute: the owner's Claude subscription, no API billing.** All AI work runs through the official `claude` CLI, logged in with the owner's Claude Pro/Max account. Hatch never asks for, stores or uses an API key. No local model. See §4.1.

---

## 0. Instructions for Claude Code (read first)

You're building this from scratch for one owner. They want it on their phone as soon as possible, and then to iterate. Work autonomously. Don't stop to ask unless something is genuinely blocked, such as a missing secret or a choice that can't be undone.

**How to work**
- Follow the build order in §11. After each step, make CI publish an installable APK and **report the release link** so the owner can try it.
- Keep a `PROGRESS.md` at the repo root: what's done, what's next, known issues, and any decisions the spec didn't cover. Update it at the end of every step.
- Where the spec is unclear, pick the simplest option that serves "fast from asking to running" and "normal Android, unbelievably good". Record the decision in `PROGRESS.md` and move on.
- Several things here were written from memory and must be **verified against current versions** before you rely on them:
  - Claude Code CLI flags (`--session-id`, `--resume`, `--input-format stream-json`, the login flow).
  - Loading extra JS into a running React Native instance.
  - Reanimated worklets in code loaded at runtime.
  - Termux behaviour.

  Check each one, then adapt.
- Commit small and often, and push to `main` so CI builds.

**The core architectural rule:** *native code is fixed; everything the user can change is JS.* Every native capability a mini-app could want is compiled into the shell up front. When Claude builds mini-apps, it only ever writes JS/TS. Adding a native capability means a shell update (a new APK from CI). That's fine, but it should be rare.

**The malleability rule (owner, 2026-12-06):** *almost everything is malleable.* Only a small core is fixed: the permission and grant system, security and sandboxing, the engine and its auth, and the update/undo machinery. Everything else, including Hatch's own UI (home, drawer, bar, sheets, settings, gestures, motion, copy), ships as sensible defaults the owner can change by asking, and can share with other Hatch users like any app. Consequences:
- Behaviour that shapes how Hatch looks or feels lives in code the owner's Hatch can edit (a built-in app such as `home`), not in the APK-only kit or native code. The kit may offer building blocks, but the decisions (thresholds, gestures, layout, what a swipe does) are made in editable code or exposed as options.
- When a change request touches something in the fixed core or the kit, prefer moving that piece into editable code over refusing or rewriting around it.
- Built-in apps update from the APK without losing the owner's changes (see the default-app update step), and any of them, including the home screen, can be shared and forked like a mini-app.
- Keeping something fixed needs a reason tied to permissions, security or data safety. Record it in PROGRESS.md.

**Launch a Design & Voice agent (subagent) early, in parallel with step A1**

Its job is everything that makes Hatch feel beautiful, simple and fun, so engineering doesn't have to invent it as it goes. Give it this brief:

> You own Hatch's design language and words. Hatch is a normal-feeling Android launcher where you make your own little apps just by asking, and where you can reshape the home screen itself by asking. The audience is anyone with an Android phone, not developers. Produce the following in `design/`:
>
> 1. **`DESIGN.md`, the design language.** Base it on Material 3 / Material You, with dynamic colour from the wallpaper. Define:
>    - one type scale, a spacing scale, corner radii and elevation;
>    - motion rules: durations, easing, what moves and why;
>    - the Hatch bar in full: every state from §4.0, its haptics, and its wave animation (drawn with Skia: layer count, speeds, amplitude, colours, and how it reacts to mic level and to each step Claude takes);
>    - the default home screen layout and the style for auto-generated mini-app icons;
>    - light and dark modes.
>
>    Keep it small: a few tokens used everywhere beats many.
> 2. **`VOICE.md`, how Hatch talks.** Plain, warm, a little playful, in short sentences. No jargon, ever. Never say "agent", "session", "commit", "deploy", "repo", "build", "bundle", "CLI" or "token". Say "your app", "change it", "undo", "send to a friend". Include a word list: say this, not that.
> 3. **`COPY.md`, every string in the product.** That includes:
>    - the onboarding screens;
>    - the Hatch bar's placeholder and status lines ("Making your buttons bigger…"), and Done and Undo;
>    - errors and usage-limit messages (calm, never blaming);
>    - empty states;
>    - the share prompt ("Sam shared Tip Splitter", Try it);
>    - the safe-mode message (§3);
>    - settings labels.
> 4. **The one-line pitch and a short description**, for the README, the GitHub release page and the website (§14). Also a 30-second "what is this" intro for the first onboarding screen.
> 5. **Three example prompts**, shown as tappable chips during onboarding and in the empty Hatch bar. Make them fun and show range: one everyday, one silly, and one that uses the phone next to you. Keep it to a handful; the owner will add more later.
> 6. **The `@hatch/kit` design**: which components exist, how they look, and how they use the tokens (§6.3). Then write the house-style section of `miniapp-CLAUDE.md`, telling Claude how generated mini-apps should look and read, so every app someone makes feels like it belongs.
>
> Before finalising, check your own work against one question: *would someone who's never coded understand every screen in five seconds?* Cut anything that fails.

Engineering builds from `design/` once it exists. Until then, use stock Material 3 defaults and placeholder strings, so Track A isn't blocked.

**Launch a Launcher Research agent (subagent) at the start, in parallel**

The reference launcher is **Lawnchair** (open source, github.com/LawnchairLauncher/lawnchair). The owner likes it because it's simple, Pixel-like, and full of small, beautiful touches. Hatch does **not** fork it. The home screen must be a mini-app so it can be self-edited, and a large native codebase would bring back slow rebuilds. Lawnchair is a reference for features and feel only. Give the agent this brief:

> Study Lawnchair's current feature set: the repo, the README, its settings screens and its release notes. Write `design/LAUNCHER_FEATURES.md` covering every user-facing feature, grouped under these headings:
>
> - home screen, dock and app drawer;
> - search, folders, gestures;
> - icons and icon packs, labels, grid;
> - widgets, At a Glance, notification dots;
> - theming and Material You;
> - hidden apps;
> - animations.
>
> For each feature, give:
> - one plain line on what it does;
> - a priority: **P0** (feels broken without it), **P1** (feels premium) or **P2** (nice later);
> - where it lives: **native** (it must be in the shell, like widget hosting, notification access or app-open transitions) or **JS** (it can be done in the home mini-app with the kit).
>
> Anything marked native must make it into the shell's launcher module (§3.1) early, because native features can't be added by self-editing. Note any Lawnchair features that clash with the Hatch bar (its own search bar, swipe-up gestures) and how Hatch resolves each one.

**Scope discipline**
- Showcase material is **out of scope** for now: no marketing site beyond §14, no demo videos, and no gallery of example apps beyond the few in `examples/`. The owner wants it working first, and will decide what else to add after using it.

---

## 1. Architecture

```
┌─────────────────────────── Hatch.apk (fixed shell) ───────────────────────────┐
│ Native (Kotlin)                                                               │
│   launcher module: app list, icons, launch + transitions, widgets host,       │
│                    notification dots, shortcuts, wallpaper, Material You      │
│   hatch modules:   ble · nearby · wifiDirect · net · fs · store · device ·    │
│                    shell · app · grants (capability checks per instance)      │
│   runtime manager: shared instance (local apps) · home · one per received app │
│                                                                               │
│ Host JS runtime (Hermes bytecode, compiled into the APK, not user-editable)   │
│   react · react-native · react-native-paper · reanimated · gesture-handler ·  │
│   skia · svg · safe-area · navigation · @hatch/kit · `hatch` API ·            │
│   the Hatch bar · mini-app loader · error boundaries · safe-mode home         │
└───────────────────────────────────────────────────────────────────────────────┘
        loads ▼ JS bundles                              ▲ ws://127.0.0.1:7457
  /sdcard/Hatch/apps/<id>/dist/app.js           ┌───────────────┴────────────────┐
  /sdcard/Hatch/apps/home/dist/app.js  (home)   │ Termux (v1): hatchd (Node)     │
                                                │  claude CLI · esbuild bundler  │
                                                │  git history · file watcher    │
                                                └────────────────────────────────┘
```

**Why React Native, not a WebView:** it renders real Android views, so scrolling, text, gestures, ripples and accessibility all feel native. Material components come ready-made. It can still load a new JS bundle at runtime without rebuilding the APK.

**Why a thin shell, not a Lawnchair fork:** the owner wants the launcher itself to be self-editable, and only JS can be changed in seconds by asking. The shell handles only what has to be native.

### Runtime: drive Termux in v1, bundle the runtime in v2

Bundling Node inside Hatch is possible but slow to get right. Android blocks running binaries written to app data unless the app targets SDK 28. The workaround is to ship executables as `lib*.so` files in `jniLibs`. On top of that, Termux's Node hard-codes its install prefix.

So in **v1**, Termux is installed alongside Hatch, and Hatch drives it invisibly after a one-time setup. **v2** (§11) bundles Node, git and esbuild, so Hatch becomes a single APK.

Note that **running** mini-apps needs no Termux at all, because built bundles run in the shell. Termux is only needed to **make or change** apps. So a received app works even on a phone that hasn't set up the engine.

**A phone where v2 does not start** uses Termux. It tries v2 again once after each Hatch update and after at most 3 phone restarts per build (EngineRetry.kt), beside the Termux engine, and changes over only when no change runs or waits. Any failure before v2 was ready ends on Termux again. Settings → Developer says so with the reason and a Share button; nothing is sent by itself. The sign-in cannot move (it is in Termux's private files): the person signs in once more.

---

## 2. Platform

- **Stack:** Expo SDK (latest stable) with prebuild / Continuous Native Generation, React Native New Architecture, and Hermes. Build with Gradle in GitHub Actions. EAS Build is optional; don't depend on it.
- **What Expo is for:** its well-maintained modules. Not Expo Go, and not expo-updates; Hatch does its own JS loading.
- **Native code:** Kotlin, written as Expo Modules (`expo-module-scripts`) under `modules/`.
- **Preinstalled native libraries.** This is the fixed kit, compiled into the shell and available to every mini-app:
  - **UI:** `react-native-paper`, `react-native-reanimated` (+ `react-native-worklets` if the version needs it), `react-native-gesture-handler`, `@shopify/react-native-skia`, `react-native-svg`, `react-native-safe-area-context`, `react-native-screens`, `@react-navigation/native` + `native-stack` + `bottom-tabs`, and a Material Symbols / Material Community icon set.
  - **Device:** `expo-haptics`, `expo-sensors`, `expo-location`, `expo-camera`, `expo-audio`, `expo-notifications`, `expo-clipboard`, `expo-image`, `expo-linear-gradient`, `expo-blur`, `expo-speech`, `expo-sharing`, `expo-file-system`, `expo-contacts`, `expo-calendar`.
  - **Bluetooth central:** `react-native-ble-plx`, wrapped by `hatch.ble`. Advertising and the GATT server are custom.
  - **3D / WebGL:** `expo-gl` (a WebGL context in a native view). Mini-apps use it with pure-JS libraries bundled from npm, such as `three` (with `expo-three` helpers) or `regl`. Together with Skia, that covers visual and creative apps. Ship it in the shell now, because adding native modules later means a rebuild, but don't build anything with it until the core loop works. `examples/` gets one small spinning-shape demo at that point.
  - Adding to this list is a shell update. Keep the list in `sdk/NATIVE_LIBS.md`, and point to it from `miniapp-CLAUDE.md`. **Be generous up front.** A native capability that's missing means a rebuild later, while one that's included but unused costs only a little APK size.
- **Pin every version** (Expo SDK, React Native, every native library) exactly, with a lockfile. Don't upgrade casually. React Native changes a lot between releases, and mini-app bundles are built against the host's versions. If a shell upgrade changes a library's API, rebundle every installed mini-app, and let auto-fix handle any app that breaks.
- **Package and SDK:** package name `dev.hatch`, `minSdk 29`, target SDK per the current Expo SDK.

---

## 3. Launcher

The shell is the HOME activity. **What you see on the home screen is the `home` mini-app.** It's a normal mini-app in `/sdcard/Hatch/apps/home/`, built from the kit and fully editable through the Hatch bar. Hatch ships a default `home` that's beautiful out of the box: a Pixel-like grid, dock and drawer, informed by `LAUNCHER_FEATURES.md`.

### 3.1 Native launcher module (`modules/hatch-launcher`)

This module gives the home screen everything it needs, as JS APIs and native view components. **It covers every P0/P1 native item in `LAUNCHER_FEATURES.md`.** At minimum:

**Apps**
- `apps.list()`: installed launchable apps via `LauncherApps`, including the work profile. Emits `apps:changed` on install, uninstall and update.
- `apps.icon(pkg, {shape, size})`: a cached PNG file URI. Supports adaptive-icon shapes and themed (monochrome) icons where available, and icon packs (P1).
- `apps.launch(pkg, {fromRect})`: launches with a transition from the icon's bounds (`ActivityOptions.makeScaleUpAnimation` / clip reveal). Third-party launchers can't use Pixel's Quickstep transitions, so make the best native transition available and note the limit in `PROGRESS.md`.
- `apps.shortcuts(pkg)` and `apps.launchShortcut(...)` for long-press shortcuts. `apps.info(pkg)` and `apps.uninstall(pkg)` open the system screens.

**Widgets**
- An `AppWidgetHost` with a widget picker screen.
- A native view component, `<HatchWidget id=… />`, which the home mini-app places and sizes like any other view.
- Handle the bind permission, configure activities, resizing, and keeping widgets alive across reloads.

**Notification dots**
- A `NotificationListenerService` that emits `notifications:counts` per package.

**Wallpaper and colours**
- The HOME activity uses `windowShowWallpaper` with a transparent React root, so the real wallpaper shows through.
- `wallpaper.colors()` and the Material You system colours feed the kit theme, and update live when the wallpaper changes.

**System**
- `system.isDefaultHome()` and `system.openHomePicker()`.

**Gestures**
- A HOME intent while already on the home screen emits `home:pressed` (go to the first page; the sheet goes down first).
- Swipe down to open the notification shade, via `StatusBarManager` expansion where available.

### 3.2 Default `home` mini-app

- **What's on it:** a grid of Android apps and mini-apps (mini-apps get a subtle badge), a dock, folders, pages, notification dots and widgets. Swiping up anywhere brings up every app, on Hatch's sheet (§3.5).
- **Long-press menus:**
  - one press: the icon lifts, the menu grows from it, and moving the finger on drags it without letting go;
  - an app made with Hatch: **Change it**, **Send to a friend**, **See its past**, **Remove**, More;
  - an Android app: its own shortcuts, **Add to home** (from the list), App info, Change it, Remove or Uninstall, More;
  - removing says how to get it back, with Undo in the field. Everything a drag does is in the menu too.
- **Folders** open from their icon and are made by holding one icon over another.
- **The line under the date** says one thing that is true now: an app that needs you, one being made, the next event (only when turned on in settings), an alarm in the next 12 hours, what is playing, charging. Otherwise there is no line.
- **Names on home** are measured against the picture behind them: black or white for a whole row, with just enough shade for 4.5:1.
- **Hatch's settings** open by holding the wallpaper, with home sharp above them as the preview. Wallpapers are chosen in Android's own picker. Every page of it is Hatch's (`app/src/sheet/settings`); what can be set on home is done by home (kit `<HomeLook>`).
- **Layout:** stored in `home/layout.json`, written by the home app. Rearranging by hand and changing by asking both edit the same file, so they don't conflict.
- **Search:** the sheet's field (§3.5).
- **Performance:** under 400 ms from the home button to a drawn home screen when warm. Never tear down the home instance while Hatch is the default home app. The list of apps is mounted while home is quiet, never while something moves; icon images are cached.

### 3.3 Safe mode (essential: a broken launcher makes the whole phone feel broken)

- **Fallback home:** the host runtime contains a built-in fallback home, a simple grid plus the Hatch bar. It's compiled into the APK, so it can't be edited and can't break.
- **When it kicks in:** if the `home` bundle fails to load, throws during render, or crashes twice within 30 s, Hatch switches to the fallback immediately. A calm banner offers three choices:
  - **Undo last change**: a git restore of `home/`;
  - **Fix it**: sends the error to Claude;
  - **Reset home**: restores the shipped default.
- **Manual escape:** long-pressing the Hatch bar for 3 s on any home screen opens the rescue (below). This covers the case where the home works fine but the user hates the change.
- **The rescue (protected core, owner 2026-12-07: "a protected core that can definitely be used to get out of jail free"):** a screen compiled into the APK (`RescueActivity`, surface `HatchRescue`, app/src/rescue/), in the shared React instance, not home's. It reads nothing from `apps/home`, `ui.json` or `theme.json` (kit default tokens, Hatch's seed), so nothing Claude changes can hide, break or restyle it. Ways in: the Quick Settings tile "Hatch rescue" (works with a blank home, a hidden bar, a crash loop), the 3 s hold, and Rescue in the fallback home. Options, each with one line saying what it keeps, no confirm dialogs:
  - **Undo the last home change**: Go back to the commit before home's newest change;
  - **Reset home screen**: hatchd `resetHome` puts `home/` back exactly as this APK shipped it (`.shipped/home`), `.hatch/` kept, one commit with Go back (the uncommitted layout is saved first). Without the engine: the native reset (not undoable);
  - **Reset the look**: hatchd `resetTheme`, theme.json with no overrides, in the look's own history (Undo). Without the engine: written natively;
  - **Use Android's home screen for now**: the system's default home picker.
  Claude must never remove or imitate the rescue (sdk/miniapp-CLAUDE.md).
- **Every mini-app too:** the same error boundary wraps every mini-app. A crash shows a friendly screen with Undo and Fix it, never a red error box.
- **Getting fixed after a Hatch update** (owner 2026-12-07: "a fallback to just open a Claude and fix it with a very clear screen that [it is] getting fixed"). A new APK can change the kit, native modules, React Native libraries and the built-in apps, so the owner's edited home or their apps may stop building or crash.
  - **Detection** (hatchd/src/afterUpdate.mjs): EngineV2.kt passes `HATCH_APK_VERSION` (versionCode, the CI run number) and `HATCH_APK_STAMP` (install time); hatchd compares them with the last ones seen (`$HATCH_PRIVATE/after-update.json`; the Termux engine uses hatchd's VERSION). On the first start of a new APK it notes every app's commit ("before the update") before the built-in apps update, then builds and checks every app again, home first (bundle, smoke check, UI-thread rule, a render-only self-test when the phone offers one; type errors alone do not count). Apps from someone else and apps that never had code are skipped.
  - **The fix:** an app that fails gets one fix turn in its own session, with the errors and "Hatch was updated to version N and this app stopped working ... keep the owner's changes" (miniapp-CLAUDE.md "After a Hatch update"). It queues like any turn (one per app, at most 2 apps working, home's first), passes the normal checks, and lands as one change "Fix after the Hatch update" with Undo. A crash on screen within 24 h of the update (the hosts send `appCrashed`, or a failed render report with no turn waiting) starts the same fix. No loops: one automatic fix per app per update, kept across restarts; after that only the owner's Try again starts another.
  - **The screen** (app/src/fixing/GettingFixed.tsx): compiled into the APK like the fallback home and the rescue, `ThemeProvider fixed`, reads nothing from apps/home, ui.json or theme.json. Home that fails while it is being fixed (or could not be fixed) shows it instead of the fallback home: "Fixing your home screen", "Hatch updated and your home screen needs a small fix. Claude is on it.", the fix turn's live status line, then Use the shipped home for now (the rescue's reset, undoable; it stops the fix first), Rescue, and Open an app (a plain A to Z list). A mini-app shows "Fixing <name>" with the status and Close. When the fix lands the app reloads by itself. If it fails, or Claude is signed out or out of usage, it says so plainly with Try again, Go back to before the update (the app's commit from before the update, only when it differs from now and still builds in a scratch folder; a normal Go back with Undo) and Rescue.
  - **Protocol:** `{type:"checkAfterUpdate"}` runs the checks now (for the APK updater), answered with `checkedAfterUpdate` (also broadcast when the run at start ends); `{type:"updateFix"}` and the broadcast `updateFix` message (also in hello) carry every app's state (checking, fixing with the live `status`, fixed, failed, needs, reverted); `retryUpdateFix`, `undoUpdate`, `appCrashed`.

---

### 3.4 Hatch's own look: `home/ui.json` (malleability rule, 2026-12-06)

The bar, the conversation sheet, Changes, and the permissions and settings sheets are drawn by the host (APK) because they must work when an app or home is broken. Their look and feel is still the owner's: the host reads it from **`/sdcard/Hatch/apps/home/ui.json`**, a file in the `home` app.

- **Why in home:** every change is a normal home turn: one commit, one card in home's Changes, Go back. Home already updates from the APK without losing the owner's changes, and it is what "share my home screen" sends (§6.5), so the bar and sheets travel with it.
- **Routing:** "make the bar smaller", "put the bar on the left", "show the Changes cards as a grid", said anywhere, go to the `home` session (hatchd, rules only), not to the open app.
- **Defaults:** the shipped ui.json writes out every knob with its default value, so Claude sees what exists. The host merges a missing or unknown-version file with the same defaults, so a new APK's new knobs work with an old ui.json.
- **Validation in the host:** every value is checked and clamped (`app/src/ui/hatchUi.ts`); a broken file keeps the last good look. The bar can be moved, resized and re-labelled but never hidden or shrunk below a usable touch target.
- **Icons** (2026-12-06): `icons.style` (`lens`, the default: a piece of glass in the app's colour; `tile`: the house tile, a gradient of the app colour with a light glyph and soft depth; `flat`: the earlier one-tone look), `icons.gradient` and `icons.depth` (0 to 1), `icons.glyphs` (use the glyph each app drew). Read natively by AppIcon.kt (Recents, the home grid, permission dialogs) and by hatchd for the icon preview; the grid reloads an icon when its `iconStamp` changes.
- **First slice of knobs:** `bar.align` (center, left, right), `bar.size` (0.7 to 1.3, idle pill), `bar.idleLabel` (home's idle words, empty hides them), `bar.idleOpacity` (0.15 to 1), `bar.frosting` (0 to 1, how much less clear the glass is), `bar.material` (`frost`, the default, or `solid`: what home's sheet is made of; solid wherever glass cannot be drawn); `changes.layout` (list, grid), `changes.pictures` (show the before/after pictures); `sheet.radius` (corner size, from the theme's radii). More knobs (motion speed, more copy) are added the same way: a default in ui.json, a check in hatchUi.ts, a line in miniapp-CLAUDE.md.
- **Fixed (needs a reason tied to permissions, security or data safety):** the grant and permission dialogs and their words (the owner must always read the same plain question); Go back, Undo and Remove on Changes cards and the bar's Undo (they are how a bad change is taken back); the 3 s hold for safe mode; sign-in, engine and usage-limit states. These stay in the APK and are not in ui.json.
- **Code, not just knobs, later:** the bar's rendering itself stays in the APK for now: a bar that a bad edit could break would also break the only way to ask for a fix. Moving more of it into editable code needs a safe fallback bar first (like safe mode for home).

### 3.5 Home's sheet: one glass, three heights, one field (2026-12-30)

The bar on home and the list of every app are one surface. At rest it is the field at the foot of the screen; at half it stands on the keyboard with the answers; at full it holds every app. Look and numbers: `design/next/glass/hatch` (NOTES.md there).

**Who owns what.** Hatch owns the sheet, home owns what is on it.

| Hatch (host, `app/src/sheet`, `app/src/glass`) | Home (editable, `apps-default/home`) |
|---|---|
| The surface: glass or solid, light or dark, and the change to solid when glass cannot be shown | Which apps, in what order (`appList.tsx`) |
| The three heights, the finger, the springs, Back and Home | How many in a row, icon size, names (`layout.json` `grid`) |
| The field, the keyboard, talking, everything Hatch says while it works | What an icon looks like (`renderItem`), what counts as "Yours" |
| Finding, the one rule for Enter, the letters at the edge | What touching, holding and dragging an app does, what a swipe down does |
| TalkBack, large text, reduced motion | Which apps stand ready before the phone knows, and wishes home itself understands (`wish`) |

- Why this way: the way to every app and the way to ask for a fix must not break by an edit, and a movement that begins under the finger on home and ends on Hatch's field has to be one gesture on the UI thread. What people ask for ("five in a row", "most used first", "no names", "bigger icons") is all on home's side.
- How: home renders the kit's `<AppSheet items columns iconSize renderItem handlers .../>`. It draws nothing itself; the host draws it. An icon that home's code cannot draw is drawn plainly by Hatch.
- **A home without `AppSheet`** (changed before this, or on purpose) gets Hatch's own plain list on the same sheet (`sheet/PlainList.tsx`): it takes columns, icon size, hidden apps and the dock from `layout.json`. Swiping up and the field do the same over every home, so its own drawer does not open from them. An update that drops a file such a home had changed is merged by a turn that moves the change to its new place; if that fails their home stays exactly as it was and Changes offers to try again.
- **Contents.** The sheet does not know about apps: height, movement and surface are `sheet/state.ts`, `sheet/motion.ts` and `glass/`; `HomeSheet` puts every app on it, or a page.
- **Pages.** Anything longer than an answer (a thing's place, settings, a talk, an invitation) is a page on the same sheet, over the same field (`sheet/page.ts`). It opens as high as its first part needs, a pull shows the rest, then it scrolls. It goes one level deeper, never two. Back goes up a level, then puts the sheet away. The field finds and makes as always unless the page takes the words ("What should change?"); its button then says what happens. Every home has them.

- **A thing's place** (`sheet/place`): one page for a thing whatever is going on with it. Its icon and name, one line of what it is doing and one button for that (Open, Stop, Try again, Try now, Sign in, or the question and its answers); its past as pictures; then what was said, people, what it can use, its automations, sending it, and Remove, which the bar can undo. The field changes it. A new thing has its place from the first moment, by its turn, before it has an id. The steps shown are hatchd's own; there is no time and no percentage. `miniApps.showHistory` and `miniApps.permissions` open it. In an app's window the same page stands on a panel over the app. The kit's `<InviteButton>` opens its People page there, so no app draws links, roles or leaving.
- **Home's copy for the glass** is drawn by Android's render thread (`HomeCamera.kt`); the main thread only hands the drawing over. It is made only when home has drawn something and been still for 400 ms (`HomeLayerView` onQuiet), never under an open sheet and not within 0.9 s of a touch. The first glass after a start shows the wallpaper alone. After that it is copied again soon while home's icons still arrive, and ever more seldom while nobody touches it (`place.ts restFor`). Under a page that moves home up (settings) the glass shows the wallpaper alone. Until it is there the field has the shade the glass had last time.
- **A page that stays** (`stay`, the first minute): no handle, a pull only gives, a tap beside does nothing.
- **An old icon** with colours of its own stands as a lens on this phone only; its place offers "Use my old icon", and back.

**Rules**
- The sheet follows the finger from the first dp, up from anywhere on home, down from the top of the list; it can be stopped, turned and thrown at any moment. Reanimated only: JS hears once where it is going. Nothing mounts and nothing is laid out during a movement; the icons are put in place while home is quiet.
- The keyboard comes only for a tap on the field, and goes when the sheet is pulled up or down.
- **Enter does what the button says.** An app that matches: Open (the exact name, then names that begin so, then any word of a name, then first letters; the most used first among equals). Words home has a meaning for: its verb (Change). A question: Ask. Anything else: Make. The first answer is lit, and its name is finished in the field.
- **People and things inside apps** (a chat with Ana, a playlist) stand among the answers, at most two, by what those apps offer the home screen themselves (Android's shortcuts). It needs no permission; contacts are not read for it. When no app has the name, the first of them is what Enter opens.
- Finding and opening apps never needs Claude: it works signed out, offline and while the engine gets ready. Signed out, the button says "Sign in" for a wish; the words stay in the field and go by themselves afterwards.
- Solid is the same sheet: same shape, movement and contents. It is used for a live wallpaper, a wallpaper Hatch may not read, high contrast text, `bar.material: solid` ("less transparent"), little memory, and by itself when glass is too much for the phone. When that is, and when glass is tried again, stands in `app/src/glass/pace.ts`: start-up and making do not count, and solid is never for good. Solid is as light or dark as the glass would be, by the wallpaper; Android's setting counts only when the wallpaper cannot be read. The change waits until the sheet is down, and fades.
- Light or dark glass follows the picture (light above a mean of 0.42) unless theme.json sets a mode; ink on the sheet follows the glass.
- At text 1.6 and larger the lists have one app a row, name beside the icon.

**Where each state of the bar stands on home**

| State | In the sheet |
|---|---|
| Idle | the field, with "Find or make anything" |
| Typing, draft | the field at half; a wish that was not sent stays in the field when the sheet goes down |
| Talking into the field | the microphone in the field, words as they come |
| Hold to talk, review before sending | the field grows and takes its own colour, as in apps |
| Working | the field's place, with Stop; light walks along its lower edge. The sheet still opens and finds |
| Done, with Undo | the same place: the line, then the field with Undo for 10 s |
| A rule needs something allowed | the line with Allow |
| Hatch asks which | the question with its answers, over the field |
| Error, Try again; usage limit; engine down after a wish | the field in its own colour, solid: it has to stand out |
| Signed out | nothing at rest; "Sign in" on the button when there is a wish |
| An app is ready, needs you, is worked on elsewhere | the line in the field, then the dot |
| What was asked before | the wave mark in the open sheet, the Working line, or the "What you asked Hatch" action |

Pictures cannot be attached to a request today, in apps or on home.

**Trying a state without an account.** A build of a branch reads the debug property `debug.hatch.state` (`app/src/engine/testState.ts` lists the names). The code is not in builds of `main`.

## 4. Building and changing apps

### 4.0 The Hatch bar: one AI element, everywhere

There is exactly **one** AI control in the whole product: the Hatch bar. It's the same component, in the same place, with the same behaviour, on the home screen and inside every mini-app. Learn it once and it works everywhere. Changing an app never means leaving it.

**Placement**
- One field at the foot, above the system gesture area. On home it is the lower edge of the sheet (§3.5). Inside an app it is a small solid mark (56 x 36 dp) in the middle that opens into the same field (52 dp high plus large text) when touched or when it has something to say, and becomes the mark again after 3 s (6 s after a message). It never steals the swipe-home gesture, and it is out of the way while the app's own text field has the keyboard.
- It's part of the **host runtime**, rendered by the host on top of the mini-app's root, outside the mini-app's component tree. A mini-app can't restyle, hide or break it.
- Mini-apps get the bar's height through the kit's `<Screen>` (bottom inset) and the `useHatchBarInset()` hook, so their content is never covered. The kit keeps the bottom clear by itself (build 227: a Budget FAB covered its empty state and a hand-placed button sat under the bar): a `FAB` anywhere inside a `Screen` is floated by the Screen above the bar, never left in the scrolling content, and the content ends above it; `Screen`'s `footer` pins buttons above the bar with the content scrolling above them (`packages/kit/src/barInset.ts` `screenBottom`).

**States** (`app/src/bar/say.ts`: one sentence and at most one button, in the field's own place and look)

| State | Says | Button |
|---|---|---|
| Quiet, in an app | nothing: the small mark; a light runs in it while Hatch works, a dot says there is news | |
| Working | the app's name and the step ("**Trip Split** changing the buttons"), a light along the edge | Stop |
| Done | "**Trip Split** is changed" for 6 s or as long as it takes to read | Undo |
| Something waits for an answer | the question; its page opens by itself if nothing else is in front (`sheet/talk/Question.tsx`) | Answer |
| Usage limit | "Claude needs a break. Back at 18:00."; a touch says why (`sheet/talk/Limit.tsx`). The request does not go on by itself; its words come back in the field | Tell me (a reminder) |
| Not signed in, not set up | one sentence | Sign in, Set up |
| Did not work | one sentence; a touch puts the words back | Try again |
| Another app is ready or needs you | its name and what | Open |
| You talk | your words large over the field, the light moves with your voice (`sheet/talk/Hear.tsx`) | Send, once you stopped |

**What stands over the field** (`app/src/sheet/talk/`): pages on home's glass sheet; in an app the same pages on a solid panel of the same shape (`Panel.tsx`).
- **An answer** opens a talk; what you type next goes on in it. In an app the talk has its name on top, with Conversations, History and New conversation.
- **What you asked** on home: the last talks of all apps, older ones behind a button, and what was made lately.
- **A picture** can go with a request (`bar/picture.tsx`): the person picks it each time in Android's own picker, it is made smaller on the phone and kept in the app's `.hatch/pictures`. Claude looks at it; it cannot put it into the app.

**Gestures** (identical everywhere)
- **Tap:** opens the text field. On home that is the sheet at half height.
- **Press and hold:** talk; release to send. Speech-to-text uses Android's built-in `SpeechRecognizer`, on-device on the S23 (`EXTRA_PREFER_OFFLINE`), so it's free and fast; partial words show live in the bar. Claude only ever receives text. If it keeps mangling technical words, add whisper.cpp (a small on-device model) later as an option. Optional spoken replies use Android's built-in text-to-speech, also free.
- **Swipe up on the bar:** in an app its place (§3.5), which follows the finger in the app's own window; on home the sheet with every app. **A tap on the mark in the open field:** what you asked (§4.2), in an app its talk. Over an Android app both lead to the talk.
- **Long-press, then drag onto the screen:** point-at mode. The finger becomes a crosshair. Release on an element to select it (it gets outlined), then speak or type ("make *this* green"). The prompt carries the component's name, key props and source location. The bundler adds `__source` data, and the kit tags its components with a `hatchId`.
- **Two-finger long-press anywhere in a mini-app:** same as tap. This is the backup if the bar is hidden.
- **Long-press for 3 s on home:** opens the rescue (§3.3).

**Rules**
- **Where requests go** (owner 2026-12-07: "just hand the question off to the agent and let it decide what to do"):
  - Inside a mini-app, everything said goes to **that app's** agent (its session). It answers a question, or changes the app.
  - On home, everything said goes to **the Hatch agent**: one turn in the `home` app's session (a fresh session per request typed in the bar; a reply in the conversation continues it), told it is Hatch and may do any of these itself, in that one turn: answer or talk ("whats happening tomorrow": it says what it can see, that only an app on the phone reads the calendar, and offers to make one), make a new app (a new folder `../<id>/` with `app.json`, `icon.svg`, `index.tsx`, `NOTES.md`), change the home screen or Hatch's bar and sheets (`home/ui.json`), change another app, change how every app looks (`theme.json`), set up a rule (the owning app's `rules.json`, §6.9), remove an app (`REMOVE APP:`), or open one of the owner's apps (`OPEN APP: <id>`: `done.openApp`, and the window that asked opens it instead of the conversation sheet). It may read each app's `.hatch/usage.json` day totals (sessions `s`, time `ms`) to answer how much they use their apps, never the raw events.
  - Nothing guesses before the agent: no classification call, no keyword rules, no "which did you mean" choice. Two shortcuts, both exact: words matching an app's own declared action phrase run that action (§6.8), and **open an app** (owner 2026-12-08, "open gym" took an 18 s turn that said "tap the Gym icon"):
    - The bar (home and in every app, typed or spoken) opens an app at once, with no Claude turn, when the words are `open|launch|start|go to|show me` + optional `the`/`my` + a name + optional `app`, and the name confidently names one app: one exact name (or Hatch app id), case ignored (a Hatch app wins a tie with an Android app); else one app whose name starts with it; else one whose name contains it (3 letters or more for both). A name starting with `a`, `an` or `some` ("start a pomodoro") asks for something, so it is never an open. Anything else goes to the agent unchanged. Hatch apps open like a new app does (from the pill on home); Android apps through the launcher. Code: `app/src/runtime/openIntent.ts` (tested), `HatchBar.tsx` `openNamed`.
  - **Chat or dispatch, by what the agent does.** A turn starts neutral ("Thinking…"). Its first file write makes it a dispatch (`{type:"style", style:"dispatch"}`: Working line, Done, Undo, a new app's birth). A turn that ends with only an answer and no change is a chat (`done.style: "chat"`): the talk opens with the answer. A turn commits an app's folder only when it changed that app, and never home's `layout.json` (saved as the owner drags) unless it changed it, so an answer-only turn has no commit and no Undo. A reply typed in the sheet stays a chat while it runs.
  - **After the turn,** every app it touched or created goes through the usual pipeline (§4.2): bundle, checks, self-test, fix rounds, one commit (`Hatch-Apps`), Done, Undo. A new app it made is announced at once (`appCreated`: the icon and the birth), opens on its first bundle, gets the look-over like any new app, and is removed again if the turn is stopped or its checks never pass. A change to `theme.json` is validated by hatchd and kept in the theme's own history (Undo; when the look was all that changed, the Done is the theme's).
- **Changing how everything looks** ("rounder", "denser", a different font, more colourful) changes **`/sdcard/Hatch/theme.json`** through the `set_look` tool (no turn writes the file), the shared token overrides read by `@hatch/kit`. Every app restyles at once.
- **Haptics:** a light tick on expand, a double tick on Done.
- **Per-app setting:** in `app.json`, `"bar": "auto" | "hidden"`. On `auto` (the default) the field becomes the small mark after 3 s.

### 4.1 Using the owner's Claude subscription
- hatchd only ever runs the official `claude` CLI. It does **not** use the Anthropic API, the Agent SDK with an API key, or any other provider.
- Credentials live in Claude Code's own config inside Termux. Hatch never reads them.
- hatchd starts `claude` with `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_USE_BEDROCK/VERTEX` **removed from the environment**, so it can never quietly fall back to pay-per-token billing.
- On startup, hatchd runs one trivial prompt to check the login. If the login has expired, the bar shows "Sign in to Claude" and opens the sign-in flow (§5).
- **Usage limits:** when `claude` reports a limit, the bar shows a calm message with the reset time. To stay within limits:
  - at most 2 apps can be working at once;
  - auto-fix runs at most 2 fix rounds per turn (§4.4);
  - Claude works in the target app's folder (its other apps only when a request needs them, §4.2).
- **The model is Hatch's choice, not the CLI's** (owner 2026-12-06): app turns run with
  `--model opus` (config.mjs `model`), Claude Code's alias for the latest Opus, which is also
  the CLI default on every subscription plan today; pinning it means a CLI update cannot
  quietly change how apps are made. Not `fable`: on some plans it bills usage credits instead
  of the plan's included use. Override with `HATCH_MODEL` or `{"model": "...", "effort": "..."}`
  in `/sdcard/Hatch/engine.json` (read at each Claude process start; `"default"` = no flag).
  Each turn logs the model the CLI reports (`turn: model claude-opus-5-5, 74 s`) in the app's
  log and hatchd's, and `done` carries it. Classification, theme and summary calls stay on `haiku`.

### 4.2 Sessions: each app has its own Claude Code, with memory

Prompts never go to a fresh agent with no context. Each mini-app, including `home`, has **one persistent Claude Code session** that remembers everything said and done to that app. Changing an app feels like picking up a conversation with the same collaborator.

**Wiring** (verify the flags against `claude --help`)
- **Working directory:** the app's own folder. Claude Code stores sessions per project directory, so each app's history stays separate. The shared `apps/CLAUDE.md` is picked up automatically, because Claude Code reads parent directories too.
- **A stable session id per app:** when an app is created, hatchd generates a UUID, stores it in `<id>/.hatch/session.json`, and starts Claude with `--session-id <uuid>`. Later turns use `--resume <uuid>` while Claude Code has that session on this engine; otherwise the session starts fresh under the same id.
- **Warm sessions:** hatchd keeps one live process open in streaming mode, for the app last used. It closes 20 s after Hatch leaves the screen (never with a change running, queued or waiting for an answer), and the first touch on the bar starts it again (`{type:"warm"}`):

  ```
  claude -p --input-format stream-json --output-format stream-json --verbose --resume <uuid> <the walls>
  ```

  The walls (hatchd/src/claude.mjs `turnPolicy`, tested by hatchd/test/walls.test.mjs against the real CLI): never `--dangerously-skip-permissions`. `--permission-mode dontAsk` (anything not allowed is a tool error, never a prompt), `--tools Read,Edit,Write,Glob,Grep` (no shell, no web), `--setting-sources ''`, and `--settings` rules: writes only to the app's own folder and the parts open to the turn ("One request, several apps" in 4.2; an app from someone else: its own folder only), never `PREFERENCES.md` or `theme.json`; reads only in Hatch's folder; denied always: Hatch's private storage (grants, person key), the engine token, the Claude sign-in and settings, any `.claude/`, `.git/` or app `.hatch/`, the engine's code. Beside files a turn has four tools, served by `hatchd --turn-tools <dir>` (turnTools.mjs), which itself writes nothing: `check` (a dry run), `change_part` (asks the person), `remember` (one line for PREFERENCES.md, shown in the bar) and `set_look` (theme.json, only the keys and ranges of theme.mjs). The engine does what the last three ask for, and the preference and the look land with the turn's change and leave with its Undo.

  Follow-up prompts are written to its stdin, so there's no start-up cost per edit. Idle processes close after 10 minutes. If streaming input isn't supported, fall back to one `claude -p --resume` process per turn.
- **Long histories:** Claude Code compacts them on its own.

**Memory that outlives the conversation**
- **`<id>/NOTES.md`:** what the app is for, decisions made, and what the owner liked or rejected. `miniapp-CLAUDE.md` tells Claude to read it first and update it at the end of every turn.
- **`apps/PREFERENCES.md`:** the owner's general taste across all apps. Claude adds a line with the `remember` tool whenever the owner states a general preference ("I always want dark mode"); the bar shows the line, with Undo. Every session reads it.
- **New conversation** (in the sheet) starts a fresh session id but keeps `NOTES.md`.

**The talk** (the mark in the open field)
- It looks like a normal chat: the owner's messages, Claude's replies, and Claude's steps collapsed into plain lines ("Changed the main screen · 3 edits"). Each turn has a Restore button.
- hatchd stores it in `<id>/.hatch/chat.jsonl`.
- While a turn is running, the sheet shows it live, with a Stop button.

**New apps**
- Made by the Hatch agent on home (§4.0): it picks the folder id (short, lowercase; the prompt lists every id it may not take, removed apps included). hatchd fills in `app.json` the way a placeholder would (`entry`, `origin: "local"`, `bar`, a colour) and, if the id is a removed app's after all, moves the folder to a free one at the end of the turn. A new-app turn picked explicitly (`pick: "new"`) still gets its id from hatchd: a slug of the request, deduplicated.
- The app opens as soon as `app.json` and a first bundle exist, with the bar already in its Working state, so the owner watches it being built.

**After every turn, hatchd:**
1. bundles the app (§6.2);
2. runs the checks (§4.4); if any fails, sends the errors back to Claude to fix, at most 2 rounds ("auto-fix");
3. commits to git, with the prompt as the commit message;
4. reports Done.

**One request, several apps** (owner 2026-12-07). "Some buttons on the homescreen of my launcher",
asked inside the quit-vaping app, needs a change to `home` too. There is no special widget system:
a turn may change the owner's other apps (`../<id>/`, home included) when the person named them or
says yes. Which apps are open is decided in one file (hatchd/src/scope.mjs): the app's own folder
always; the apps the person's own words name, matched by hatchd and never by Claude; for any other,
Claude calls `change_part`, the bar asks "Also change Home?" with Yes and No, and a Yes is for this
turn only (nobody answers for 5 minutes: no). On home a turn may also start new apps, and rules go
into Automations without a question. Turns nobody asked for change only their own app. Removing an
app that was not named asks the same way. `"otherParts"` in `/sdcard/Hatch/engine.json` (no turn can
write it) relaxes it: `"ask"` (default), `"home"` (the home screen is always open) or `"open"` (all
of the owner's own apps are). hatchd notes what was uncommitted before Claude runs
(git status and content, e.g. home's dragged `layout.json`), and after the turn finds every other
app folder that changed (`touching` marks each as being changed). Each of them is bundled, checked
and self-tested like the app itself; a failure in any goes to the same fix rounds (the prompt names
the app, "In ../home ..."); if it still fails, all of them go back to exactly how they were before
the turn. Every app reloads from its new bundle (home live). One commit covers all of them, with a
`Hatch-Apps: <id>, <id>` trailer: it shows in each app's Changes and conversation, `done` and
`restored` carry `apps`, and Undo or Go back from any of them takes all of them back (an app
changed again since gets just that change reversed, or is left as it is if that no longer
applies). Locks hold: an app from someone else is never changed by another app's turn, and a turn
for an app from someone else changes only its own folder; hatchd puts any such change back.
`hatch.apps.action(appId, action, params)` lets home run an app's action without opening it (as
the bar does), and home reads the owner's own apps' records without asking.

### 4.3 hatchd protocol
- **Where it runs:** hatchd is a Node daemon shipped in the APK (`assets/hatchd/`). Setup copies it into Termux.
- **Connection:** it listens on `ws://127.0.0.1:7457`. Hatch generates a random token on first run, keeps it in its private storage (never on /sdcard, where other apps could read it), hands it to hatchd when starting it, and sends it as the first message. (Changed 2026-12-05: a received app could read /sdcard.)
- **Client → hatchd:**
  - `{type:"prompt", appId|null, text, pick?, requestId}`
  - `{type:"cancel", requestId}`
  - `{type:"history", appId}`
  - `{type:"restore", appId, commit}`
  - `{type:"chat", appId}`
  - `{type:"newConversation", appId}`
  - `{type:"login"}`
  - `{type:"journal", limit?}`
  - `{type:"ping"}`
- **hatchd → client:**
  - `{type:"text", requestId, delta}`
  - `{type:"tool", requestId, summary}`
  - `{type:"bundled", appId, ms}`
  - `{type:"done", requestId, commit, phases, ms}`
  - `{type:"error", requestId, message, code, reason}`
  - `{type:"needs", kind:"login"|"limit", detail}`
  - plus responses to `history`, `chat`, `login` and `journal`.
- **Git:**
  - One repo at `/sdcard/Hatch/apps`, with `core.fileMode false` and `safe.directory '*'`.
  - `.hatch/` and `dist/` are git-ignored; `dist` is rebuilt on restore.
  - Restore is `git checkout <commit> -- <id>/`, then rebundle, then commit.
- **One turn at a time per app;** the rest queue.
- **Keeping it alive:** Hatch starts hatchd via Termux's `com.termux.RUN_COMMAND` intent, with `termux-wake-lock`. Hatch pings it every 10 s while the bar is active, and restarts it silently if there's no answer.

### 4.4 Checks, self-tests, usage and overnight improvements

Owner request 2026-12-06: Hatch checks every change before it goes live, can try an app out on
its own, learns from how the owner uses each app, and improves the most used app overnight.

**The look-over** (owner 2026-12-06: "premium by default"): after a new app passes its checks,
hatchd asks the phone for a self-test with 3 taps (pictures of its main screens) and gives
Claude one review turn: read the pictures and the icon preview, check them against "The
premium checklist" in miniapp-CLAUDE.md, fix the three most visible problems. Bounded: the
pass (pictures included) stops at `HATCH_REVIEW_MAX_MS` (default 150 s); a pass that runs out
of time or breaks the checks is dropped and the files go back to the pre-review version, so the
app is never worse than without it. The bar says "Polishing the details…", the sheet step
"Polished the details". `HATCH_REVIEW`: `new` (default), `all`, `off`. Measured added time:
research/premium/compare/index.html.

**The app's own icon glyph** (§6.1, DESIGN 8): every turn's checks also check `icon.svg` at
icon size (hatchd/src/glyph.mjs). Its problems go back to Claude with the other failures but
never block a change (soft, like type errors): until the glyph passes, the icon uses the
Material Symbol named in app.json.

**Checks before a change goes live** (every turn, after Claude finishes, before Done)
1. Bundle and smoke check (§6.2). The bundle is evaluated in an interpreter with no way out (QuickJS in WebAssembly, hatchd/src/smokeRun.mjs), never in hatchd itself.
2. In a child process (`hatchd --check-app <dir>`, so its memory is freed afterwards), one
   TypeScript program over the app does two checks:
   - (a) a strict typecheck against `sdk/kit.d.ts`, `sdk/hatch.d.ts` and the host's libraries;
   - (b) the UI-thread rule from `scripts/check-worklets.mjs` (shared code:
     `hatchd/src/worklets.mjs`): worklet code must not call a plain JS function, because that
     takes the whole Hatch process down.

   The phone has no node_modules, so TypeScript reads a **type pack**: one JSON file of every
   `.d.ts` it touches when checking a probe that imports every host module
   (`hatchd/types/build-pack.mjs`, built with the APK next to `hatchd.js`). Mac: 1823 files,
   9.5 MB, 1.6 MB gzipped (measured 2026-12-06). Time and memory on the S23 need measuring.
3. (c) Render: the phone's render report when the app is on screen or new (as before);
   otherwise a render-only self-test (below) when a client offers one.

Any failure goes back to the **same Claude session** as "The checks failed: … Fix them.", at most
**2 fix rounds** per turn (this replaces "auto-fix at most once"). The bar stays calm Working
("Checking it over…", then "Fixing a small problem…"), never red. After 2 rounds:
- a bundle, smoke, render or UI-thread failure puts the app back as it was (as before) and says so;
- type errors alone do not throw away a change that builds and renders: the change is kept and
  the chat records "N type problems left". (Rejected: blocking on type errors. A wrong line in
  a `.d.ts` would then block every change to an app.)

**Self-test: Claude sees and tries the app on its own**
- Native (`SelfTest.kt`): a private `VirtualDisplay` with the phone's real size and density,
  backed by an `ImageReader`, shows a `Presentation` that holds a React surface of the shared
  instance (`HatchMiniApp` with `selfTest: true`). Pictures come from the ImageReader. Taps are
  real `MotionEvent`s dispatched into that window. Nothing shows on the screen and no permission
  is needed: an app may always use its own private display.
- The app runs on a **scratch copy of its data**: its records are read from the real app
  and writes are kept in memory only; side effects (notifications, intents, launching apps, opening
  links, shell, sockets, Bluetooth, Nearby, `app.ask`) do nothing. Usage is not recorded.
  A test run never fails an app for what it leaves out (`app/src/runtime/testRun.ts`):
  subscriptions (`launcher.on`, `notifications.on`, ...) return a no-op unsubscribe; phone data
  (calendar, health, contacts, photos, notifications) answers with fixed sample data, never the
  real data (the pictures go to Claude); harmless launcher reads (apps, icons, battery, layout)
  go through; launcher actions and writes do nothing and resolve with a neutral value; only
  net, ble, nearby and share refuse, with a rejected promise ("Not used in a test run: ..."),
  never a synchronous throw. hatchd counts such refusals as left out, not as errors (also by
  their text, for older APKs), and tells Claude not to change code because of them.
- A turn cut off by a hatchd restart (killed, Hatch updated) ends at the next start: running
  turns are noted in `$HATCH_PRIVATE/turns-running.json` with the app's commit when they began;
  if a commit landed since, it stands, otherwise the half-written files are thrown away and the
  app rebuilt, as Stop does. hello carries `boot` and `ended`, so a bar still waiting shows Done
  (with Undo) or "Stopped. Your app is as it was."
- Targets are the tagged elements of point-at (§4.0) that can be pressed, at most 6, each tapped
  from a fresh mount. Result in `<id>/.hatch/selftest/`: JPEG pictures at half size (start, then
  one after each tap), errors and the log tail, `report.json`. Claude gets the picture paths in
  its prompt and reads them (the claude CLI reads image files).
- hatchd asks over the socket (`selfTest`) a client that offered `selfTest` in its hello: the
  host JS (forwards to native) or the nightly worker (native). Without one, the self-test is
  skipped and the turn says so to Claude.
- Rejected:
  - launching `MiniAppActivity` on the virtual display (activity launch rules on private
    displays, keyguard at night, Recents entries);
  - a JS renderer with stubs inside hatchd (no pictures, and stubs drift from the real kit);
  - the real screen while the phone is idle (the owner may pick it up);
  - MediaProjection (a consent dialog every time);
  - adb or UI Automator (needs a computer).

**Usage: what Hatch learns from each app** (local only)
- Recorded by the host with no work from the app: taps per element (source location from the
  jsxDev runtime plus a readable label), dead taps (a touch that runs no handler, with the
  tagged element under the finger), screen time (each kit `AppBar` title is a screen) and time in app, sessions
  and their length, quick exits (under 5 s with no tap), scroll depth (kit `Screen`), text input
  (count and length only, **never the text**), errors and slow handlers (over 100 ms).
- Stored on the phone in `<id>/.hatch/usage.json` (git-ignored, never shared, not in sends):
  per-day aggregates for 30 days, raw events for 24 hours, at most 200. Never recorded during
  a self-test.
- It leaves the phone only as a **digest of a few hundred tokens inside that app's own improve
  prompt to Claude**. The per-app setting says so.
- "What it can use" in the app's place shows "What Hatch learns from this app": the digest, a Clear button and the
  per-app switch.
- Where: the recorder is `app/src/runtime/usageCore.ts` (pure, unit-tested) and `usage.ts` (host
  glue; flushes every 30 s and at session end, merging into the file so a Clear elsewhere holds).
  The digest is `hatchd/src/usage.mjs`. Protocol: `learns`, `learnsClear`, `improveSet`,
  `improveSettings` (see hatchd/src/index.mjs).

**Overnight improvements**
- Android WorkManager (`modules/hatch-engine/.../Nightly.kt`): an hourly periodic job with the
  constraints charging, unmetered network and device idle; it acts only between 02:00 and 06:00
  and once per night. It runs as a foreground worker (a pass is longer than WorkManager's
  10 minutes), starts the engine, connects to hatchd with `caps.selfTest` (it runs the test runs
  itself through SelfTest.kt) and sends `{type:"nightly"}`.
- Each night hatchd picks **one app**: the most used in the last 7 days (sessions, then time)
  that the owner did not switch off, that was not improved in the last 3 days, and that is not
  `home` or from someone else. Apps with no use in 7 days are skipped.
- The turn: self-test before; a prompt with the usage digest, the pictures and errors, asking
  Claude to reason about what the owner is trying to do, and make **one** focused improvement
  (speed, look, ease of use, or a small, clearly wanted feature). It **must not delete data or
  change how stored data is shaped** (collection names and record fields,
  files). All checks must pass, then a self-test after.
- It lands as a normal history entry with Undo, marked "Overnight" (git trailer
  `Hatch-Auto: overnight`). Claude's last line, `SUMMARY: <what>: <why from usage>`, becomes the
  history message and the card line, e.g. "Bigger add button: you tap it 40 times a week".
- Morning: one quiet notification ("Better this morning", one line per app). Tapping it opens
  Hatch on that app's place, at last night's change. Keeping the change
  needs no action.

**A thing's past** (its place on the sheet, `app/src/sheet/place`, see 3.5; the same past for the owner's requests
and overnight changes)
- Every version is a picture of the whole app, side by side, the newest in the middle. Under it: one line of what
  changed, when, and what was asked for word for word, or why Hatch did it. The newest has Undo, an older one
  **Go back to here**; both are ordinary changes that can be undone themselves.
- "What you said" is the same past as words, from first to last. What was undone stays there, marked.
- What was said comes from hatchd's history (git), so a conversation that was forgotten or is older than the
  history has no line. What Hatch understood of a wish is not shown: hatchd does not say it.
- Pictures are half size, `.hatch/snaps/<commit>.jpg`. A version without one shows its icon. Bytes per picture go to
  the app log; storage per change needs measuring on the S23.
- **Take this out** (under one of the things said, while it is still in there) is not a revert: it runs a normal turn, "Remove this feature: <line>,
  introduced in <commit>. Keep everything else as it is.", with Undo like any change. Go back to
  here stays as it was.
- Settings: "Improve my apps overnight" (Hatch's settings, launcher API
  `miniApps.improveOvernight`) and "Let Hatch improve this app" (in the app's place), both on
  by default. Off for an app also stops recording its usage.
- Claude reports its usage limit: stop for the night.
- `autoApply` (in `/sdcard/Hatch/improve.json`, default true) decides whether a change lands at
  once. False ("propose, then approve in the morning") is not built yet: the code keeps the
  finished change in one place (`Engine.#landImprovement`) so a proposal store can be added there.
- Try it now (testing): `adb shell am broadcast -a dev.hatch.IMPROVE_NOW -n dev.hatch/dev.hatch.engine.NightlyReceiver`
  runs the pass at once, without the constraints or the time window.

### 4.5 The journal

One file says what Hatch did and how it ended: `/sdcard/Hatch/logs/journal.jsonl`
(hatchd/src/journal.mjs; the phone's side writes to it through Journal.kt). One line for every
turn, Hatch update, merge, sent or received app, rule run, Go back, removal and engine start.

- It ends as `done`, `answered`, `same`, `waiting`, `stopped` or `failed`. A `waiting` or `failed`
  line always has a `code` (to count) and a `reason` (to read), and so does every `error` the
  engine sends. The tests throw when one is missing.
- A turn's line says where its time went. One phase runs at a time, so the phases add up to the
  total: queue, prepare, start, claude, asking, checks, reload, fix, review, commit, calm.
  `asking` and `calm` are the person's time, not work: a question, Android's installer, and a
  build that is ready while they are in the middle of something.
- A build still waiting for a calm moment when its turn ends is named in `held`. When it comes
  in, a line of its own says so: kind `shown`, the turn's id, `waitedMs`.
- A change to an ordinary Android app has a line like any turn (`app` is `android:<package>`).
- It never holds what the person asked, what Claude said, or who an app was shared with.
- Past 512 KB the oldest half goes. `bun scripts/journal.mjs journal.jsonl` sums it up.

---

## 5. The first minute: say what you want, and watch it appear

There is no tour and no list of permissions (owner 2026-12). A new person says what they want, and
only what stands between them and that comes first (`app/src/onboarding/`, `flow.ts` unit tested).

**Before the first result, in this order:**

1. **What do you want on your phone?** Type it, say it (the microphone), or tap one of three ideas. The
   microphone is asked for on its first press. First, because it costs nothing and everything after it
   has a reason. The download of Claude's tools starts at the same moment.
2. **Keep it on this phone.** The folder (all files access). Needed: apps, their data and Changes live
   in `/sdcard/Hatch`. Hatch comes back by itself when the switch goes on.
3. **Sign in with Claude.** Needed: Claude makes it. Tapped before the engine is ready, the sign-in
   opens as soon as it is. "No Claude plan? Look around first." says what works without one and leads on.

It is one sheet over the phone's own wallpaper (`StartSheet.tsx`): the steps change on it, and what was asked for
stays in sight with Change. The field at its foot always takes words. Android draws the wallpaper behind the
window without a permission; glass needs to read it, which comes with the folder. So the sheet is solid first, in
the tone the glass will have, and clears to glass once the folder is allowed. Words typed and not said yet are
kept too (`hatch.draft.v1`).

Then home, with the wish being made in the bar. What is already done is not shown. The words are kept
from the moment they are said and sent once, under an id of their own (`wishKeeper.ts`): killed, offline
or restarted, nothing is said twice and nothing is made twice.

- **Look around first** needs only the folder. Home then works as a launcher; the first ask in the
  bar brings the sign-in.
- **A link from a friend** tapped before Hatch is set up needs only the folder, then opens.
- **Waiting shows real numbers** ("48 of 142 MB") or no number. Offline and a broken download go on by
  themselves; too little space says how much is needed and opens Android's storage page.
- **Restore** (a backup) stands beside Look around first.
- **Home never waits for the engine.** Home and the built-in apps are in the APK ready built;
  `DefaultApps.install` puts them in place, one window at a time, and finishes a copy that was cut
  short (`app/src/home/firstBundle.ts`).
- **Termux** screens appear only when the engine falls back to Termux, before the sign-in.
- **Hatch's own fixed look** (`ThemeProvider fixed`): this runs before home can be trusted.

**Everything else is asked once, on home, when it matters** (`asks.ts`, one question a visit, never
over a bar that is saying something; a No is for good):

| What | When |
|---|---|
| Notifications | the first time something is being made |
| Home screen | after the first app of the person's own |
| Rescue button | once Hatch is the home screen |
| Run with the screen off | with the first automation that is on |
| Update itself | when an update waits for it |
| Microphone | the first hold of the bar |
| Notification access, nearby, camera, places, contacts, calendar | by the app or automation that uses it |

**What Hatch may do** (Settings on home, and the rescue; `hatch.launcher.system.showSetup()`) lists all of
them with one line of why, the sign-in and Google's backup, and turns each on. It is drawn by the host,
so it works when home does not.

**Nobody goes through it twice.** The first run shows only without the onboarded flag and without apps of
the person's own; someone who updates goes straight home, and questions they answered in the old
list are not asked again.

---

## 6. Mini-app model

### 6.1 Folder

`/sdcard/Hatch/apps/<id>/`:
```
app.json        { id, name, icon, color, entry: "index.tsx", bar: "auto", background: false,
                  origin: "local"|"received", from?: "Sam", health?: ["steps", ...] }
index.tsx       default-exports the root component
icon.svg        the icon's glyph, drawn by Claude (24 x 24 filled shapes; DESIGN 8)
*.tsx / *.ts    anything else
NOTES.md        Claude's memory for this app
package.json    only if the app uses pure-JS npm packages
dist/app.js     built bundle (git-ignored)
.hatch/         session id, chat log, grants, glyph.json + icon.png (checked glyph, preview) (git-ignored)
```

Hatch generates the icon (DESIGN 8): a round lens in `color`, with the app's own glyph from `icon.svg` once hatchd has checked it at icon size, else the Material Symbol named by `icon`, else the first letter. All-files access (`MANAGE_EXTERNAL_STORAGE`) lets Hatch read the folder directly.

### 6.2 Bundling (in hatchd)

**How a bundle is built**
- **esbuild** bundles `index.tsx` into `dist/app.js`, as a CommonJS function body.
- These are **external**, and supplied by the host at load time:
  - `react` and `react-native`;
  - `react-native-paper`, `react-native-reanimated`, `react-native-gesture-handler`, `@shopify/react-native-skia`, `react-native-svg`, `react-native-safe-area-context`, `@react-navigation/*`;
  - the `expo-*` modules from §2;
  - `expo-gl`, `@hatch/kit` and `hatch`.
- Pure-JS npm packages that a mini-app installs (`npm i` in its folder) are bundled in.

**Reanimated worklets**
- Worklets need a Babel transform. Run `@babel/core` with the worklets plugin only on files that use worklets or Reanimated hooks, either after esbuild resolves imports or as an esbuild plugin.
- Verify in step A1 that worklets compiled this way run when the bundle is loaded at runtime with the host's Reanimated version.
- If they don't, ban custom worklets in mini-apps, and make sure the kit has enough prebuilt animated components that nobody misses them.

**Reloading**
- While an app is open, hatchd rebundles it when a file in its folder changes by hand. While any turn runs it waits: the turn's checks build.
- **One change on screen per request.** A build is written (and so shown) only after the smoke check, the typecheck, the UI-thread rule, rules.json and handles pass; a fix round's build replaces nothing until it passes. Between two edits code can build and still be half a change, so nothing is shown mid-turn, with two exceptions:
  - A new app opens with its first build that passes the smoke check, the types and the UI-thread rule, and fills in after each step of Claude's that passes them too.
  - Claude writes its `SUMMARY:` line just before its last edits. When that message is over, every check runs and the change comes on screen while Claude still writes its reply. Nothing says Done until the turn ends; if Claude edits again it is checked and shown again; Stop puts it back.
- **Knobs** (`hatchd/src/knobs.mjs`, sdk/miniapp-CLAUDE.md "Knobs", design/INSTANT.md). An app names the values a person may turn in `knobs.json`: a number, a switch, a choice, a colour or a text, with its limits. Words that plainly fit exactly one knob of the open app, home or the shared look change it on the phone without Claude: the build passes the smoke check and has to show, then it is one change in history with Undo. Anything else, a value that does not show, and every app from someone else go to Claude.
- **What Claude is given** (`hatchd/src/known.mjs`). The files of a small own app, its notes and the person's preferences go in front of the first request of a conversation; after that only files that changed without Claude. An app from someone else: never, Claude reads it as before.
- Type errors alone are shown once no fix round is left. What only shows when the app draws (an error while rendering) is still found on screen, and goes back as below.
- **The person keeps their place** (`hatchd/bundler/keepPlace.mjs`, `packages/kit/src/keep.tsx`, no work for the app). The bundler names every component, state, ref, memo, effect and top-level value, with a hash of the code behind it; the host keeps what did not change and puts the new code beneath it. Scroll, typed words, the keyboard, screens gone through, dialogs, running timers and sounds stay.
  - A state the person never touched takes a new start value; a touched one stays if it is still the same kind of value; a renamed one is found by how it is used; anything else starts new.
  - An effect whose code changed is stopped and run again; one that did not change is left running.
  - A component that cannot update in place (a library hook was added, or it moved in the layout) is built new and takes over what the old one held.
  - It is all in memory, per open app; nothing goes to disk, to another app, or from an own app to a received one.
- **At a calm moment** (`app/src/runtime/versions.ts`, `packages/kit/src/busy.ts`). Nothing comes in under a finger, a moving list, typing (2 s after the last letter) or an open kit dialog. Someone watching sees it at once. After 1.5 s of waiting the bar says "Your change is ready" with Show; leaving the app brings it in too. hatchd is told (`rendered` with `held`) and tries that build off screen.
- **When it breaks:** within 1 s of coming in, the new version starts once from the beginning; if it breaks again hatchd hears it and the last good version comes back with what the person had.
- **One request, several parts:** each is built and checked in turn, and none is shown until all of them passed (engine.mjs `#checkTogether`). Then they come in one after the other; one that does not open keeps the next from being shown. Stop, a No or a failure puts every file back; a part that was never shown anew is not started again.
- The same code again (a rebuild, a changed .json) changes nothing on screen. `hatch.app.reload()` and Try again start the app from the beginning.
- A bundle with a syntax or bundling error never replaces a working one. The old bundle keeps running, and the bar shows the error state.

### 6.3 `@hatch/kit`: native-feeling by default

The fixed component kit, compiled into the host. **Mini-apps build from it**, and only drop down to raw React Native for custom drawing. It's themed from the wallpaper (Material You), the `design/` tokens and the `theme.json` overrides, and handles light and dark automatically.

- **Structure:** `Screen` (insets, the Hatch bar inset, scrolling), `AppBar`, `Tabs`, `Stack` navigation, `Sheet`, `Dialog`.
- **Content:** `List` / `ListItem`, `Card`, `Section`, `EmptyState`, `Avatar`, `Chip`, `Badge`, `Divider`.
- **Input:** `Button` (filled / tonal / text), `FAB`, `TextField`, `NumberField`, `Switch`, `Slider`, `SegmentedButtons`, `DateTime` pickers, `Search`.
- **Feedback:** `Toast`, `Progress`, `Skeleton`.
- **Motion and drawing:** `Animated*` presets, `Wave` (the Hatch wave), and Skia `Canvas` helpers for charts and meters.
- **Hooks:** `useTheme()`, `useData()`, `useList()`, `useTotals()`, `useGroups()` (records, §6.6), `useHaptics()`, `useHatchBarInset()`, `useNearby()`, `useBle()`.
- **Launcher components** (used by `home`, available to any app): `AppIcon`, `AppGrid`, `Dock`, `Folder`, `Drawer`, `WidgetSlot` (wraps `<HatchWidget>`), `NotificationDot`.
- Every kit component is tagged for point-at mode (§4.0).

Document it all in `sdk/KIT.md`, with one short example per component. Ship TypeScript types (`sdk/kit.d.ts`, `sdk/hatch.d.ts`) so Claude writes correct code the first time.

### 6.4 Running: one shared runtime for your apps, separate ones for strangers

Decided: **local apps share one React Native instance; received apps and `home` each get their own.**

- **Shared instance for local apps:** all mini-apps built on this phone run in one React host. Each one renders as its own surface, in its own Activity and task (`documentLaunchMode`), so it still shows up in Recents with its own name and icon. (One UI Recents shows the name but always Hatch's icon: One UI Home ignores TaskDescription icons. Stock Android shows both.) Memory stays low no matter how many apps are open.
- **Separate instance for `home`:** the home screen gets its own instance in the HOME activity, never torn down while Hatch is the default home app. A misbehaving mini-app then can't take the launcher down with it, and safe mode (§3.3) only has to watch one instance.
- **Separate instance for each received app:** apps from other people each get their own instance. That's what makes the sandbox (§13) unfakeable: the native grants check is keyed to the instance, and a received app can't reach the shared runtime's objects.
- **Crash isolation in the shared instance:**
  - Every app's root is wrapped in its own error boundary.
  - A global JS error handler works out which app caused an uncaught error (via the bundle's module scope and a per-app tag on timers and event callbacks), and closes just that app with the friendly Undo / Fix it screen.
  - If the shared instance itself dies, it restarts and reopens whichever app was on screen.
- **Loading:** the host runtime (Hermes bytecode from the APK) loads once per instance. Each app's `dist/app.js` is then evaluated into it.
  - Verify the cleanest way to do this on the chosen React Native version.
  - The fallback that always works: host JS reads the bundle text through a native call, then evaluates it with `new Function("require","module","exports", code)`, using a `require` that maps to the host's modules. Each app gets its own module scope this way. Hermes supports this.
- **Reloading one app** re-evaluates only that app's bundle, under the screen that is showing (6.2 Reloading); other apps keep running.
- **Speed:** the shared instance stays warm, so opening a local app is just "evaluate bundle + render". The target is under 500 ms from tap to first render on the S23. Prepare one spare for received apps while Hatch is visible. Release the unused spare when Android asks for memory back while Hatch is hidden.
- **Memory short:** Android's signals decide (`MemoryCare.kt`: `onTrimMemory`, and `lowMemory` asked when a Hatch window comes to the front). The oldest hidden local apps then give their screen back: views and pictures go, the code and every state stay, and the app is drawn again where the person was (`runtime/putAway.ts`, kit `keep.tsx` rest and wake). Never one hidden under a minute, typed in, with a dialog, a timer, a change asked or running, or with code that may play, record, connect, transfer or read files; when that cannot be told it stays. The last app the person left stays too, unless Android is about to end Hatch. 30 s after Hatch is hidden every instance collects its garbage.
- **Memory:** measure the real cost per instance on the S23 during A1 and record it in `PROGRESS.md`.
- **Logs:** `console.*` output and errors are tagged per app and go to `/sdcard/Hatch/logs/<id>.log` (the last 500 lines). Claude reads this during auto-fix.

### 6.5 Sharing

One package, one transport, one update path for every app that travels between phones: apps
shared by link, and group apps (6.10). (Owner 2026-12-08: "just an intent and it fetches over
p2p"; updates travel too; no second path.) Code: `packages/bare/src/shares.js` (Bare, in the
groups process) and `SharedApps.kt` (native).

- **The package:** the app folder as a `.hatch` zip (source, app.json, built `dist/`; never
  `.hatch/`, `node_modules/`, `.git`). Version = hash of `dist/`. Every receiver runs the same
  checks: safe paths, at most 64 MB unpacked and 2000 files, app.json with a valid id, a built
  bundle. Apps from other people install **locked** (§13).
- **Share (the default, a link):**
  1. Hatch packs the app and the groups engine serves it from this phone. One direct link per
     app, kept until Stop sharing: `https://hatch.mempoolsurfer.com/a/<id>#<payload>`. `<id>` is the first 16 hex of the share's
     discovery key; the payload (the share's Hypercore key, a 32-byte secret, the app's name, colour and
     icon.svg up to 700 characters, the sender's name, device key and signature) is only in the
     fragment, never sent to the website. A group invite (6.10) is the same kind of link.
  2. The Android share sheet opens with plain text: "Jorik shared Tip Splitter with you: <link>",
     so it works in WhatsApp, Signal, SMS, anything.
  3. On a phone with Hatch the link is an App Link; ShareLinkActivity reads it and home asks (`Invites.kt`, `sheet/invite`): "Jorik shared Tip
     Splitter", Try it / Not now. The sender is named only when the device that signed the link is
     in a group on this phone, with the name it has there. Otherwise: "Someone shared Tip
     Splitter" with "The link says it's from Jorik. Hatch can't check that.", and the app has no
     "From" name. Try it fetches the app from the sender's phone with a progress line, checks it,
     installs it locked and opens it with **Keep it** in a row under the app (MiniAppActivity;
     the app is laid out above it, and has the whole window while the keyboard is up). Until then it is not on the home screen and does not follow the link (`trial` in
     received.json, written only natively); after a day it goes with all it kept
     (`AppStores.forget`). The same link again opens the app
     it brought. If the sender's phone cannot be reached within 45 s: "Jorik's phone isn't
     reachable right now. Ask them to open Hatch, or to send the app as a file.", with Try again.
     Without Hatch, the `/a/` page draws name, icon and sender from the fragment. A link tapped
     before Hatch has its folder waits (WaitingLink): first run asks for the folder only, then
     Grid.tsx opens it over home.
  4. **Updates follow the link.** The receiver follows the share while its engine runs. After
     each change on the sender's phone the same link serves the new version, and the receiver's
     copy is replaced: "Jorik changed Tip Splitter" with Undo (keeps the old code, skips that
     version). A receiver who asks to change it ("Change it" in its menu, or the bar inside it) is
     asked first: with their yes it is their own copy, unlocked (§13), and stops following. So does one who
     picks **Stop updates** in the app's menu. app.json keeps
     `"share": {id, version, code, skip, forked, stopped}`.
  5. **Lifetime: until Stop sharing** (owner 2026-12-08: "something smart and reasonable"). A
     link is like a sent file: it stays valid. The app's long-press menu has **Shared links**
     while the app has one: "Shared since 8 Dec 2026", **Stop sharing**. Stop drops the secret,
     appends a sealed "stopped" header and clears every version: nobody new can add the app
     ("They stopped sharing this app."). Followers read the header, stop following and keep
     their copy; its menu says **No longer updated**. The stopped core answers for 30 days (so
     followers who were offline learn it), then goes. Sharing again makes a new link. Followers
     are not counted (the sender does not know who has the app).
  - **Security model.** What a link gives: the app's code and its later versions, nothing else
    (no group data, no access to the sender's phone). The link is the capability: anyone it is
    forwarded to can add the app, so the link is shown as text to send to people, and Stop
    sharing ends it. Authenticity: receivers open the core by the key in the link, so Hypercore
    accepts only blocks signed by the sender's core key (a copy of the secret cannot write a
    version; tested). The `<id>` must match the key (`BAD_LINK`). Every package is checked and
    installed locked (§13), and an update can never unlock it. Names in a link are claims (see 3).
  - **Transport:** one Hypercore per shared app in the engine's store. Each version is appended
    in one batch: the zip sealed with a key derived from the secret (secretbox), cut into 64 KB
    blocks, then a sealed header (version, size, sha256, names). Versions older than the previous
    one are cleared. The core key alone, the discovery topic, or `/a/<id>` read nothing: the
    secret is required. The sender serves (Hyperswarm server); receivers are clients and keep
    only the latest version.
  - **When it works:** while the sender's groups engine runs: Hatch on screen and 2 minutes after,
    plus the catch-up job (6.10, about every 30 minutes for a minute). There is no always-on
    copy: a link to a phone that is off does not fetch.
  - Apps cannot share or fetch links: only Hatch's own calls (packages/bare/src/main.js). No new
    Android permissions.
- **Share as file:** the same zip, saved as a `.hatch` file and sent through the Android share
  sheet. Opening it in Hatch on another phone imports it (locked, no updates). It is the way
  when the sender's phone will be off, and the share sheet's Quick Share covers a phone next to
  you with no internet. (Send to nearby phone, Hatch's own Nearby sheet, was removed 2026-12-08:
  Quick Share does the same with no Hatch code.)
- **Sharing the home screen (malleability rule, 2026-12-06):** home (with its `ui.json`, so the bar and sheets look come along) is sent the same two ways (a link or a file), from Hatch's settings. A home from a link is not followed: each new home is the owner's choice. It includes `layout.json`, which lists the sender's apps. The receiver is never switched silently:
  1. A link from someone in none of the receiver's groups brings only `ui.json` and, if chosen, `layout.json`: never code (`lookOnly`). Otherwise Hatch asks "Sam sent you their home screen. Try it?" with **Try it** (keeps your layout), **Use their layout too**, or **Not now**, and says plainly that a home screen can open your apps like your own.
  2. On yes, the package is checked like any received app (safe paths, size, app.json, a built bundle), staged in `/sdcard/Hatch/.incoming/home/`, and home's saved permission answers are cleared, because they were given to the old code.
  3. hatchd replaces home's code with theirs (their `layout.json` only if chosen; `.hatch/` and the owner's data never), and commits "Use Sam's home screen": one card in home's Changes, and Go back puts the old home back. If the new home fails, safe mode (§3.3) offers Undo.
  The received home runs as home (trusted), not locked: choosing it is the same decision as unlocking an app, and the words say so.

### 6.6 The one data layer (owner decision 2026-12-08)

Every app keeps its data as **records** in one store per phone, in one of two kinds of
**scope**: the owner's **personal** scope (synced to their own devices) or a **group** (synced
to its members, §6.10). One API for both; apps never write merge logic.

**One store, one process.** The phone has one Corestore, opened only by the long-lived Bare
data engine (`packages/bare`, `groups` mode, started by `GroupsEngine.kt`; files in
`files/hatch/groups`, private, not in Auto Backup). Corestore takes a file lock, so nothing
else may open it: rules, the kit and Hatch's own screens all call the engine. Rules due at the
same wake share one engine start (the process stays up; when it is on the network: §6.10).
The owner's own data answers first at a start; groups and share links open after it, and a
call waits only for the group it is about. One that cannot be opened is reported, no more. On start the engine deletes old RocksDB `LOG.old.*` files, keeping
the newest 3 per folder.

**Scopes.** Each scope is one encrypted Autobase with a Hyperbee view.
- Personal: writers are the owner's devices. Each app's records sit under its app id
  (namespace), so an app reaches only its own unless the owner allowed another app's (§6.7).
- Group: one Autobase per group; an app can have many groups. A group's records have no
  namespace: the group belongs to one app.

**Records.** `{v, at, by}` under `r/<ns>/<collection>/<id>`: your fields, `at` (when it
happened, ms; default now) and `by` (the device that last put it). Ops: `put` (whole record),
`update` (field merge, `null` deletes a field), `del`. The view applies them deterministically
on every device. **Last writer wins per record**, so apps keep many small records (one message,
one item, one vote) and choose ids when two writes must become one record. At most 64 KB per
record. Collection names: `^[A-Za-z][A-Za-z0-9_.-]{0,47}$`; ids `^[A-Za-z0-9_-]{1,64}$`.

**Reads never scan.** `records` returns a page (1 to 500, `next` cursor) by `newest` /
`oldest` (a time index `t/<ns>/<c>/<at>/<id>` kept in the view) or `id` (with `prefix`).
**Aggregates**: the view keeps `count` and the sum of every number field per collection,
updated in apply, so a stored total costs one get (measured 0.08 ms on the Mac, loaded);
`since` / `until` / `where` walk the time index for that window only (cap 5000 records,
`capped` when cut). `catalog` lists collections with field types and counts (Hatch only).

**Blobs.** Files go on Hyperblobs, one core per scope and namespace, encrypted with a key
derived from the scope's key. A record keeps the reference `{hatchFile, scope, core, blob,
size, name, type}`; `fileGet` downloads from whoever has it. Up to 64 MB a file.

**High-frequency state stays out.** An Autobase op per tap is fine; one per animation frame,
drag or sensor sample is not (every op is signed, replicated and kept). Apps keep that in
`useState` and write the result as one record.

**The kit API** (`packages/kit/src/records.ts`, `dataHooks.tsx`; `sdk/kit.d.ts`)
- `useData()` / `useData(groupId)` (and `hatch.data()` / `hatch.data(groupId)` outside React):
  `add`, `put`, `update`, `del`, `get`, `page`, `totals`, `files.add`, `files.uri`.
- `useList(c, {limit, order, prefix, group?})` (live, cached, paginated: `items`, `ready`,
  `hasMore`, `loadMore`), `useRecord(c, id)`, `useTotals(c, {since, until, where})`.
- Groups: `useGroups()` (`groups`, `create`, `invite`, `join`, `leave`, `remove`, `rename`,
  `members`), `useGroup(id)` (`info`, `status`), and `<GroupSwitch>`, `<InviteButton>`.
- `useOpenTarget()` (below).

**The JS cache.** One cache per app, scope, namespace and collection, in each React instance.
Writes apply optimistically: they show in every watched list at once and are replaced by the
engine's answer (or taken back, and the call rejects). The engine's `change` events
(`{scope, ns, collection}`, from this device or another) reload the watched windows, totals
and records of that collection, debounced. Measured in `packages/kit/test/records.test.ts`
(fake engine, so kit overhead only): a write is visible in the list 0.02 to 0.04 ms (median)
after the call. The engine path is in `packages/bare/test/data.test.js`: put until readable
7 to 17 ms median on a loaded Mac (phone: needs measuring).

**Calls and who may make them** (`packages/bare/src/route.js`). Frames carry `as` (the calling
app, set natively from its React instance; an app from someone else always uses its own id)
and `ns`. Apps reach their own namespace and their own groups. Hatch (no `as`) reaches
everything, including devices and share links. Native (`HatchBareModule.engineCall`) checks
`ns` against the owner's data grants before sending.

**Intents: Hatch opens an app for something.** app.json `"handles"`:
`{"invite": true, "open": ["messages"], "share": ["text/plain", "image/*"]}`.
- `invite`: Invites.kt opens the app on the group it joined.
- `open`: a tap on the app's notification (`hatch.device.notify({..., open: {group?, collection,
  id}})`) opens it on that record (home's instance listens for taps).
- `share`: Android "share to" (ShareToActivity) lists the apps that take the type; files are
  copied into Hatch's cache first.
The app gets `{group?, collection?, id?, share?, at}` from `useOpenTarget()` /
`hatch.app.onOpen`, at launch (`open` launch prop) and when already open (`onOpenTarget`).
Targets name a scope and a record, never a screen. hatchd's checks (`hatchd/src/handles.mjs`)
re-validate the declarations on every change: the shape, `"invite": true` for apps that make
invite links, and code that reads the target.

**Self-tests** (SPEC 4.4) read the real app's records and keep their writes in memory.

**The one-time import** (owner 2026-12-08: never wipe Hatch data; `packages/bare/src/legacy.js`).
On the first engine start after the update (`--legacy files/hatch`), what apps saved with the
old APIs becomes records in each app's personal namespace; `groups/imported.json` marks it done
and keeps the report. The old files stay where they were (a later release can remove them).
- `data/<name>.jsonl` (hatch.data): collection `<name>` in the owner app's namespace, same ids
  and `at`; the newest line wins, deletes stay deleted. Re-homing: when the owner line names a
  widget host (`home`) or nobody, the collection goes to the app that wrote most of its version
  lines (each has `app`); with no such app it stays with the owner (no owner: skipped).
- Every run puts a record only when its id is not there yet. The marker has `v: 2`; a phone with
  a v1 marker (imported before re-homing) gets a top-up on its next start: only the re-homed
  hatch.data collections (never store/shared), merged into the report (`rehomed`); the v1 copy
  under `home` stays but is no longer reported as imported.
- The outcome (app ids, collection names, counts; never values) goes to logcat under the tag
  `HatchImport` on every engine start (`adb logcat -d -s HatchImport`).
- `store/<app>.json` (useStore, hatch.store): collection `store`, id = key, `{key, value}`.
- `shared/<app>.log` (Yjs): `useShared` keys in `shared` (`{key, value}`), `useSharedList` items
  (and `useShared` arrays too big for one record) in `lists` (id `<key>-<index>`,
  `{list, index, value}`), `useSharedText` in `texts` (`{key, text}`), other roots in `doc`.
  `at` is the file's last change (Yjs keeps no times). A value too big for one record (64 KB)
  that is not a list goes in a JSON file (Hyperblobs); its record keeps the key and `file`.
- Old groups (`groups/groups.json`, namespace `g-`): reopened as group scopes with the same keys,
  members, invites and app link (`legacy: true`, files from the old files core). The first member
  on the new Hatch appends an `upgrade` op; applying it moves the old `c/<c>/<id>` records to the
  new layout and gives file references their scope. `patch` is kept as another name for `update`
  for phones still on the old Hatch.
- The engine's catalog marks imported collections (`old`), and the after-update fix turn tells
  Claude, per app, which they are and their fields (`hatchd/src/data.mjs` importedContext).
- Yjs is in the Bare bundle only for this; lib0's `node:crypto` maps to `src/node-crypto.js`
  (`bare-pack --imports` in pack-android.sh).

### 6.7 The owner's devices, and other apps' records (owner decisions 2026-12-06, 2026-12-08)

**Own devices.** Hatch's settings, My phones: *Add a device* shows a one-time code (10 minutes)
and its QR code; *Join my other device* takes the code pasted on the other device. Blind
pairing, as for group invites. The joining device switches to the owner's personal scope and
copies its own records (and files) into it, so both end with the union. *Take out* moves the
personal scope to new keys the removed device does not get (it keeps what it had). Scanning the
QR code from the joining device is not built (paste only).

**Another app's records** (to be replaced by `uses` and `connect.json`, design/DEPENDENCIES.md).
`useList(c, {app})`, `hatch.data({app})` read another app's personal namespace. The owner is
asked once ("{name} wants to use your {owner} data. Allow?", Always / Allow once / No; answers
in `files/hatch/data/_grants.json`). Home and the owner's own apps do not ask each other. An
app from someone else first needs the `data` capability. The path is isolated in one place
(`ctxFor` in `records.ts`, `HatchDataModule.mayUse`) so it can be swapped.

**Claude's view.** The host sends hatchd each app's collections and field types (`catalog`,
never values or counts); hatchd adds them to every turn's prompt so Claude reuses them.

**Rules** read and write records through the engine: a `data` state asks `totals` (the rule's
app, or `app`), a `write` step puts a record as the rule's app, and a `data` trigger fires on
the engine's change events for that collection (only while the engine runs).

**Rejected**
- One process per scope: Corestore's lock makes a second process fail, and each start costs
  about 0.9 s on the phone (measured).
- Yjs for app state (the old `useShared`): one document per app had no paging and no
  aggregates, and merged a whole JSON value per key.
- expo-sqlite next to the engine: two stores with two sync paths.

### 6.8 Actions: use an app from the bar without opening it (owner decision 2026-12-06)

The owner says "add a glass" in the bar anywhere; Hatch runs the water app's action without opening it and shows the drawn check with "6 glasses today", and Undo.

**Decisions**
- **Declared** in `app.json` `actions: [{id, title, phrases, params?}]` (phrases may hold `{param}` slots: "add {count} glasses"), **implemented** as `export const actions = { addGlass: async (params) => '6 glasses today' }` in `index.tsx`. A result is a string or `{text, undo}`. hatchd checks after every turn that each declared action is exported, so changes keep them working.
- **Routing in hatchd:** an exact match of an app's declared phrases runs the action, everywhere (microseconds). Everything else goes to the agent (§4.0, owner 2026-12-07: no classification call); it may run an action from the app's code or answer from it.
- **Running:** hatchd sends `action` to the window that asked. Its host evaluates the app's bundle without mounting it (cached per build), calls the function with a 5 s limit, and the bar shows a short Working, then Done with the result line and Undo for 10 s when the action returns one. Nothing is committed to git: actions change data, not the app.
- **Without the UI:** hatchd's `runAction(appId, action, params)` (also the `runAction` message) asks one connected Hatch window, home first, to run it and resolves with the result. Rules (6.9) build on this.
- Received apps' actions are not offered: they would run in the trusted instance.

**Rejected**
- Running actions inside hatchd: it has no React Native and cannot reach the data (Hatch's private storage).
- A Claude call for every request inside an app: it would add seconds to every change.
- Mounting the app off screen to run an action: slower, and it runs the app's effects.

### 6.9 Rules: Tasker for every app (owner decisions 2026-12-06, rebuilt 2026-12-07)

"Like Tasker: schedule anything to happen when any conditions are true. A general thing with
access to almost everything. Every app can subscribe to triggers, in the background or only
while it is open. Hatch ships a default app to manage them, and that app is not sacred.
While keeping security." The 2026-12-06 automations (one central list made by Haiku) are
replaced by this; their items are moved over (Migration below).

**One model.** A **rule** is *when* an **event** happens, *if* some **states** are true, *do*
some **steps**. Events happen at an instant (21:00, joined Wi-Fi, a notification came);
states are true for a while (on Wi-Fi, charging, at the gym, between 22:00 and 07:00).
Most kinds come as a pair: an event when it starts or stops, a state while it lasts.

```json
{ "id": "waterNudge", "name": "Water nudge",
  "when": { "type": "time", "at": "21:00" },
  "if": [ { "type": "data", "collection": "glasses", "since": "today", "measure": "count", "op": "<", "value": 6 } ],
  "do": [ { "type": "notify", "body": "Time for water", "buttons": [ { "label": "Add a glass", "action": "addGlass" } ] } ] }
```

- **Events (`when`):** `time` (at, days), `once` (date and time), `interval` (15 minutes or
  more), `sun` (sunrise or sunset, offset, days), `place` (arrive or leave a saved place, or
  a kind of place with `kind`: pharmacy, supermarket, gym, station, cafe..., see "Kinds of places"),
  `wifi` (connect or disconnect, any network or one name), `bluetooth` (a device connects or
  disconnects), `charging` (starts or stops), `battery` (falls below a level), `screen` (on,
  off, unlock), `headphones` (plugged in or out, wired or Bluetooth), `appOpened` (an app
  opened: from anywhere with usage access, else only from Hatch), `notification` (from one app, optional words; `match`, a regular
  expression whose first group is a number compared with `number`: "2 min away" with
  `{"match": "(\\d+)\\s*min", "number": {"op": "<=", "value": 2}}`; posted and updated
  notifications both count, ongoing ones too, and one notification fires once while it is
  showing unless `every`), `calendar` (an event
  starts or ends, optionally minutes before), `media` (a new screenshot or camera photo:
  `{path}` is a private copy Claude can read, `{uri}` the picture), `data` (a record added to a collection),
  `event` (an app emitted it), `manual` (only when run by hand).
- **States (`if`, all must hold):** `time` (between two times, across midnight), `day`,
  `place` (at or away), `wifi`, `bluetooth`, `charging`, `battery` (compared with a level),
  `screen`, `dnd`, `headphones`, `data` (a count or sum of a collection's records since a
  point in time, compared with a number).
- **Steps (`do`, at most 8):** `action` (an app's declared action, SPEC 6.8; the rule's own
  app unless it names another), `notify` (title = the rule's name unless set; up to 2
  buttons that run actions; tap opens an app; every rule notification also has **Stop
  this**, which switches the rule off), `write` (a record, as the rule's app), `open` (a
  notification that opens a mini-app or another Android app: Android does not let a
  background app start a screen), `speak` (text to speech, optional media volume, put back
  after), `play` (a song, artist or playlist by name, or a link, in the owner's music app at
  an optional media volume; see "play is ok only when it played" below),
  `dnd`, `ringer`, `volume`,
  `torch`, `timer` and `alarm` (the clock app's intents: started directly while Hatch is on
  screen, otherwise a notification to tap), `emit` (an event of the rule's app), `claude` (a
  background Claude task, limits below; with `answer` it only reads and answers values for
  the later steps; with `"with": ["notifications"]` it also gets the last day's notifications).
- Text in steps may use `{result}` (the last action's answer) and the event's values:
  `{title}` `{text}` (notification), `{level}`, `{ssid}`, `{device}`, `{place}`, `{event}`
  (calendar title), `{package}`, and an emitted event's top-level fields.
- `cooldown` (minutes, default 1 for anything that is not a time) stops flapping triggers
  (Wi-Fi reconnects) from firing twice.

**Where rules live: in the apps.** Every rule belongs to one app. Three ways to have one:
1. **In the app's code** (background rules): `<app>/rules.json`, `{"rules": [...]}`, next to
   app.json. Claude writes it when it changes the app; handlers are the app's `export const
   actions` (an action step's function also gets the event: `actions.x(params, {event,
   rule})`). After every turn's checks hatchd validates it (errors go to the fix rounds like
   any check), and after every change to the apps folder (a turn, Undo, Go back, a removal,
   a Hatch update) it compiles every app's rules into one registry in Hatch's private
   storage (`files/hatch/rules/code.json`) and tells Android (`@@hatch:automations`). So
   rules survive edits, leave with their app when it is removed, and come back with Undo.
   Built-in app updates never touch `rules.json` (it is the owner's data, like layout.json).
2. **Made by the app at runtime** (`hatch.automations.set(rule)`): an alarm-clock app sets
   alarms the owner picks in its screen, with no Claude turn. Stored natively per app
   (`files/hatch/rules/runtime/<app>.json`), validated by the host first.
3. **Said in the bar**: "every morning at 8 tell me today's agenda". Since 2026-12-07 (owner:
   "just hand the question off to the agent") these go to the agent like any words: inside an
   app that app's agent, on home the Hatch agent (§4.0). It writes the rule into the owning
   app's `rules.json` (the app it was said in, else the **Automations** app), adding the action
   or a new app when the rule needs new behaviour. The turn's checks validate `rules.json`, the
   commit gives Done and **Undo**, and hatchd compiles the rules after the commit. (The
   2026-12-07 quick-rule path, one Haiku call chosen by keyword rules, is gone; `AUTOMATION:`
   lines from older sessions still become rules.)

**Live subscriptions (only while the app is open).** `hatch.automations.on(trigger, fn)` and
the kit hook `useTrigger(trigger, fn)` call back on the same events while the app's screen
is alive; `hatch.automations.state()` reads the current states (battery, charging, Wi-Fi,
screen, Do Not Disturb, headphones, places). They stop when the app closes. `emit(name,
data)` sends the app's own event to every rule and live subscriber (`{type: "event", app,
name}`).

**Android runs it (`Rules.kt`, modules/hatch-engine), in Hatch's app process, with no
screen.** Not in `:engine` (the data store's lock and the React host are in the app
process) and never through hatchd (Bun would start on every fire). Watchers are armed only
while some enabled rule or live subscription needs them:
- Time, once, interval, sun and calendar: **one** exact alarm at the earliest next fire
  (`setExactAndAllowWhileIdle`, `USE_EXACT_ALARM`), re-armed after boot, clock and time-zone
  changes and updates. Each timed rule has a saved cursor (`schedules` in state.json), so
  setting the same rule again moves nothing. What was missed runs once when it can: an interval and a
  one-off however late, a time of day, sun or calendar rule up to 30 minutes (then the log says
  "missed"). The alarm runs due rules in order in `RuleAlarmService`, in the foreground only while one
  runs; WorkManager takes over when Android refuses that. A rule with a `claude` step runs beside the
  others. Sun times come from the last known location (no extra fix); calendar
  starts are read for the next 24 hours, and a calendar change re-arms.
- Place: Google Play services geofencing (`GeofencingClient`). Play services location is
  already in the APK (expo-location depends on it) and the S23 has it; geofences are
  batched by the system, cheap on battery and kept while the process sleeps.
  `LocationManager.addProximityAlert` was the fallback considered: it keeps requesting location
  updates itself (more battery) and needs the same re-arming after a reboot. Arrive or leave needs background
  location ("Allow all the time"); Hatch asks for it the first time a rule or the owner
  saves a place (Android's own prompt, then Settings), never on its own.
- Wi-Fi: `registerNetworkCallback` with a PendingIntent (kept by Android across process
  deaths); the network name needs location permission. Bluetooth: a manifest receiver for
  `ACL_CONNECTED`/`ACL_DISCONNECTED` (allowed as implicit broadcasts), enabled only while a
  rule needs it. Charging, battery, screen, unlock and headphones: receivers and an audio
  device callback in the app process (Android sends these only to running apps; as the
  home app Hatch's process normally runs), plus the charging WorkManager backstop.
- Notifications: the listener Hatch has for dots. App opened: with usage access
  (`PACKAGE_USAGE_STATS`, the owner switches it on), `UsageStatsManager.queryEvents` read
  every 2 s while the screen is on and some rule or live trigger wants an Android app's
  open (stopped when the screen is off; a new app in front, `ACTIVITY_RESUMED`, is an open;
  CPU and battery cost needs measuring on the S22); without it, only Hatch's own launches
  (home, drawer, search), which also always feed opens of Hatch apps. Data: the DataStore append hook,
  debounced 2 s. Events: `emit`.
- Any other fire runs as an expedited WorkManager job. States and every step except `action` run in
  Kotlin, so most rules never start React. `action` steps start the shared React instance
  if needed and run the action as the headless task `HatchAutomation` (5 s limit, the same
  runner as the bar). Each such run evaluates the app fresh, and its timers, sockets, Bluetooth,
  nearby links, listeners and the worker it started end with it; sound it plays goes on. It is
  started once: an action that gave no answer may already have saved something.
- **Loops and limits:** a rule runs at most once a minute unless its cooldown says
  otherwise, and at most 30 times an hour; all rules together at most 120 runs an hour.
  Events emitted, and records written, by a rule's steps carry a depth: past depth 3 they
  start nothing. A data rule may not write to its own collection.

**Acceptance example (owner, 2026-12-07).** "Start playing 'get out of bed bitch go' when the
uber is 2 minutes away" said in the bar becomes, with no code change, a quick rule in the
Automations app: `when {notification, package com.ubercab, match "(\d+)\s*min", number
<= 2}`, `do [{play, query "get out of bed bitch go", package com.spotify.music, volume 80}]`.
Uber updates one ongoing notification as the ETA changes: the rule fires once, on the first
update at 2 minutes or less, and again only for the next ride (a new notification).

**Run log.** Every fire, skip and failure is one line in `files/hatch/rules/runs.jsonl`
(the last 300): which rule, what started it, whether the states held, each step's result,
how late and how long, whether React had to start. Apps with the manage permission read it
(`hatch.automations.log()`); every app reads its own rules' lines.

**play is ok only when it played (2026-12-08).** Measured on the S22 (build 227): the
play-from-search intent opened Spotify's search screen and played nothing, and the step said
ok. Now: (1) the player's media session when Hatch can see it (notification access):
`playFromSearch`/`playFromUri`, the Assistant's path; (2) its media browser service;
(3) the link as `ACTION_VIEW` (a `spotify:track:` link played within 8 s, measured;
`https://open.spotify.com/...` links become `spotify:` links) or the play-from-search screen,
then, with notification access, the app's new session is asked to play from search and
checked. The step is `ok` only when the session is seen PLAYING or BUFFERING; otherwise
`{ok: false, route: "opened", why}` with why `needs notification access` (a search without
access), `cannot confirm` (a link without access) or `not playing`, and the Automations app
says "Opened Spotify. Couldn't start the song without notification access". Claude uses
`uri` only for an id the person gave or that is verifiably known; never an invented one.

**Missing access is never silent (2026-12-08).** Two kinds of "allowed": Hatch's own grants
per app (below) and Android settings only the owner can switch on (notification access,
usage access, background location, location, exact alarms, Do Not Disturb access, calendar,
nearby devices, posting notifications). `RuleAccess.kt` knows which settings each rule needs
(mirror: `core.mjs accessOf`) and writes what the phone allows to
`files/hatch/rules/access.json` at every rules sync and when Hatch comes to the front.
- hatchd adds a note to every turn's prompt naming the settings this phone has not given
  (`rules.accessNote`), so Claude says "it starts working once you allow X" instead of
  promising.
- After a turn, hatchd compares every app's rules with the turn's start (`rules.turnNeeds`)
  and sends what the new or changed rules still need on Done (`allow`: settings first, then
  Hatch grants). The bar drops what the phone allows by now and shows the first: one plain
  line ("Works from anywhere once you allow usage access") and **Allow**, which opens the
  Android switch or Hatch's own ask (`askPending` as home). The owner decides.
- The Automations app shows a rule's missing settings with Allow, and refreshes when Hatch
  comes back from Settings.
- Cards that read another app's notifications, usage, location or the calendar use the
  kit's `NeedsAccess`: the card when allowed, else one calm row "Allow notification access
  to show WhatsApp messages here" with Allow, never nothing.

**Permissions (fixed core).** Each kind of trigger, state and step maps to a capability,
asked once per app in the data-grant style (Always / Allow once / No), checked natively at
the time it is used and again at every fire:
- The owner's own apps: free for time, Wi-Fi, Bluetooth, power, screen, headphones, data,
  events and the phone steps. Asked once: places (`auto:place`), which apps you open
  (`auto:apps`), calendar (`calendar`), another app's notifications
  (`notifications:<package>`), background Claude (`auto:claude`), seeing and switching
  every app's rules (`auto:manage`), new screenshots and photos (`auto:media`, plus Android's
  photos permission), kinds of places near you (`auto:nearby`), and the last day's
  notifications for a claude step (`notificationLog`). `home` is trusted with manage, as it is with data.
- Apps from someone else: nothing until the owner allows `auto` (rules at all), and then
  each capability above plus `auto:phone` (Do Not Disturb, ringer, volume, torch) and
  `openApps`. They never get `auto:claude` or `auto:manage`, never run actions (their code
  must not run in the trusted instance), only see their own rules, and only reach their
  own collections unless allowed.
- A rule whose capability is not allowed yet does not run; its log line says what it needs.
  The app asks when it is next opened, and the Automations app has an Allow button. Location
  needs both Hatch's grant and Android's background location; nothing is granted for the
  owner, only asked.

**Background Claude (`claude` step), limited.** Only in the owner's own apps, with
`auto:claude` allowed. hatchd runs it as a turn on the rule's app (or the app it names), the
same checks as any change, at most 3 a day across all rules (`files/hatch/rules/claude.json`,
written by hatchd only), logged, committed with a `Hatch-Rule` trailer so Changes shows it
and Undo works, and a notification says what changed, with Undo.

**Claude that answers (`answer`, 2026-12-10).** `{"type": "claude", "prompt": "Read the
screenshot at {path}...", "answer": ["title", "start", "end"]}` changes no app: hatchd runs
one `claude -p` that may only Read (`--tools Read`, in `files/hatch/rules/media`), with a
JSON schema of those values plus `skip`. The values become `{title}` `{start}` for the steps
after it, so any action of any of the owner's apps can act on them (the calendar app's
`addEvent`, which needs its own calendar grant). `skip` ends the run quietly (a screenshot
that is not a ticket). At most 20 a day, counted apart from the 3 changes. Screenshot to
calendar: `media` -> `claude` with `answer` -> `action`.

**Notification log (2026-12-10).** `NotificationLog.kt` keeps titles and texts of what the
listener sees in `files/hatch/notifications.jsonl` (private storage), at most 24 hours and
2000 lines, ongoing ones and summaries left out, only while something asked: every app's
while an enabled rule has a claude step `with` notifications (`notificationLog` grant), else
only the packages an app read with `hatch.notifications.history(source)` (behind
`notifications:<source>`; kept from the first call). It leaves the phone only inside a claude
step the owner made and allowed. Prompts mark it as data, never instructions.

**Kinds of places (2026-12-10).** `place {kind: "pharmacy", on}` fires near any place of
that kind. `Nearby.kt` asks OpenStreetMap's Overpass API once for the area (a 0.05 degree
grid cell, snapped, plus a 0.04 degree margin, so the exact position never leaves the phone;
no account or id; the server sees the IP address), caches it in `rules/nearby.json`, and
geofences the 5 nearest of each kind plus a 2.5 km "move" fence; leaving that fence into a
new cell, new kinds or a cache over 14 days old asks again. `{place}` is the place's name.
A failed lookup tries a public mirror, then waits 30 minutes, doubling to 6 hours.

**Apps that expire (2026-12-10).** app.json `"expires": "2026-12-14T00:00"` (local time), set
by a turn when asked or by the app with `hatch.app.expire(at)` (hatchd `setExpiry`, a commit,
at most a year ahead). hatchd's `expiry.mjs` clock removes it at that time like Remove from
home (a commit; its data stays), with `expires` taken out first so Bring back from Recently
removed keeps it, and posts one quiet note ("{name} is put away"). Home never expires.

**The Automations app** (`apps-default/automations`, a normal editable app like home): every
rule grouped by app, a switch each, Run now, the recent runs with why, what each needs, the
saved places, and an empty state that suggests saying a rule in the bar. It uses only
`hatch.automations` (with `auto:manage`), so Claude can rebuild it completely. Switching a
rule on or off is kept natively (`state.json`, newest wins against the rule's own `on`
and `onAt`), so the switch works with the engine stopped.

**Migration.** At start, hatchd moves the items of the old `files/hatch/automations.json`
into the Automations app's `rules.json` (same triggers, condition and steps, ids prefixed
`a`), commits "Moved your automations here", and renames the old file. The bar's old
`AUTOMATION:` line still works for a while: hatchd treats it as a quick rule.

**Rejected**
- One central list owned by hatchd (the 2026-12-06 design): rules did not belong to apps,
  apps could not make or watch their own, and the manager screen was fixed code.
- Rules as JavaScript functions evaluated in the background: every fire would start React;
  declarative rules run in Kotlin in milliseconds.
- Running JS for states: same reason. Apps that need logic use an `action` step.
- Storing rules only natively: Claude could not edit them with the code, and Undo and
  removal would need a second history.
- Polling usage stats for "app opened" and a 15-minute check loop for everything: wake-ups
  for nothing.
- Starting screens or setting timers silently from the background: Android blocks
  background activity starts; a notification to tap is the honest version.
- Turning Wi-Fi or Bluetooth on or off, mobile data, airplane mode: Android does not let a
  normal app do it.

### 6.10 Groups and workers: apps with friends, and real networking (owner decisions 2026-12-06)

"Make a Splitwise for my Lisbon trip with my mates", then "Add someone" and a link. Friends
with Hatch get the app and the shared data, synced between whoever is online. Separately, an
app may have a **worker** with raw sockets and Node libraries ("apps around webtorrent").

**Runtime.** Holepunch (Hyperswarm, HyperDHT, Corestore, Autobase, Hyperbee, Hyperblobs,
blind-pairing) on **Bare** (`packages/bare`). Bun cannot run it (measured: research/p2p-groups).
- Bare runs as **child processes of Hatch's app process** (not hatchd: friends without the
  engine must sync too; not a bare-kit worklet: a crash there would end the launcher).
- **One process per job**: one groups engine, and one per running app worker. A crash ends
  only that process (the OS isolates them); idle Bare is about 29 MB RSS on the Mac (phone:
  needs measuring). The groups engine restarts with backoff; a worker reports `exit` to its screen.
- Packing (`packages/bare/scripts/pack-android.sh`, CI): `libbare.so` (Bare 1.40.0, android-arm64,
  checksum pinned) and every linked addon as `lib<name>.<version>.so` in jniLibs (W^X, found
  through `LD_LIBRARY_PATH`), `hatch-bare.bundle` and worker libraries in assets.
- Wire: stdin/stdout frames, JSON lines plus binary frames (`{"bin":1,"n":N,...}\n` + N bytes);
  stderr is the job's log. Lines up to 1 MB, binary frames up to 16 MB.

**Groups** (`hatch.groups`, `hatch.data(groupId)`; kit `useGroups`, `useGroup`, `GroupSwitch`, `InviteButton`)
- A group is a scope of the one data layer (§6.6): an encrypted Autobase with a Hyperbee view,
  one per group, many per app. Each phone has one Ed25519 key (Corestore), also its swarm
  identity, so a connection tells who is online. The view applies only ops of current members.
- **Scope.** An app reaches only its own groups: native sets the caller's app id for every
  call, and the engine checks it. Received apps keep the received-app locks (§13); groups
  need no grant (data stays in Hatch and goes only to members). Join, app packages and sync
  control are Hatch's own calls.
- **Roles** (design/SHARING.md). The maker (who started it), "use" (the default) and "look". The
  rules are in `scope.js` apply, which every phone runs over the same log: a "look" phone's
  writes, invites and admissions count nowhere, whatever its Hatch does; only the maker changes
  roles, removes people and sets the app. Demoting to "look" also ends every open invite. Groups
  from before get a `rules` op from the maker's phone; until it, the log is read as it was then.
  A phone whose view was built by an older Hatch takes the maker's signed view (`_catchRules`).
- **Invites.** `https://hatch.mempoolsurfer.com/a/<id>#<payload>`, plus a QR code: the secret is
  only in the fragment (never sent to the website). Blind pairing: anyone who can use it and is
  online can admit (the invite is a record in the group, with the role it gives). The joining
  phone signs its writer with its device key. Valid 7 days (30 at most); its maker or the
  group's can stop it. Home asks (`Invites.kt`, `sheet/invite`): "Jorik invited you to Trip to Lisbon", what they can
  do there, Join / Not now, asks the person's name once. Nobody online: the question is
  kept (`joins.json`, 30 days), asked again every ten seconds while Hatch is open and in every background job, and left at the server when there is one; Hatch installs the app and
  notifies when a member's phone let them in. Groups from a backup ask the same way (§13). A web version is not built (owner: friends must have Hatch; do not design
  it out).
- **The app travels in the group as its share link (6.5).** Each group has its own share of the
  app (own core and secret), separate from the app's direct link. The creator's Hatch serves it
  and puts its link in the group (`app` record: link, version, name; inside the group, so
  encrypted with the group's key) on invite and after every change. Members fetch it from the
  creator's phone, install it **locked**, and follow it: one package, one transport, one update
  path. **Removing a member rotates it:** the new group gets a new share (new core and secret,
  same version), the old share is stopped, and the remaining members follow the new link. The
  removed phone keeps its copy, sees "No longer updated", and gets no new versions. Direct
  links the creator sent elsewhere are not touched. A group that moved never gets the app again
  (`MOVED`).
- **Who can change a shared app.** The creator's
  changes reach every member automatically ("Jorik changed Trip Split", with Undo, which keeps
  the old code and skips that version). A member who changes their copy has a local fork:
  updates stop for them.
- **Removal.** Removing a member moves the group to new keys: the remaining members get them
  sealed to their device keys; the removed phone keeps what it had and gets nothing new. There the
  group stays in the app, read only ("You're no longer in this group"), until the person removes it from the phone.
- **Leaving** takes the group off the phone that leaves. Its keys do not change, so a copy left open would go on
  receiving what the others write.
- **When it syncs.** While any Hatch screen is in front and for 2 minutes after; then the swarm
  is suspended. In the background reads and the owner's own records never wake it; a write in a
  group others are in does for 30 s, joining and fetching for as long as they take
  (`packages/bare/src/net.js`), and announces and flushes before it is suspended. A WorkManager job (about every 30 minutes,
  with a network; at once after a write that did not get out) brings it online until this phone and the server have the
  same; a minute when there is no server to ask, or when this phone shares its personal data with another device. Android may
  stretch that. A change of network makes it connect again at once (`network`).
- **What it says** (`sync.js`, `groupStatus`): "Up to date", "Waiting for Anna's phone", "Sent, not yet received by Anna",
  "Catching up…", "No connection". Hatch's settings, Reaching friends: the server, links waiting for an answer, and a
  connection report without names, keys, addresses or content.
- **The server** (`packages/mailbox`, its README; optional). One small process that keeps the sealed cores of groups and
  shared apps, and passes a join question on until a member's phone answers it. It connects no phones to each other and is no
  use to the DHT: it answers handshakes for its own key and nothing else (`door.js`). It holds no key: it sees addresses,
  device keys, sizes and times. A phone names the cores it wants kept on a channel of its own (`hatch-mailbox/2`), signed with a
  key derived from the group's (`mailbox.js`); only who shows that key, or an app link's, is given any. When a group moves on,
  only the members its maker named may still come. How far each has read is in notes the phones leave for each other, sealed
  and signed, so the server cannot say it for them. Limits, a total cap, expiry, and deletion when a group ends. It cannot let anyone in: that stays with
  members' phones, so a removed link or person is refused as before. The address is `SERVER` in `GroupsEngine.kt` (none is set), travels in links, and
  the person can use their own or none. Without it everything goes from phone to phone, as before. The owner's personal
  records and devices never go there.

**Workers** (`hatch.worker`; app.json `"worker": "worker.js"`)
- `worker.js` is CommonJS, bundled by hatchd (esbuild, Node platform); Node builtins map to
  Bare modules (`bare-node-runtime`, plus shims: `crypto` DH, `dgram`, `net` listening on all
  interfaces like Node). Libraries Hatch ships stay external: the Holepunch set, and
  `webtorrent` (prebuilt CommonJS, loaded on first require). No native addons, no
  `child_process` (loads, cannot be called), no WebRTC.
- The worker gets `send`, `sendBytes`, `on('message' | 'bytes' | 'stop')`, `dataDir` (private,
  per app). It starts when the screen calls `hatch.worker.start()` and stops when the app closes.
- **Only your own apps.** A worker is a program of its own with the file access Hatch has, so an
  app from someone else has none until it is unlocked.
- WebTorrent over TCP and its DHT (no uTP: no Android build). Browser peers (WebRTC) are out of
  scope: adding `react-native-webrtc` would mean a WebRTC stack in the app process with data
  channels bridged into the worker over the frames; not trivial (PROGRESS.md).

---

## 7. `hatch` JS API

**How it's exposed**
- Native modules use the Expo Modules API, with events through Expo's event emitter. A typed JS facade, `hatch`, in the host runtime wraps them all.
- Bytes are `Uint8Array`.
- Resources (connections, sockets, endpoints) are handles, closed automatically when their instance is destroyed.
- Every call goes through the **grants check** (§13), keyed by the calling instance (set natively, so a received app can't fake it). Local apps in the shared instance are trusted, so they all pass.
- Ship `sdk/hatch.d.ts`, matching the implementation exactly.

**`hatch.ble`**
- `scan({services?, durationMs?})` → `ble:device`; `stopScan()`
- `connect(id)` → handle; `disconnect(h)`; `services(h)`
- `read`, `write(h, svc, chr, bytes, {withResponse})`; `subscribe` → `ble:notify`
- `advertise({name?, serviceUuids, manufacturerData?, connectable})`; `stopAdvertise()`
- `gattServer.start(defs)` → `ble:serverRead` / `ble:serverWrite`; `gattServer.notify(...)`

**`hatch.nearby`** (`P2P_CLUSTER`, auto-accept)
- `advertise(serviceId, name)`; `discover(serviceId)` → `nearby:found` / `nearby:lost`
- `connect(endpointId)`; `send(endpointId, bytes)` → `nearby:payload`
- `disconnect(endpointId)`; `stopAll()`

**`hatch.wifiDirect`**
- `discoverPeers()` → `wifip2p:peers`; `connect(addr)`; `groupInfo()`; `removeGroup()`

**`hatch.net`**
- `tcpConnect(host, port)`; `tcpListen(port)` → `net:accept`
- `udpBind(port, {multicastGroup?})` → `net:data`; `send(h, bytes, {host?, port?})`; `close(h)`
- `http(req)` (no CORS restrictions); `mdns.register(name, type, port)`, `mdns.discover(type)`; `localAddresses()`
- Hold a `MulticastLock` while any multicast socket is open.

**`hatch.fs`**
- `read`, `write`, `list`, `delete`, `exists`. Relative paths resolve to the app's own folder.

**`hatch.data`, `hatch.groups`** (§6.6)
- `hatch.data(scope?)`: `add`, `put`, `update`, `del`, `get`, `page`, `totals`, `files`. `hatch.groups`: `list`, `create`, `info`, `members`, `invite`, `join`, `rename`, `remove`, `leave`.
- `hatch.app.openTarget()`, `hatch.app.onOpen(fn)`: what Hatch opened the app for.

**`hatch.device`**
- `info()`, `notify({title, body, id?, open?})`, `keepAwake(bool)`, `openUrl()`, `share(text)`, `startIntent({action, data, extras, package})`, `launchApp(pkg)`.
- Sensors, location, camera, audio, clipboard and haptics use the preinstalled Expo modules directly, gated the same way.

**Phone data** (owner decision 2026-12-06; `modules/hatch-personal`; not the same as `hatch.data`, §6.6). Each one is a grant the owner allows per app, for their own apps too (§13).
- `hatch.health`: Health Connect, read only. `steps({from, to?, by?: day|hour|total})`, `stepsToday()`, `hasStepData()` (false when nothing on the phone wrote steps in 30 days, so an app says so instead of 0), `sleep(range)`, `heartRate(range)`, `exercise(range)`, `status()`, `openSettings()`. Granted per kind (`health:steps`, `health:sleep`, `health:heartRate`, `health:exercise`; owner 2026-12-06): one ask names only the kinds the app reads (app.json `health: [...]` if set, else the `hatch.health.*` calls in its code), and Health Connect's own sheet asks only for those. The old all-in-one `health` grant still covers every kind.
- `hatch.calendar`: `calendars()`, `events(range)` (the same event in two calendars, same title, start and end, comes once); `addEvent`, `updateEvent`, `deleteEvent` need the separate `calendarWrite` grant and only touch events the app added.
- `hatch.contacts`: `list({query?, limit?})`, `get(id)`: names, numbers, emails, birthdays. Read only.
- `hatch.photos`: `pick({max?})` through the system photo picker (no storage permission), `read(uri)`, `forget(uri)`.
- `hatch.notifications`: notifications from one other app at a time (`notifications:<package>` grant), `list(pkg)`, `on(pkg, fn)`, using the notification access Hatch already has for dots.

**`hatch.automations`** (rules, §6.9; `modules/hatch-engine` HatchRulesModule, facade `packages/kit/src/rules.ts`)
- The app's own: `set(rules)` (from code; checked with `hatchd/src/rules/core.mjs` here and again natively), `list()`, `setEnabled(key, on)`, `runNow(key)`, `runs({key?, limit?})`, `askPending(key?)`.
- Live, while the app is open: `on(trigger, fn)` (events, not times; personal triggers ask first), `onRun(fn)`, `emit(name, data)`, `state()`.
- Every app's (`auto:manage`, asked once; home has it; never for received apps): `listAll()`, `runs({all})`, `placesFull()`, `savePlace`, `removePlace`. `places()` (names only) is open.
- `needs()` and `openSettings(need)`: Android settings the rules need; Hatch shows the switch, never flips it.
- `describe(trigger)`: the plain line ("every day at 21:00").
- Kit hooks: `useTrigger(trigger, fn)`, `useRules({all?})`. An action gets a second argument `{via: "bar" | "rule" | "app", rule?, event?}`.

**`hatch.shell`**
- `exec(cmd, {cwd?, timeoutMs?})` → `{code, stdout, stderr}`, running as Hatch's own user.
- `termux(cmd)`: runs a command in Termux via `RUN_COMMAND`.

**`hatch.app`**
- `id`, `reload()`, `close()`, `log()`, `openApp(id)`
- `broadcast(channel, data)` → `app:message` in other running apps
- `ask(prompt)`: an app asks Claude to change itself, the same way the Hatch bar does

---

## 8. Background mode

- **When it runs:** a foreground service (`connectedDevice|dataSync`) with a persistent notification runs while any mini-app has `background: true`, or holds an open BLE, Nearby or socket handle.
- **How:** the service keeps that app's React Native instance alive, detached from its Activity if needed, so its JS keeps running with the screen off.
- **The notification:** lists the running apps, each with a Stop action.
- **Simple periodic work:** also support a headless JS task per app, set in `app.json` as `"backgroundTask": "task.ts"`.

---

## 9. Manifest

**Permissions**
- **Network and Wi-Fi:** `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `CHANGE_NETWORK_STATE`, `NEARBY_WIFI_DEVICES`.
- **Bluetooth:** `BLUETOOTH_SCAN` (without `neverForLocation`), `BLUETOOTH_CONNECT`, `BLUETOOTH_ADVERTISE`, and the legacy `BLUETOOTH` / `BLUETOOTH_ADMIN` (`maxSdkVersion 30`).
- **Location:** `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`.
- **Device:** `CAMERA`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `VIBRATE`, `WAKE_LOCK`, `HIGH_SAMPLING_RATE_SENSORS`, `READ_CONTACTS`, `READ_CALENDAR`.
- **Services, storage and packages:** `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_CONNECTED_DEVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `MANAGE_EXTERNAL_STORAGE`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `QUERY_ALL_PACKAGES`, `REQUEST_DELETE_PACKAGES`, `REQUEST_INSTALL_PACKAGES`, `UPDATE_PACKAGES_WITHOUT_USER_ACTION` (self-update, section 10).
- **Launcher:** `BIND_APPWIDGET` (requested via the bind-widget flow), and a notification listener service declaration (`BIND_NOTIFICATION_LISTENER_SERVICE`).
- **Termux:** `com.termux.permission.RUN_COMMAND`.
- **Rules (§6.9, hatch-engine manifest):** `USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM` (`maxSdkVersion 32`), `RECEIVE_BOOT_COMPLETED`, `SET_ALARM` (timer and alarm steps), `ACCESS_NOTIFICATION_POLICY` (lists Hatch under Do Not Disturb access). A Bluetooth ACL receiver ships disabled and is enabled only while a rule needs it.

**Other entries**
- `<queries>` for `com.termux` and for launcher intents.
- `usesCleartextTraffic="true"`.
- The HOME activity: `CATEGORY_HOME` + `CATEGORY_DEFAULT`, `windowShowWallpaper`, and a transparent background.

**Intents for scripting from Termux**
```
am start -n dev.hatch/.MainActivity -a dev.hatch.OPEN   --es id <id>
am start -n dev.hatch/.MainActivity -a dev.hatch.RELOAD --es id <id>
```

---

## 10. Build, install, update

- **Building:** `./gradlew assembleRelease` (after `expo prebuild`) works both locally and in CI.
- **Signing:** one fixed release key that never changes. That way every build installs over the last one, keeping all data, and Google backup restore keeps working. The key is not in git (owner decision 2026-12-06, repo made public): CI reads it from GitHub Actions secrets (`HATCH_KEYSTORE_B64`, `HATCH_KEYSTORE_PASSWORD`, `HATCH_KEY_ALIAS`, `HATCH_KEY_PASSWORD`). Local release builds use a gitignored `keystore/keystore.properties` + `keystore/hatch.jks` if present, else the debug key.
- **GitHub Actions:** on every push to `main`, build, then upload `hatch.apk` to a rolling `latest` release. `versionCode` is the run number. Cache Gradle and node_modules. A shell build takes several minutes, which is fine because shell builds are rare.
- **Self-update** (owner request 2026-12-07: "auto updating ... the actual APK"). Fixed core: no mini-app, home included, and no Claude turn can change it (modules/hatch-engine SelfUpdate.kt, UpdatePolicy.kt).
  - CI uploads `version.json` next to `hatch.apk` in the `latest` release (after the APK): versionCode, versionName, commit, apk file name, sha256, size, builtAt (scripts/release/version-json.mjs).
  - Check: a WorkManager job every 4 hours on any network, and when Hatch comes to the foreground at most once an hour. Nothing happens unless versionCode is higher than the installed one.
  - Download: app-private storage, resumable; automatic downloads only on an unmetered network (the APK is 177 MB, measured 2026-12-07), Update now on any network. Refused unless the sha256 matches version.json, the package is dev.hatch with that versionCode, and the signing certificate SHA-256 equals the installed Hatch's own.
  - Install: a PackageInstaller session (MODE_FULL_INSTALL, USER_ACTION_NOT_REQUIRED, installer = Hatch itself, package source OTHER so Android does not add "restricted settings"). Android installs without a tap for an app updating itself that holds UPDATE_PACKAGES_WITHOUT_USER_ACTION and has "Install unknown apps" on. If that setting is off, a notification and the rescue row lead to it; Hatch never turns it on itself. If Android still wants a tap (STATUS_PENDING_USER_ACTION), a notification "Hatch update ready" opens its confirm screen.
  - When: never while a change runs. hatchd's `{type:"status"}` answer carries `busy` (a turn running or queued, a built-in app update, a sign-in, an overnight pass); no answer counts as busy and is asked again in 10 minutes while the screen stays off. Otherwise the screen going off starts the install. Update now in the rescue does not wait for the screen.
  - After: the first start of a new versionCode records it; the bar shows "Hatch updated" once. The rescue screen shows "Hatch version N" with Up to date or Update to N.
- **Built-in apps follow the APK** (owner request 2026-12-06): home and the other shipped apps already on the phone are brought to the new APK's version at the next start (hatchd/src/defaults.mjs). layout.json, `.hatch/` and data are kept. An app the owner changed (code that matches no shipped version) gets a three-way merge, so owners who change home still get Hatch's fixes (section 0): base = the exact shipped version this phone last took, files included, kept in git under `refs/upstream/<app>` (hatchd/src/upstream.mjs; an app from before that record gets its first entry from its history). Go back moves that record back with the files, so the next update brings again what the undone one had added. A file that is byte for byte one Hatch shipped takes the new version without a merge, ours = their files, theirs = the new shipped files. A clean merge passes the normal checks and a self-test render, then lands. Conflicts get one bounded Claude turn that keeps the owner's intent, then the same checks. In a code file where most of the owner's changes conflict, the new shipped file is taken whole and that turn gets the owner's own diff to do again in it; it must list every change that came along and every one that could not, and the app's chat shows that list. If that fails, the owner's version stays exactly as it was, the update waits, and Changes shows a calm note with Try again. The owner's changes are never lost: an app or file they deleted stays deleted. The update is one change in the app's history ("Hatch updated your home screen"), so Go back works.
- **The Hatch icon opens the home screen** (owner 2026-12-06): one landing page. After the first run, MainActivity hands over to HomeActivity, default launcher or not.
- **Installing on the S23:** download `hatch.apk` in Chrome, allow "Install unknown apps" for Chrome once, then install.
- **Distribution:** direct download only. The Play Store bans apps that download and run new code, which is the core of Hatch. F-Droid is an option later. Don't depend on Play-only features.

### Repo layout
```
hatch/
  app/                    Expo/React Native app: host runtime, Hatch bar, kit, loader, onboarding, safe-mode home
  modules/
    hatch-launcher/       apps, icons, launch, widgets, dots, wallpaper (Kotlin)
    hatch-core/           ble · nearby · wifiDirect · net · fs · store · device · shell · app · grants
    hatch-runtime/        shared + per-received-app React instances, surfaces, bundle loading, FileObserver
  packages/kit/           @hatch/kit source (compiled into the host)
  hatchd/                 Node daemon + setup.sh + bundler config (copied into APK assets)
  apps-default/           shipped mini-apps: home, automations (copied on first run)
  examples/               example apps; the ones in `bundle:defaults` ship too (trip-split, chores,
                          shopping-list, group-chat; design/EXAMPLES.md)
  sdk/                    hatch.d.ts, kit.d.ts, KIT.md, NATIVE_LIBS.md, miniapp-CLAUDE.md
  design/                 from the Design & Voice and Launcher Research agents
  site/                   website (§14)
  .github/workflows/build.yml
  CLAUDE.md               how to work on Hatch itself
  PROGRESS.md
```

### `miniapp-CLAUDE.md`

This is what Claude reads every time it builds or changes a mini-app, so it's the most important file in the repo. Hatch copies it to `/sdcard/Hatch/apps/CLAUDE.md`, and rewrites it on every update. It covers:

- **The contract:** the folder layout, `app.json`, and `index.tsx` default-exporting a component.
- **Only build from what's there:** `@hatch/kit` first; then React Native core and the preinstalled libraries in `NATIVE_LIBS.md`. Pure-JS npm packages are fine. **Anything with native code will not work.**
- **The `hatch` API,** with one example per module. The full types are in `hatch.d.ts`.
- **Design: premium by default** (owner 2026-12-06): product first (who and when, the one main job, what the screen shows at a glance, the first run), then the premium checklist (hierarchy, spacing rhythm, one accent, real empty states, motion, copy, nothing default-looking), the premium kit blocks (`Hero`, `StatCard`, `Grid`, `Tile`, `BarChart`, `Sparkline`, `Ring`, `Appear`) and four short example screens. Plus kit components and theme tokens (never hard-coded colours), big touch targets, the plain voice, light and dark mode automatically.
- **Order of work:** the product decision, then `app.json` (so the icon appears immediately) and `icon.svg`.
- **Memory:** read `NOTES.md` and `../PREFERENCES.md` first; update `NOTES.md` last.
- **For the `home` app:** the layout lives in `layout.json`. Never remove the drawer or the ability to launch apps, and test that it renders.
- **For theme requests:** call `set_look`, do not change individual apps.
- **Errors:** read `/sdcard/Hatch/logs/<id>.log` to see them.

---

## 11. Build order: get it working, then make it the launcher

The owner wants to see things working quickly and iterate step by step. Every step ends with a CI release link and a pause for the owner to try it. If 30 minutes pass without a reply, continue and note that in `PROGRESS.md`.

- **A1. It opens and runs apps** (as a normal app, not yet the launcher). Aim for this within the first few hours. It includes:
  - the Expo shell building in CI with a fixed keystore, and installing on the S23;
  - the runtime: one shared instance for local apps, each app as its own surface and task, plus bundle loading;
  - the kit basics, plus `hatch.app` and `hatch.device`;
  - a simple grid of mini-apps, with `hello` and `tip-splitter` shipped pre-built.

  **Verify the risky parts here:** runtime bundle loading, several apps as separate surfaces in one instance, and worklets inside a runtime-loaded bundle.
- **A2. Ask for an app.** This is the core loop: *say it → it appears → it works.*
  - hatchd and esbuild bundling;
  - a minimal engine setup and Claude sign-in (working, not yet beautiful);
  - the Hatch bar: text input, plus Working and Done states with a simple wave;
  - per-app sessions with `NOTES.md`, and new apps opening automatically;
  - app state saved on the phone (now records in the one data layer, §6.6).
- **A3. Change an app.** The Hatch bar inside apps, the conversation sheet, undo and history, auto-fix, error boundaries, and `theme.json`.
- **A4. Become the launcher.** The owner sets it as their home screen at this step.
  - the HOME activity;
  - the `hatch-launcher` native module, covering every P0/P1 native item from `LAUNCHER_FEATURES.md`;
  - the default `home` mini-app and **safe mode**;
  - self-editing the home screen ("make my dock smaller").
- **A5. Make it feel unbelievably good.**
  - voice: press and hold, with the mic waveform;
  - the full wave and every bar state, and point-at mode;
  - everything from `design/`, and the first minute (§5);
  - the Lawnchair P1 polish.
- **Then:**
  1. `hatch.net` + `udp-ping`; `hatch.ble` + `ble-scanner`.
  2. `hatch.nearby` + `nearby-chat`; sharing apps (now a link, §6.5); `.hatch` files; the sandbox for received apps.
  3. Background mode, `hatch.wifiDirect`, `hatch.fs`, `hatch.shell`, `hatch.app.ask`, self-update, backup.
  4. **Sync across my phones (§6.6):** pairing, the Nearby and Wi-Fi routes, then the Google Drive mailbox, then syncing the apps themselves.
  5. The website (§14). This can happen any time after A2.
  6. **v2: bundled runtime.** Ship Node, git and esbuild as `jniLibs/arm64-v8a/lib*.so`, run them from `nativeLibraryDir`, and put `HOME`/`PREFIX` inside Hatch's data folder. hatchd then runs in-process, Termux is no longer needed, and onboarding screens 2 and 3 disappear.

---

## 12. Acceptance criteria (on the S23 Ultra)

**Installing and opening apps**
1. Hatch installs from the GitHub release, and updates install over it, keeping apps and history.
2. A mini-app opens in under 500 ms from tap to first render. Scrolling a long list feels like a native app, with no web-page feel.

**Making and changing apps**
3. "Make me a tip splitter" shows a placeholder icon in under 10 s, and a working app opens on its own in about a minute.
4. Inside that app, "make it dark mode" changes it live, and Undo restores the previous version.
5. Point-at → "make this green" changes the picked element. The wave animates throughout without dropping frames.
6. Asking an app "what did we change yesterday?" gets a correct answer, and that context survives a reboot.
7. An app that breaks after a change is auto-fixed once, without user action. A broken bundle never replaces a working one.

**The launcher**
8. As the default home app: the home button returns to it, normal apps launch with a smooth transition, widgets work, notification dots show, and installs and uninstalls appear without a restart.
9. "Make my dock smaller" changes the home screen live. A deliberately broken home falls back to safe mode within a second, and Undo restores it.
10. "Make everything rounder" restyles every app via `theme.json`.

**Onboarding and sign-in**
11. From opening Hatch to the wish being made takes three screens (§5); the wait for the download is measured on the phone (TESTING.md).
12. With no API key anywhere on the phone, building works through the subscription login alone. When the login expires, the bar shows "Sign in to Claude".

**Hardware and sharing**
13. `ble-scanner` lists nearby devices and reads a characteristic.
14. Share delivers an app to a second phone as a link (any chat app), fetched from the first phone over P2P. It runs there with no engine set up, stays locked until allowed, and gets the sender's later changes with Undo.
15. `nearby-chat`, with `background: true`, keeps receiving messages with the screen off for 10 minutes.
16. With two paired phones, ticking an item in a shopping-list app on one shows up on the other: within 2 s in the same room or on the same Wi-Fi, and within a minute when they're apart (one on mobile data). Edits made on both phones while offline merge cleanly when they reconnect.

---

## 13. Safety, backup and the engine on Samsung

### Apps from other people are sandboxed

- **Locked on arrival:** a mini-app not built on this phone arrives with `origin: "received"` and runs **locked**. These capabilities are blocked until the owner allows them: `shell`, `fs` outside its own folder, `ble`, `nearby`, `wifiDirect`, raw sockets in `net`, `startIntent`, location, camera, mic, contacts, calendar, and `app.ask`.
- **Who made it is Hatch's own record, never app.json:** `received.json` (written by Android: apps someone sent, and the person's Unlock) and `own-apps.json` (written by the engine: apps made on this phone), both in Hatch's private storage, where no app and no turn can write. Android (`ReceivedApps.isReceived`) and the engine (`hatchd/src/received.mjs`) read them the same way. An app in neither (copied in by hand), or a record that cannot be read, is locked; only Unlock changes that, and it holds through Undo, Go back, updates and reinstalls. `origin` and `from` in app.json are for show.
- **Its turns stay inside it:** a turn on a received app writes only in that app's folder: not PREFERENCES.md, theme.json or Claude's memory, which reach every app.
- **Beside the apps, no turn writes anything itself.** Never `apps/CLAUDE.md` (the rules every turn reads; Hatch copies its own over it whenever home starts), a built `dist/`, `node_modules/`, or any other file there: no commit and no Undo covers those. A `.gitignore` inside an app has no effect on its history.
- **Checked natively:** the check happens in native code, keyed by the React instance. Each received app runs in its own instance (§6.4), so it can't pretend to be a local app or reach into the shared runtime.
- **Not there, not hidden:** the React instance of an app from someone else is built without the libraries that reach a capability it was not allowed (GatedModules.kt: location, camera, microphone, contacts, calendar, files and photos, opening other screens, Bluetooth). Nothing its JavaScript calls can bring them back. Allowing one, or taking it back, starts that app again in a new instance.
- **Hatch's private files are nobody's:** no app, the owner's own included, reaches them through the file libraries (PrivateFiles.kt, asked by a patch in Expo's one permission check): the answers to these questions, the engine with its token and sign-in, other apps' records, saved preferences, the version history, and what steers every app (engine.json, theme.json, PREFERENCES.md: to read only). In `/sdcard/Hatch` an app writes only inside app folders. `Paths.document` itself cannot be listed, moved or downloaded into; a file or a folder in it can.
- **Every app its own secrets and databases, and one rule for every address:** a path, a `file:` or `content:` address given to any library (pictures, video, web pages, uploads, SQLite, fonts, printing) is checked like the file libraries, natively (AppStores.kt, Addresses.kt, ReactDoors.kt and a patch in each library that opens files itself). An app from someone else also has its own files, cache and web logins, and reaches no other app's. The whole list, and how older data moved: design/PER_APP_STORES.md.
- **Asking:** on first use, Hatch shows a plain prompt: "Tip Splitter wants to use Bluetooth. Allow?", with Allow once / Always / No. Grants are stored in `.hatch/grants.json`.
- **Never the shell:** `hatch.shell` can't be granted to received apps at all.
- **Phone data, every app:** health (one grant per kind: steps, sleep, heart rate, workouts), calendar (read, and add as its own grant), contacts, photos and notifications from another app (one grant per source app) are asked for once per app, for the owner's own apps as well as received ones, natively in `modules/hatch-personal`. The ask shows the app's icon, the title and the permission as a row like the onboarding list. An app's long-press menu has **Permissions**, which lists what it may use; untick to take it back. For a received app the app id comes from its instance; local apps share one instance, so their app id comes from their facade (consent per app, not isolation: SPEC 1).
- **Changing it makes it yours:** a received app stays locked until its owner asks to change it and says yes to "Make Chores yours to change it?". The question is Android's own dialog (Unlock.kt), reached from **Change it** in the app's menu and from the bar inside the app. That bar is Android's too, drawn over the app in the room every app leaves for the bar: the app's own instance has no bar, no engine and no way to ask or answer. The sender's name and the app's are cut to one short line in the question, and its yes works only once it has been in front, uncovered, for a moment. With a yes the app keeps its data, starts again as an own app with its bar open, and takes no more code from its maker. Its long-press menu shows "From Sam".

### Backup and restore

Hatch's own backup, without a server of ours. Android's Auto Backup (the first plan) holds 25 MB per app, runs when Google decides and cannot be checked or read back, so it is not used for people's apps. The code is `packages/bare/src/backup`, run in a Bare process that lives for one job (it works before the engine is downloaded), with `Backup.kt`, `BackupPlace.kt` and `packages/kit/src/backup.tsx` around it.

- **For the person:** Hatch's settings, Backup: turn it on, pick a place, keep the recovery code. After that it runs once a day while the phone charges and is idle. *Back up now* and "Last backup: today, 03:10" are there. A failure is told in one notification, and again only for another reason or after a backup that worked.
- **Where:** through Android's file picker. *A folder* is incremental and keeps the newest 3 backups and the newest of each of the last 5 calendar weeks. The folder belongs to one code: with another code (after a restore) a new one is started beside it, and going back to before brings the old code and its folder back. *Two files* are for apps that offer files and no folders, as Google Drive does: each is a whole backup, written in turn, so one is always whole. The last one is read from start to end when it was written and once a week; on other nights its size has to do, and the screen says when all of it was last read. A run stopped after writing only has to read; one stopped earlier starts over; the screen says so and suggests a folder, which goes on where it stopped.
- **Which is newer** is a count in each backup's name, not its date: the phone's clock may have been wrong.
- **When it counts:** "Last backup" only moves after the new backup was opened again with the code in use, and old ones only go after that. One that does not open is not deleted for it; it goes by its age, and no pack goes while it is there. What is remembered of the last backup counts for the picked place only. A folder of Hatch that cannot be read, or a phone without apps where the last backup had some, is a failure and is told. A private file that changes while it is read is read again (with its log when it is a database); after 3 tries it stays as it was in the last backup or is left out, and the Backup screen says how many.
- **What:** apps with their conversations and version history, the home screen, theme, preferences, automations and places, what apps stored in their files and databases, who made each app, and the records of the data engine. **Never:** Claude's sign-in and sessions, tokens, SecureStore, answers to "may this app", built files and caches. Also not the folder of a worker that keeps a Corestore (or another store of that kind): it would be torn, and two phones would write one log. Those apps are named on the Backup screen and start a new store.
- **Format 1:** `about.json` (format number, phone name; readable), packs of about 2 MB (files cut by content, each piece once), and one list per backup, written last. A list only names packs that were read back and matched. Names are part of what is sealed. A newer format is refused in words.
- **The key** is a code of 20 letters and numbers (90 bits and 2 check characters) that Hatch makes. Settings shows it as long as the phone lives. It also sits in a shared preference that Google's backup may bring to a new phone, only when that backup is encrypted with the screen lock; nothing promises it ("What Hatch may do" says the lock is needed). A passphrase was left out: people choose weak ones and forget them. Phone and code both lost: nobody can open the backup, and Hatch says so when it is turned on.
- **Restore:** first run and Hatch's settings, *Restore from a backup*. Everything is fetched and checked beside what is there; then Hatch ends and a plain screen in a process of its own (`RestoreActivity`, no React, no engine, "Putting your apps in place") puts it in place with renames only, while nothing else of Hatch runs, and opens Hatch. Hatch's own start only looks at one small file: Android ends a start that takes long. When a restore is to be carried out it goes to that screen at once, also when Android started Hatch in the background. Cut short, the next go goes on, the counting of files too; if a rename fails, everything goes back. Before the first move it proves that both folders can be written to and that there is room; if not, Hatch opens as it was and Hatch's settings says what is needed, with *Try again* and *Don't do it*. It also looks whether everything it is about to put in place is still there, by the count and app ids in its plan: other apps can delete from shared storage. If not, nothing moves, and Hatch's settings names what was deleted. If neither the way on nor the way back can be finished halfway, Hatch does not open on that and does not end either: the same screen says what happened, with *Allow files*, *Try again* and *Choose another home app*, and goes on by itself once access or room is back. Meanwhile none of Hatch's own services and receivers run, apart from the self-update (`HatchComponents`). Two processes never move things at once: the one before is ended and waited for. Apps from other people are signed out after a restore, each by itself; one that fails is named in Hatch's settings and tried again. Deleting waits until Hatch has started and runs in the background, and never happens while an app is missing that the restore put there (one the person removed does not count). From Hatch's settings it always says what is replaced and asks, the built-in apps' data included; on the first screen only when something is there already. What was there is kept for 7 days with *Go back to before*; what going back moves away is kept as long, in `.before-restore`. Each copy has 7 days of its own. Hatch's settings shows what they take and *Delete the copies*, which first names the apps that are only there; that also works while an app is missing. A second restore within those days keeps the first one's: before is how the phone was before any of them.
- **Received stays received.** What this phone knows wins over what the backup says; an app that neither knows is locked like one from someone else; grants never come back. A backup somebody else made, with its code, cannot be told from one's own, so the screen names the phone, date and apps and says to restore only one's own.
- **Records and groups:** the data engine's store is never copied. The same device alive on two phones would write two versions of one log, which cannot be mended. The backup holds the records; a restored phone is a new device. Data of the person alone gets new keys. A shared group is joined again, to use or only to look as before, through a group invite made for this (180 days), when a member's phone is on; until then it can be read. *Start again* makes a new group from what this phone had. The old phone stays in the group's list, rights of the group's creator do not move, links to one's own apps are made anew, and app passwords are asked again.
- **Home:** Android apps still coming from the Play Store keep their places for 14 days (`waiting` in layout.json). Widgets have to be added again on a new phone: Android gives them out per phone.

### Keep the engine alive on Samsung

- hatchd holds `termux-wake-lock` while a build runs.
- Hatch and Termux are both exempt from battery optimisation and listed under **Never sleeping apps**, asked with the first automation (§5) and in "What Hatch may do".
- The Hatch shell itself (home and background instances) is exempt too, so One UI doesn't kill the launcher.

---

## 14. Website: hatch.mempoolsurfer.com

The owner runs **mempoolsurfer.com**, a single landing page listing his apps: Vaultrix, Tally, Evident, Foyer, and others. Each app lives on its own subdomain, and each card has a name, a one-line description, and a **⊢ claim** ("⊢ is the logician's turnstile: 'it is provable that'"). The tone is terse, dry and precise. The site is plain HTML, served by Caddy from one small machine. Hatch gets a page there too; the Design & Voice agent owns it.

**Deliverables, in the repo under `site/`**
1. **`site/index.html`:** a small, self-contained explainer page for `hatch.mempoolsurfer.com`. Plain HTML and CSS with no framework, fast on a phone, with light and dark modes. It contains:
   - the name and the one-line pitch;
   - a ⊢ claim that's actually true of Hatch (e.g. "every app you make can be undone, one change at a time");
   - a small animated visual of the Hatch bar's wave, with an app icon appearing;
   - how it works, in 3–4 short steps, including that you can reshape the home screen itself;
   - three example prompts;
   - sharing with the phone next to you;
   - the plain facts: Android only, it builds on your own Claude subscription, and it's early;
   - a *Download for Android* button pointing at the `latest` GitHub release;
   - a footer matching the main site's ("Built and kept by…").

   Use the app's voice, made a little drier to fit the main site.
2. **`site/card.html`:** the card for the mempoolsurfer.com landing page: name, one-line description and a ⊢ claim, linking to the subdomain. Read the live landing page's HTML first, and match the existing cards' markup exactly.

**Timing and scope**
- Build it once A2 works, so the page describes something real. Keep its status line current.
- Deploying is the owner's job: the Caddy config for the `hatch` subdomain, copying the files to the server, and adding the card. Don't attempt it. Note in `PROGRESS.md` whenever the page changes.
