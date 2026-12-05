# Hatch design language

Normal Android, unbelievably good. Hatch should look like a clean Pixel launcher
that happens to make apps. Material 3, Material You colours from the wallpaper,
system font, native motion. One AI element, the Hatch bar, and one signature
visual, the wave.

Every number here lives in `design/tokens.ts`. If this page and that file ever
disagree, the file wins. Engineering pastes it into `packages/kit`.

Few tokens, used everywhere: 6 spacing steps, 4 radii, 6 type roles, 4 elevation
levels, 3 durations, 3 springs.

---

## 1. Colour

- **Source:** Android's Material You system palette (wallpaper colours) on
  Android 12+. Scheme variant: **TonalSpot** (the Pixel default).
- **Fallback seed:** `#1F9E89` (jade-teal) when no system palette is available.
  TonalSpot gives `primary` `#056B5B` light / `#84D6C3` dark: contrast 6.1:1 and
  10.9:1 on `surface`, hue 180, well clear of amber `attention` (hue 79 to 94)
  and `error` red (hue 25).
- **Only role names in code.** Never hex values in kit components or mini-apps.
  Roles: the standard M3 set (`primary`, `onPrimary`, `primaryContainer`,
  `secondary...`, `tertiary...`, `error...`, `surface`, `surfaceContainer*`,
  `onSurface`, `onSurfaceVariant`, `outline`, `outlineVariant`).
- **One Hatch extension: `attention`** (amber), for the bar's "Needs you" state
  only. Generated from seed `#F2A900`, harmonized to `primary`. Fallback values
  are in `tokens.ts`.
- **Light and dark:** follow the system setting, switch live, no restart.
  `theme.json` `mode` can pin one. Dark uses the M3 dark scheme as is: no pure
  black, no custom greys.
- **Where colour goes:** surfaces stay calm (`surface`, `surfaceContainer*`).
  Colour is for the one main action on a screen (`primary`), selected things
  (`secondaryContainer`) and the wave. A screen with three coloured buttons is
  a screen that needs fewer buttons.

## 2. Type

System default font (respects the user's font choice and font size).

| Role | Size / line | Weight | Used for |
|---|---|---|---|
| `display` | 36 / 44 | 400 | Onboarding headlines, big numbers in apps (a total, a score) |
| `headline` | 28 / 36 | 400 | Screen titles when there is no app bar, empty-state titles |
| `title` | 22 / 28 | 400 | App bar titles, sheet and dialog titles |
| `body` | 16 / 24 | 400 | Everything people read, including the bar's status line |
| `label` | 14 / 20 | 500 | Buttons, chips, tabs, list secondary text |
| `small` | 12 / 16 | 500 | Icon labels on home, captions, timestamps |

Rules: sentence case everywhere. Numbers that change (prices, timers, scores)
use tabular figures (`fontVariant: ['tabular-nums']`). Never below 12 sp.

## 3. Space, shape, elevation

- **Spacing (dp):** `xs 4`, `sm 8`, `md 12`, `lg 16`, `xl 24`, `xxl 32`.
  Screen edge padding is `lg`. Between sections `xl`. Inside cards `lg`.
- **Radii (dp):** `sm 8` (chips, small buttons, text fields), `md 16` (cards,
  list groups, widgets), `lg 28` (sheets, dialogs, onboarding panels),
  `full` (buttons, the Hatch bar, FAB, search).
- **Elevation:** tonal first, shadow second.

| Level | Surface role | Android elevation | Used for |
|---|---|---|---|
| 0 | `surface` | 0 | Screen background |
| 1 | `surfaceContainerLow` | 1 | Cards, list groups |
| 2 | `surfaceContainer` | 3 | Hatch bar (expanded), FAB, app bar when scrolled |
| 3 | `surfaceContainerHigh` | 6 | Sheets, dialogs, menus |

- **Touch targets:** at least 48 x 48 dp, always, even when the visual is smaller.
- **Icons:** Material Symbols Rounded, 24 dp, weight 400, outlined; filled
  when selected. (If the shell ships only Material Community Icons, use those,
  outlined variants.)

## 4. Motion

Motion explains where something came from and where it went. It never decorates
for its own sake, with one exception: the wave, which shows Hatch is alive.

| Token | Value | Used for |
|---|---|---|
| `short` | 150 ms | Fades, colour changes, chip appear/disappear, ripples |
| `medium` | 300 ms | Bar expand/collapse, sheet open, list item enter |
| `long` | 500 ms | Onboarding screen changes, Done pulse sequence, app open from icon |

| Easing | Bezier | Used for |
|---|---|---|
| `emphasized` | 0.2, 0, 0, 1 | Default for anything that moves |
| `emphasizedDecelerate` | 0.05, 0.7, 0.1, 1 | Things arriving (sheet opening, toast in) |
| `emphasizedAccelerate` | 0.3, 0, 0.8, 0.15 | Things leaving (sheet closing, toast out) |
| `standard` | 0.2, 0, 0, 1 | Small utility moves (switch thumb, chip select) |

Springs (Reanimated `withSpring`, mass 1):

| Spring | Stiffness / damping | Used for |
|---|---|---|
| `spatial` | 380 / 31 | Anything that follows a finger and lets go: bar expand, sheet drag release, icon drag drop |
| `spatialFast` | 800 / 51 | Small fast moves: chip press, icon press scale |
| `effects` | 1600 / 80 | Opacity and colour driven by gestures (no bounce) |

Rules:
- Gesture-driven motion uses springs; everything else uses durations.
- Press feedback: scale to 0.96 with `spatialFast`, plus the Android ripple.
- Lists: new items fade and slide up 8 dp over `medium`. Nothing staggers more
  than 3 items.
- Respect "Remove animations" in Android settings: durations become 0, the wave
  stays still (draw it frozen at its current shape), Done shows the pulse as a
  plain colour flash.

---

## 5. The Hatch bar

One pill, bottom centre, same everywhere. Drawn by the host above the mini-app.

### 5.1 Geometry

- **Bottom:** `bottomGap` 8 dp above the navigation inset. Never inside the
  gesture area.
- **Idle:** 40 dp tall, 168 dp wide on home, 96 dp wide in a mini-app,
  radius `full`. Touch target 48 dp tall.
- **Expanded:** 56 dp tall, screen width minus 16 dp each side, radius `full`,
  surface `surfaceContainerHigh`, elevation 2.
- **Reserve:** `useHatchBarInset()` returns navigation inset + 64 dp. Constant
  while the bar is `auto`, so app content never jumps when the bar changes
  state. With `"bar": "hidden"` it returns the navigation inset only.
- **Expand/collapse:** width and height animate together with the `spatial`
  spring, from the bar's centre bottom. Content inside cross-fades over `short`.

### 5.2 The wave

Drawn in Skia, inside the pill, clipped to the pill shape. Three stroked sine
layers on one shared centre line. Each frame, for each layer:

```
y(x, t) = cy + A * amp * env(x) * sin(2*pi * (k * x / W - speed * t) + phase)
env(x)  = sin(pi * x / W) ^ 1.5        // tapers to zero at both ends
```

`W` is the pill width minus 16 dp at each end. Sample every 4 dp, connect with
`lineTo`, stroke with round caps. Positive `speed` moves crests left to right.

| Layer | Colour role | Alpha | k (cycles across W) | speed (cycles/s) | amp | phase | stroke |
|---|---|---|---|---|---|---|---|
| 1 (front) | `primary` | 1.0 | 1.5 | 0.35 | 1.0 | 0 | 2.5 dp |
| 2 | `tertiary` | 0.7 | 2.2 | 0.50 | 0.7 | 2.1 | 2.0 dp |
| 3 (back) | `secondary` | 0.45 | 0.9 | 0.22 | 0.5 | 4.2 | 2.0 dp |

Draw order: 3, 2, 1. Blend: normal (src-over). When text sits on the wave
(status line, live words), multiply every layer's alpha by 0.45 so the text
always reads first.

`A` (dp) and a speed multiplier come from the state:

- **Working:** `A = 5`, breathing `A * (1 + 0.15 * sin(2*pi * t / 2.4 s))`.
- **Listening:** mic level drives it (5.4).
- **Step kick:** every `tool` event from hatchd adds to a shared `boost`:
  `boost = min(boost + 1.5, 2.0)`, and `boost` decays each frame as
  `boost *= exp(-dt / 600 ms)`. Effect: `speed *= 1 + boost`,
  `A *= 1 + 0.3 * boost`. So one step is a visible quickening that settles in
  about a second; a burst of steps holds the wave lively without going wild.
- **Hero size** (onboarding): 160 dp tall, `A = 40`, same layers and maths.

Implementation note: drive time from Skia's frame clock or a Reanimated frame
callback; build the three paths in one `useDerivedValue` worklet. Level and
boost live in shared values so the JS thread never touches a frame.

### 5.2a Resting: the living line (inside apps)

After 3 s untouched inside an app, the pill collapses into a tiny piece of the
Hatch wave that keeps breathing. It says "Hatch is here" without taking space.

- **Shape:** front layer only (`primary`), 56 dp long, `A = 1.5` dp, `k = 1`
  (one gentle crest), `speed = 0.12` cycles/s drifting left to right, same
  `env(x)` taper so the ends fade to points. Stroke 2 dp, round caps.
- **Glow:** the same path drawn first with a 6 dp stroke at 22 % alpha and a
  Skia `BlurMask` (normal, sigma 3 dp). Whole line at 70 % opacity.
- **Position:** horizontally centred; the 72 x 24 dp canvas sits 16 dp above
  the top of the navigation inset, so there is always a clear gap above
  Android's gesture handle.
- **Never a second gesture bar:** it is coloured, wavy, moving and shorter than
  the handle; the handle is flat, grey and still.
- **Back to the pill:** any touch within 48 dp morphs it back (300 ms): the line
  stretches to the pill width while the pill fill fades in.
- **Cost:** one small canvas (72 x 24 dp), two paths of about 15 points, one
  blur. Rebuild only the path each frame; reuse the `Paint` objects. If the S23
  shows any frame drops or battery drain from the always-on loop (needs
  measuring), drop the glow to the plain 6 dp stroke without blur first.
- **Remove animations on:** the line is drawn still.

### 5.3 States

| State | Look | Motion | Haptic |
|---|---|---|---|
| **Idle (home)** | 168 x 40 pill. Fill `surfaceContainerHigh` at 40 %, label "Ask Hatch" in `label` / `onSurface` at full opacity, small Hatch mark (3 short static wave strokes) at left. Background blur behind the pill so the label reads on any wallpaper. | Still. | - |
| **Idle (in an app)** | 96 x 40 pill, mark only, fill at 40 %. | After 3 s untouched, the pill morphs (300 ms, `emphasized`) into **Resting** (5.2a): a short living wave line. Any touch within 48 dp of it brings the pill back. | - |
| **Typing** | Expanded. Text field fills the pill: placeholder in `onSurfaceVariant`, mic button at right (becomes a send arrow in `primary` once there is text). Keyboard up; the bar rides on top of the keyboard. Example chips (on home, empty) sit 8 dp above the bar. | Expand on the `spatial` spring. No wave. | `expand` |
| **Listening** | Expanded. Mic glyph left in `primary`. Live partial words centred in `body`, single line, newest words win (text scrolls left). Wave behind. | Wave driven by mic level. Dragging the finger 64 dp away turns the pill `surfaceContainerHighest` and shows "Let go to cancel". | `talkStart` on start, `talkSend` on release |
| **Choosing** | Expanded. A short question and two chips ("Make a new app" / "Change my home screen"). | Chips fade in over `short`. Wave paused at low amplitude. | - |
| **Working** | Expanded. One-line status in `body` / `onSurface`, ellipsized at 40 chars. Wave behind at 45 % alpha. | Wave flows left to right, breathing; quickens on each step. Status line changes cross-fade over `short`, no more than once per 1.2 s so it stays readable. | - |
| **Done** | Expanded, wave resolves to one bright pulse, then collapse. | See timeline below. | `done` (at the start of the pulse) |
| **Undo chip** | After Done: a tonal chip "Undo" (`secondaryContainer`, radius `sm`) 8 dp above the idle bar, for 10 s. | Fades in `short`, out `short`. | `undo` when tapped |
| **Needs you** | Expanded, fill `attentionContainer`, text `onAttentionContainer`, one short line ("Sign in to Claude"). Tapping it does the fix. | One soft pulse: scale 1 to 1.03 to 1 over 600 ms (`emphasized`) and the fill brightens 10 % and back. No wave. | `needsYou` |
| **Error** | Expanded, fill `errorContainer`, text `onErrorContainer`, for 2 s. Then, if auto-fix runs, becomes Working with "Fixing it…". Otherwise collapses to idle. | None. | `error` |
| **Point-at** | See 5.5. | | `pointEnter`, `pointTarget` |

Done timeline (total about 1 s):

1. **Settle, 0 to 280 ms:** `A` eases to 0 (`emphasizedAccelerate`), speeds ease
   to 0, layers 2 and 3 fade out. The front layer becomes a flat line.
2. **Pulse, 280 to 680 ms:** the line's stroke grows 2.5 to 4 dp and back,
   alpha 1 to 0, while the pill fill gets a `primary` overlay at 0 to 24 % to 0.
   Haptic `done` fires at 280 ms.
3. **Collapse, 680 to 1030 ms:** pill shrinks to idle (`spatial` spring, about
   350 ms). The Undo chip appears as it lands.

If the request created a new app, that app is already open by now (it opens on
its first good version, with the bar in Working); Done plays inside it.

### 5.4 Mic level mapping

Input: `onRmsChanged(rmsDb)` from Android's `SpeechRecognizer`.

```
raw   = clamp((rmsDb - floorDb) / (ceilDb - floorDb), 0, 1)   // floor -2, ceil 10
level = raw ^ 0.6                                              // lifts quiet speech
smooth toward level: tau 50 ms when rising, 200 ms when falling
A     = 2 + 12 * level                                         // dp, 2 = calm line when silent
speed = layer.speed * (1 + level)
```

`floorDb` and `ceilDb` are starting values: needs measuring on the S23 with a
normal speaking voice at arm's length, then put the measured values in
`tokens.ts`.

### 5.5 Point-at mode

- Long-press the bar, then drag up onto the screen. At 24 dp above the bar the
  finger becomes a crosshair: a 32 dp ring, 2 dp `primary` stroke, with a 4 dp
  dot, drawn 56 dp above the finger so the finger never hides it.
- Under the crosshair, the nearest kit component gets an outline: 2 dp
  `primary`, radius = the element's own radius + 4 dp, 4 dp outside its bounds,
  with a scrim of `scrim` at 12 % over everything else.
- A small label chip above the outline names it in plain words: "this button",
  "this list", "this text", "this card".
- Release: the outline stays, the bar opens in Typing with the placeholder
  "What should change here?". Hold-to-talk works too.
- Haptics: `pointEnter` when the crosshair appears, `pointTarget` each time it
  lands on a new element.

### 5.6 Gestures, recap

| Gesture | Result |
|---|---|
| Tap | Typing. (In Working: opens the conversation sheet to watch live.) |
| Press and hold (250 ms) | Listening; release sends, drag away cancels |
| Swipe up on the bar | Conversation sheet; on home, "Recently made" |
| Long-press, drag onto screen | Point-at |
| Two-finger long-press anywhere in an app | Same as tap |
| Hold 3 s on home | Safe-mode menu (`safeMode` haptic at 3 s) |

### 5.7 Haptics

Respect the system "Touch feedback" setting. Prefer Android
`View.performHapticFeedback` constants (crisp on the S23); fall back to
`expo-haptics` (verify which Android constants the pinned version exposes).

| Event | Android constant | expo-haptics fallback |
|---|---|---|
| Bar expands | `CLOCK_TICK` | impact light |
| Talk starts / sent | `GESTURE_START` / `GESTURE_END` | impact light |
| Done | `CONFIRM` | two light impacts 90 ms apart |
| Needs you | `CONTEXT_CLICK` | impact soft |
| Error | `REJECT` | notification error |
| Point-at enter / new target | `LONG_PRESS` / `SEGMENT_TICK` | impact medium / selection |
| Undo tapped | `CLOCK_TICK` | impact light |
| Safe-mode hold reached | `LONG_PRESS` | impact heavy |

Nothing else in the Hatch chrome buzzes. Claude's steps do not buzz.

---

## 6. Other host surfaces

- **Conversation sheet:** bottom sheet, radius `lg` top corners,
  `surfaceContainerHigh`, drag handle. Owner messages right-aligned in
  `primaryContainer` bubbles (radius `md`); Claude's replies left-aligned plain
  `body` text, no bubble. Steps collapse into one `label` line in
  `onSurfaceVariant` ("Changed the main screen · 3 edits"). Each turn has a text
  button "Go back to here". While running: live text plus a tonal "Stop" button.
  Top row: app name (`title`) and "New conversation" (text button).
- **History:** the same sheet, list only: one row per change, the request in
  `body`, time in `small`, "Go back to here" trailing.
- **Crash screen** (any mini-app): `EmptyState` layout centred: headline, one
  line of body, filled "Undo last change", tonal "Fix it". Never a stack trace.
- **Safe-mode banner:** a `Card` at the top of the fallback home, level 1, with
  the message and three buttons: filled "Undo last change", tonal "Fix it",
  text "Reset home".
- **Ask dialogs** (share, permissions): M3 `Dialog`, radius `lg`, app icon 48 dp
  at top, `title`, then buttons. Primary choice is the filled one.

---

## 7. Home screen (default `home` mini-app)

Top to bottom:

1. Status bar (transparent, wallpaper shows through).
2. **At a Glance:** date in `title` and weather (when available) in `body`,
   `onSurface` with a soft text shadow, `lg` from the left edge, `xl` below the
   status bar.
3. **App grid:** 4 columns x 5 rows per page, horizontal pages. Cell: 56 dp
   icon, 4 dp gap, label in `small`, one line, ellipsized, centred,
   white-on-wallpaper with a soft shadow (Pixel style), or `onSurface` if the
   user turns on a home background.
4. **Page dots:** 6 dp dots, `onSurface` 100 % current, 40 % others.
5. **Dock:** 4 icons, no labels, no background panel (Pixel style).
6. **Hatch bar** (idle, "Ask Hatch").

- **Mini-app badge:** 16 dp circle at the icon's bottom right, `primaryContainer`
  fill with the Hatch mark in `onPrimaryContainer`, 2 dp ring in `surface`.
- **Notification dots:** 8 dp `tertiary` dot at the icon's top right.
- **Drawer:** swipe up on empty space. Full-screen `surface` at 96 %, 4-column
  alphabetical grid, letter headers in `label` `primary`. The Hatch bar is the
  search: typing filters the drawer live; the last row is always
  "Make: <what you typed>".
- **Folders:** open as a card (radius `lg`, `surfaceContainerHigh`) over a 32 %
  `scrim`, 3 columns, editable name at top in `title`.
- **Long-press menu:** M3 menu (level 3, radius `md`), with shortcuts on top
  and actions below. Mini-apps: Change it, Send to nearby phone, History,
  Delete.
- **Icons:** system adaptive icon shape (whatever the phone uses), themed
  (monochrome) icons when the user has them on.

## 8. Mini-app icons

Used when `app.json` has no image `icon`.

- Shape: the system's adaptive icon shape.
- **Background:** the app's `color`, as its tone 90 (light) / tone 30 (dark).
- **Foreground**, one of:
  - a Material Symbols glyph, if `app.json` `icon` is a symbol name (e.g.
    `"calculate"`), at 50 % of the icon size; or
  - the first letter of the name, weight 600, cap height 44 % of the icon.
- Foreground colour: the same hue at tone 30 (light) / tone 90 (dark).
- Themed icons on: background `primaryContainer`, foreground
  `onPrimaryContainer`, like every other themed icon.
- No gradients, no shadows, no outlines. Flat and calm, so they sit next to
  Gmail and Maps without shouting.

`miniapp-CLAUDE.md` tells Claude to set `icon` to a fitting symbol name and
`color` to a hex hue that suits the app, so most apps get a glyph, not a letter.

## 9. Onboarding look

- Full-screen `surface`, wallpaper colours in the scheme from the first frame.
- Hero wave (160 dp tall) in the upper third on every screen. It is the thread:
  it carries over between screens without restarting.
- One `display` line, at most two `body` lines, one filled button at the
  bottom (full width minus `lg` each side, 56 dp tall). Optional text button
  ("Skip") above it.
- Progress: 8 dots, 6 dp, centred above the button.
- Screen change: content slides 24 dp and cross-fades over `long`,
  `emphasized`; the wave stays put.
- **Progress in the wave** (engine download and setup): layers are drawn up to
  `x = progress * W`; the rest of the line is flat at 30 % alpha. No percentage
  numbers.
- **Success moment** ("You're in ✓"): the Done pulse at hero size plus the
  `done` haptic.

## 10. `theme.json` (restyle everything by asking)

`/sdcard/Hatch/theme.json` holds a few overrides, read by the kit (type
`ThemeOverrides` in `tokens.ts`):

| Key | Values | "Make everything…" |
|---|---|---|
| `mode` | auto, light, dark | "…dark" |
| `seed` | hex | "…green" (replaces wallpaper colours) |
| `colorfulness` | calm, default, vivid, wild | "…more colourful" / "…calmer" |
| `roundness` | 0 to 2 (multiplies radii) | "…rounder" (1.5) / "…squarer" (0.5) |
| `density` | compact, default, roomy | "…denser" / "…roomier" |
| `textScale` | 0.85 to 1.3 | "…bigger text" |
| `fontFamily` | a shipped or system font | "…use a different font" |

Nothing else is overridable. That keeps every app consistent after any request.

---

## 11. Five-second check

Every screen was checked against: would someone who has never coded understand
it in five seconds? What that removed:

- No progress logs, percentages, file names or step names anywhere outside
  Settings, Developer.
- No "version", "history graph" or diff views: History is a list of what you
  asked for, with "Go back to here".
- No state the user must decode by colour alone: Needs you and Error always
  carry words.
- No icon-only buttons in the Hatch chrome except the mic and send arrow, which
  everyone already knows.
- Point-at says "this button", never a component name.

---

## 12. Owner decisions 2026-12-05

1. **Example prompts:** keep both two-phone prompts, Rock paper scissors and
   Pong, beside the everyday and silly ones. Both stay hidden until
   `hatch.nearby` ships.
2. **Resting bar in apps:** a short, living wave line with a soft glow, 16 dp
   above the navigation inset (5.2a). Replaces the plain 20 % line.
3. **"Pro or Max plan" copy** stays; engineering verifies it before A2.
4. **Mic range** (-2 to 10 dB) stays a starting value, measured on the S23 in A5.
5. **Fallback seed** is jade-teal `#1F9E89`. Checked in light and dark: reads
   well and stays distinct from amber and red, so no shade change was needed.
