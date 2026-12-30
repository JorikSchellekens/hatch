# Hatch design language

How it should feel, the bars every screen is held to and the work list: [POLISH.md](POLISH.md).

Normal Android, unbelievably good. Hatch should look like a clean Pixel launcher
that happens to make apps. Material 3, Material You colours from the wallpaper,
system font, native motion. One AI element, the Hatch bar, and one signature
visual, the wave.

Every number here lives in `design/tokens.ts`. If this page and that file ever
disagree, the file wins. Engineering pastes it into `packages/kit`.

Few tokens, used everywhere: 6 spacing steps, 4 radii, 7 type roles, 4 elevation
levels, 3 durations, 4 springs.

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
  `theme.json` `mode` can pin one. Surfaces and text are our own neutral
  greys in both modes (`CRISP_LIGHT`, `CRISP_DARK` in the kit's `theme.tsx`);
  the accents come from the scheme.
- **On the wallpaper:** `useWallpaperInk()`: white with a soft shadow, or dark
  ink and no scrims when Android says the wallpaper is pale enough
  (`supportsDarkText`). Text, page dots, the resting bar and the status bar follow it.
- **Where colour goes:** surfaces stay calm (`surface`, `surfaceContainer*`).
  Colour is for the one main action on a screen (`primary`), selected things
  (`secondaryContainer`) and the wave. A screen with three coloured buttons is
  a screen that needs fewer buttons.

## 2. Type

System default font (respects the user's font choice and font size).

| Role | Size / line | Weight | Used for |
|---|---|---|---|
| `hero` | 52 / 58 | 700 | The one number an app is about |
| `display` | 34 / 40 | 700 | Onboarding headlines, big numbers, the date on home (600) |
| `headline` | 24 / 30 | 600 | Screen titles when there is no app bar, empty-state titles |
| `title` | 18 / 24 | 600 | App bar titles, sheet and dialog titles |
| `body` | 16 / 24 | 400 | Everything people read, including the bar's status line |
| `label` | 13 / 18 | 600 | Buttons, chips, tabs, list secondary text |
| `small` | 12 / 16 | 500 | Icon names, captions, timestamps |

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
| `spatial` | 380 / 31 | After a flick or a drop: the drawer, a sheet let go, an icon dropped |
| `settle` | 380 / 39 | After a tap, no bounce: the bar changing shape, a folder or sheet opening |
| `spatialFast` | 800 / 51 | Small fast moves: chip press, icon press scale |
| `effects` | 1600 / 80 | Opacity and colour driven by gestures (no bounce) |

Rules:
- Gesture-driven motion uses springs; everything else uses durations.
- Anything on a spring can be caught and turned round, from where it is and at the speed it has.
- Press feedback from the first frame, on `spatialFast`: icons to 0.92, controls to 0.97 (`motion.press`), plus
  the Android ripple. With reduced motion it dims instead.
- What rides on the keyboard uses `useKeyboardInset` and `useKeyboardRide`: Android's own 200 ms and its two curves
  (`motion.keyboard`). Never React Native's keyboard events.
- Under a `GestureDetector` the view tree stays the same between states: move transform and opacity on views that
  stay mounted, and give the detector's parent `collapsable={false}`.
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
- **Expand/collapse:** width and height animate together with the `settle`
  spring, from the bar's centre bottom. Colour follows on `effects`. Content inside cross-fades over `short`.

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

Draw order: 3, 2, 1. Blend: normal (src-over). In the Hatch bar the centre
line runs along the pill's **lower edge**, `cy = h - 10`, so the text above it
never looks crossed out; multiply every layer's alpha by 0.7 there. The
onboarding hero wave keeps `cy = h / 2`.

`A` (dp) and a speed multiplier come from the state:

- **Working:** `A = 4`, breathing `A * (1 + 0.15 * sin(2*pi * t / 2.4 s))`.
- **Listening:** mic level drives it (5.4).
- **Step kick:** every `tool` event from hatchd adds to a shared `boost`:
  `boost = min(boost + 1.5, 2.0)`, and `boost` decays each frame as
  `boost *= exp(-dt / 600 ms)`. Effect: `speed *= 1 + boost`,
  `A *= 1 + 0.3 * boost`. So one step is a visible quickening that settles in
  about a second; a burst of steps holds the wave lively without going wild.
- **Hero size** (onboarding): 160 dp tall, `A = 40`, same layers and maths.
- **Spark (one per step):** every `tool` event also sends one `primary` dot
  (3 dp radius, soft 8 to 10 dp radial-gradient glow, not a BlurMask) along the
  front layer's curve from the left end to the right end in 900 ms (x eases
  out, quadratic). Alpha follows `sin(pi * p)`. At most 4 sparks live at once;
  more steps only add to the kick. Steps never buzz. Tokens `wave.spark`.

Implementation note: drive time from Skia's frame clock or a Reanimated frame
callback; build the three paths in one `useDerivedValue` worklet. Level and
boost live in shared values so the JS thread never touches a frame.

### 5.2a Resting: the living line (inside apps)

After 3 s untouched inside an app, the pill collapses into a tiny piece of the
Hatch wave that comes to rest. It says "Hatch is here" without taking space.

- **Shape:** front layer only (`primary`), 56 dp long, `A = 1.5` dp, `k = 1`
  (one gentle crest), `speed = 0.12` cycles/s drifting left to right, same
  `env(x)` taper so the ends fade to points. Stroke 2 dp, round caps.
- **Glow:** the same path drawn first with a 6 dp stroke at 22 % alpha and a
  Skia `BlurMask` (normal, sigma 3 dp). Whole line at 70 % opacity.
- **Position:** horizontally centred; the 72 x 24 dp canvas sits 16 dp above
  the top of the navigation inset, so there is always a clear gap above
  Android's gesture handle.
- **Backdrop (owner report, build 108):** a full-width fade from the surface
  colour sits under the line, exactly the bar reserve tall (navigation inset +
  64 dp): solid (`bar.restScrim` in home's ui.json, default 92 %) from the
  screen bottom to the top of the line's canvas, then fading to clear over the
  last 24 dp. App content that scrolls under the line fades out instead of
  being crossed by it (a bare line over text read as strikethrough). It fades
  in and out with the line and never takes touches.
- **Motion (owner, 2026-12-18):** the line moves only while Hatch works or
  listens. When the pill becomes the line it starts in motion, slows to a stop
  and then draws nothing (`app/src/bar/lineMoves.ts`). It is also still while
  its window is not in front.
- **Never a second gesture bar:** it is coloured, wavy and shorter than the
  handle; the handle is flat and grey.
- **The line is the bar (owner, 2026-12-06):** its touch area (the 72 dp canvas
  plus 48 dp on each side, 48 dp tall) takes the bar's own gestures directly.
  A tap opens Typing; a press and hold starts the charge from the touch point
  and Listening at 250 ms. The morph back to the pill (300 ms: the line
  stretches to the pill width while the pill fill fades in) is part of that
  press, never a separate first touch. A touch in the app near the line (within
  48 dp) still wakes the pill.
- **Cost:** one small canvas (72 x 24 dp), two paths of about 15 points, one
  blur. Rebuild only the path each frame; reuse the `Paint` objects. If the S23
  shows any frame drops or battery drain from the always-on loop (needs
  measuring), drop the glow to the plain 6 dp stroke without blur first.
- **Remove animations on:** the line is drawn still.

### 5.3 States

| State | Look | Motion | Haptic |
|---|---|---|---|
| **Idle (home)** | 168 x 40 pill of smoked glass: near black (white on a pale wallpaper) at 40 % (`home/ui.json` `idleOpacity`) with a hairline edge. Label "Ask Hatch" in `label` and the small Hatch mark, both in the wallpaper's ink at full opacity. | Still. | - |
| **Idle (in an app)** | 96 x 40 pill, mark only, fill at 40 %. | After 3 s untouched, the pill morphs (300 ms, `emphasized`) into **Resting** (5.2a): a short living wave line. Any touch within 48 dp of it brings the pill back. | - |
| **Typing** | Expanded. Text field fills the pill: placeholder in `onSurfaceVariant`, mic button at right (becomes a send arrow in `primary` once there is text). Keyboard up; the bar rides on top of the keyboard. Example chips (on home, empty) sit 8 dp above the bar. | Expand on the `spatial` spring. No wave. | `expand` |
| **Listening** | Expanded, **tinted `primaryContainer`** so it never looks like Working. Header line: mic glyph and "Listening" in `primary`, and at the right what ends it ("Let go to send", or "Tap to send" when no finger is down). Below: every word heard so far in `body`, growing the pill up to 4 lines, then older lines scroll up ("Talk now" before any words). Wave on the lower edge, `A = 2 + 7 * level`. Before it: the **hold charge**, a `primaryContainer` circle growing from the touch point to 2.4 x the pill width over 250 ms (linear). Behind the bar: the **voice glow**, a 220 dp radial gradient at the screen's bottom edge (`primary` 34 %, `tertiary` 14 %, transparent), opacity `0.2 + 0.8 * level`. | Wave driven by mic level. Sliding 64 dp sideways turns the pill `surfaceContainerHighest` and shows "Let go to cancel". In an app, dragging up more than 24 dp above the pill enters point-at while listening carries on. | `talkStart` on start, `talkSend` on release |
| **Heard (review)** | After release: the same words on a `surfaceContainerHigh` pill, header "Sending…" ("Catching your last words…" for up to 2 s first) and "Tap to change", a send button at the right, and a 2 dp `primary` line along the bottom that drains over 1.5 s; then it sends. A hold that ended without the person choosing (app left, 10 minute cap, touch taken by the system) reads "Stopped listening" and waits: nothing is sent until they tap send or change the words. | The drain is a real countdown. | none |
| **Choosing** | Expanded. A short question; the answers as chips on a card above, and under them, apart and quiet, "Stop the change": it ends all of it, where No only leaves out the extra part. The sheet shows the same three. | Card fades in over `short`. Wave paused at low amplitude. | - |
| **Working** | Expanded. One-line status in `body` / `onSurface`, ellipsized at 40 chars. Wave on the lower edge at 70 % alpha. When the request makes a new app, the lead shows the app's 26 dp icon tile. | Wave flows left to right, breathing; quickens and sends a spark on each step. Status lines **roll**: the new one enters from 10 dp below over `medium` (`emphasizedDecelerate`), the old one leaves 10 dp up over `short` (`emphasizedAccelerate`). Each line stays at least 1.2 s; only the newest waiting line is shown. While auto-fix runs: plain Working "Fixing a small problem…", no red and no haptic. | - |
| **Done** | Expanded: settle, sweep, check, hold, collapse. | See timeline below. | `done` (at the start of the sweep) |
| **Undo** | After a change, for 10 s, the idle pill is 92 dp wider and holds an Undo chip (84 x 32, `secondaryContainer`, radius `full`, undo icon + "Undo") at its right end. A 2 dp line (`onSecondaryContainer` 50 %) along the chip's bottom drains right to left, linearly, over 10 s. The mark side keeps its 48 dp target (tap to type, hold to talk). Any new request removes Undo. Only for a change the owner watched finish (this screen in front when Done arrived): a change that finished while they were elsewhere gets no Done and no Undo; the ready mark, the bar's line and the notification say it. | Chip scales 0.8 to 1 on `spatialFast` and fades in over `short`, starting `short` after the pill lands. Undo runs time backwards: the wave flows right to left, then the version wash, then a `secondary` sweep right to left. | `undo` when tapped |
| **Needs you** | Expanded, fill `attentionContainer`, text `onAttentionContainer`, one short line ("Sign in to Claude"). Tapping it does the fix. **Claude needs a break:** clock icon; the wave lies down as a row of 1.6 dp dots every 9 dp on the lower edge, dots up to "time passed / time to wait" at 55 %, the rest at 16 %, the next one breathing (2.4 s). After 4 s the pill goes back to idle with an 8 dp `attention` dot at its right end; tapping it opens the detail dialog ("Tell me when it's back", "OK"). | One soft pulse: scale 1 to 1.03 to 1 over 600 ms (`emphasized`). No wave. | `needsYou` |
| **Error** | Red only when nothing more will happen by itself (auto-fix gave up, change rolled back, Claude unreachable). Fill `errorContainer`, text `onErrorContainer`; may take two lines (76 dp tall, radius 28). Stays 4 s, then idle. | None. | `error` |
| **Point-at** | See 5.5. | | `pointEnter`, `pointTarget` |

Done timeline (total about 1.8 s, so "{name} is ready" can be read):

1. **Settle, 0 to 280 ms:** `A` eases to 0 (time constant 90 ms) and the layers fade out.
2. **Sweep, 280 to 700 ms:** a band of `primary` at 22 % with a 60 dp soft
   leading edge crosses the pill left to right in 420 ms (cubic ease-out),
   fading over the last 30 %. The lead becomes a check that draws itself in
   260 ms (stroke 2.6 dp, `primary`); the content rolls to the done line.
   Haptic `done` fires at 280 ms.
3. **Hold, 700 to 1800 ms.**
4. **Collapse:** to idle on `spatial`, with Undo inside the pill when the turn
   changed something.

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

- Point-at starts from listening: hold the bar, then drag up. More than 24 dp
  above the pill top the finger becomes a crosshair: a 32 dp ring, 2 dp
  `primary` stroke, with a 4 dp dot, over a 30 % `surface` disc, drawn 56 dp
  above the finger so the finger never hides it. Listening carries on, so a
  person can talk while pointing. The voice glow fades out.
- **The thread:** a 2.5 dp line from the top centre of the pill to the
  crosshair, bowing up 20 dp at its middle, with a travelling sine (3 dp, one
  cycle per 60 dp, 0.6 cycles/s, `env` taper). Its stroke fades from `primary`
  80 % at the bar to 0 at 60 % of its length.
- Under the crosshair, the smallest kit component that contains it (8 dp
  slack) gets **one** outline for the whole gesture: 2 dp `primary`, radius =
  the element's own radius + 4 dp, 4 dp outside its bounds, with a scrim of
  `scrim` at 12 % over everything else. Its x, y, width, height and radius
  glide to each new target on `spatial`.
- A small label chip 10 dp above the outline names it in plain words: "this
  button", "this list", "this text", "this card". It moves with the outline.
- Release with words: the request is sent with the target. Release with no
  words: the outline stays, the bar opens in Typing with "What should change
  here?". Cancel: the crosshair is over nothing, or the finger drops below the
  pill's centre line.
- Haptics: `pointEnter` when the crosshair appears, `pointTarget` each time it
  lands on a new element.

### 5.6 Gestures, recap

| Gesture | Result |
|---|---|
| Tap (pill or resting line) | Typing. (In Working: opens the conversation sheet to watch live.) |
| Press and hold (250 ms, pill or resting line) | Listening; release shows the words with "Sending…" and a 1.5 s draining line, then sends (tap the words to change them); slide 64 dp sideways cancels |
| Tap while Listening | Stops and sends, like release (always works, also after the permission prompt) |
| Swipe up on the bar | Conversation sheet; on home, "Recently made" |
| Hold, then drag up onto the screen (apps) | Point-at, while listening |
| Two-finger long-press anywhere in an app | Same as tap |
| Hold 3 s on home, silent | Safe-mode menu (`safeMode` haptic at 3 s); hint "Keep holding for home options" at 1.5 s. Only when no words came, so it never collides with hold to talk. |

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
| A new app's icon lands (`born`) | `CONTEXT_CLICK` | impact light |
| A long press took hold (`hold`) / dropped (`drop`) | `LONG_PRESS` / `GESTURE_END` | impact medium / light |
| Each step of a strip or dial (`tick`) | `SEGMENT_TICK` | selection |

`done` fires at the start of the sweep. Nothing else in the Hatch chrome
buzzes: Claude's steps, sparks, the wash, the afterglow, Stop and choosing a
chip do not. Fixing has no haptic.

---

## 6. Other host surfaces

- **Conversation sheet (chat and timeline are one view):** M3 bottom sheet,
  `surfaceContainerHigh`, radius `lg` on top, drag handle, scrim 32 %. Opens
  over `long` (`emphasizedDecelerate`), closes over `medium`
  (`emphasizedAccelerate`), a drag release uses `spatial`. Top row: a 32 dp app
  icon tile, the app name (`title`) and "New conversation" (text button).
  A **timeline rail** (2 dp `outlineVariant`, 64 dp column) runs down the left;
  each turn hangs on it with a **picture of the app after that turn** (34 x 70,
  radius 7, `outlineVariant` border; taken on the phone after Done, kept in
  `<id>/.hatch/snaps/`, never sent anywhere). The newest finished turn is
  marked "Now" (`primary` border, 3 dp halo at 25 %). Each turn: the person's
  words in a `primaryContainer` bubble on the right, Claude's one or two
  sentences in plain `body`, then the steps line ("Changed the buttons · 2
  edits", tap to expand the checklist), the time (`small`) and "Go back to
  here". The live turn's rail node is a tiny live wave; steps appear one per
  line, the current one with a 16 dp live wave; a tonal Stop sits below. Stop
  throws away the half-done change ("Stopped. Your app is as it was."). Go back
  to here happens at once, no confirm: later turns dim to 45 %, a line "Back to
  how it was at {time}." becomes the new Now, the sheet closes and the bar runs
  Going back, then Done with Undo.
- **History:** the home long-press menu's History opens this same sheet for
  that app.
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
2. **At a Glance:** weekday in `label`, date in `display`, in the wallpaper's
   ink, starting at the first icon's left edge, `xl` below the status bar.
3. **App grid:** 4 columns x 5 rows per page, horizontal pages. Cell: 56 dp
   icon, 4 dp gap, label in `small`, centred, up to 32 dp wider
   than the icon, in the wallpaper's ink. One line; two for large text when the
   row has room, broken between words only.
4. **Page dots:** 6 dp dots, the wallpaper's ink, 100 % current, 40 % others.
5. **Dock:** 4 icons, no labels, no background panel: the icons keep the grid's columns.
6. **Hatch bar** (idle, "Ask Hatch").

- **Being made:** a mini-app being made shows a ring of about 29 dots
  (2.5 dp `primary`) 7 dp outside its icon, turning once every 14 s. When it
  is ready the ring closes into a solid ring over `long`, then fades over
  `medium`. The new icon arrives by the **drop flight**: a 12 dp `primary` dot
  lifts out of the bar's wave and arcs (620 ms, `emphasized`, apex 90 dp above
  the higher end and 30 dp to the side, growing 0.6 to 1.6 x) to the first free
  cell, then the icon grows out of it (scale 0 to 1 on `spatial`). Haptic `born`.
- **Working away** (owner request 2026-12-06): asked for a change and went
  somewhere else. The look lives in home/ui.json `status` (defaults below), the
  state in the Hatch engine, so it survives restarts.
  - *Working:* the "being made" ring above, on every icon of an app Claude is
    changing or making, whichever screen asked (`status.working`: `ring` or `none`).
  - *Ready:* the ring closes (as above), then a 10 dp `primary` dot with a 2 dp
    `surface` ring fades in at the icon's top left (after `long`, over
    `medium`) and stays until the app is opened once, or 12 hours (`status.ready`: `dot`,
    `ring` for a 2 dp ring 5 dp outside the icon, or `none`).
  - *Needs you:* the same mark in `attention` (amber). Never red.
  - *The bar's line* (design/READY_PILL_AUDIT.md): inside the idle pill, never
    above it, so it covers no icon in the grid or dock. The pill grows to full
    width on `spatial`; in it, the wave mark, an 8 dp lead dot (`primary`
    breathing over 2.4 s while working, `primary` ready, `attention` needs
    you), the line in `label` (COPY "Working away"), and "Open" (or "Try
    again") at the right end, styled and hit-tested like Undo. The line fades in
    and out over `short`. It names the most pressing group (needs you, then
    ready, then working); several in a group are one line. Ready and working
    lines show for `bar.awayAnnounce` (10 s) from the first moment their window
    is in front, once per piece of news, then the pill shrinks back and an 8 dp
    dot stays at its right end. A needs-you line stays until the app is opened
    or the line is put away. A slide sideways or down on the pill past
    `cancelDragDistance` puts any line or dot away (ready and needs you are
    cleared; working settles to its dot). Undo in the pill wins over the line.
    Work nobody asked for (the after-update fix) is never in the line: its
    icon's ring shows while it runs and nothing is left when it ends. A ready
    entry clears when the app is opened by any route, or after 12 hours.
    In apps, while resting a 6 dp dot sits at the resting line's right end for
    ready or needs you (`status.bar`).
  - *Outside Hatch:* one quiet notification per app ("Tip Splitter is ready",
    low importance: no sound, no pop-up), only when no Hatch screen is in front;
    opening the app removes it (`status.notify`). "In front" means a resumed window: a mini-app window
    started behind another app does not count, and a new app's first look opens
    only while the screen that asked is in front. While Claude works, the
    engine's silent ongoing notification names the app.
- **Mini-app badge:** 16 dp circle at the icon's bottom right, `primaryContainer`
  fill with the Hatch mark in `onPrimaryContainer`, 2 dp ring in `surface`. In the drawer only; `MARK_ON_HOME` in home's `index.tsx` shows it on home too.
- **Notification dots:** 8 dp `tertiary` dot on the icon's top right edge, 2 dp ring in `surface`.
- **Drawer:** swipe up on empty space. Full-screen solid `surface`, one unbroken
  4-column A-Z grid, no letter headings. A
  letter strip in its own space at the right jumps, with the letter shown big
  beside the finger. The Hatch bar is the
  search: typing filters the drawer live; the last row is always
  "Make: <what you typed>".
- **Folders:** open as a card (radius `lg`, `surfaceContainerHigh`) over a 32 %
  `scrim`, 3 columns, editable name at top in `title`.
- **Long-press menu:** M3 menu (level 3, radius `md`), with shortcuts on top
  and actions below. Mini-apps: Change it, Share, Share as file, History,
  Delete.
- **Icons:** system adaptive icon shape (whatever the phone uses), themed
  (monochrome) icons when the user has them on.

## 8. Mini-app icons

Used when `app.json` has no image `icon`. The look is a default the owner can
change: `home/ui.json` `icons` (SPEC 3.4).

- Shape: the system's adaptive icon shape.
- **Lens** (`icons.style` `"lens"`, the default; recipe 3, 2026-12-30): a piece of
  glass in the app's colour (tone held between 34 and 60), 72 % of it in the
  middle and 42 % less at the edge, brighter towards the bottom by
  `icons.gradient`, light gathered at the lower right and shade at the upper
  left by `icons.depth`, a fine white rim and an inner line 2.6 dp in. The mark
  is white with a soft shadow 1.6 dp down, at the optical size below. Drawn by
  `LensIcon.kt` and, with the same numbers, by `hatchd/src/glyph.mjs`. The small
  Hatch mark is not shown on lenses.
- **House tile** (`icons.style` `"tile"`; recipe 2, 2026-12-10,
  owner: the old tile was "still just a bit shit"). Same in light and dark mode,
  like any other app's icon (dark: 4 tones lower). g = `icons.gradient`
  (default 0.6), d = `icons.depth` (default 0.5).
  - Background: a diagonal gradient from (0.2, 0) to (0.8, 1) of the icon, tone
    58 + 20 g at the top left to 58 - 20 g at the bottom right, chroma 36..66,
    the top stop's hue turned 22 degrees towards yellow and the bottom's 14
    degrees away (via cyan for blues), so every hue gets a lit and a deep side.
    A radial white light at (0.3, 0), radius 0.95, 30 % x d; a radial shade of
    the hue at tone 16 from (0.5, 1.2), radius 0.75, 30 % x d.
  - Mark: white fading to the hue at tone 92 (chroma 16) from 25 % to 75 % of
    the height; shadow = the mark's alpha blurred 4.5 %, 2.5 % down, hue tone
    16 at 55 % x d.
  - Optical size: the app's own mark is scaled so the square root of its bounds'
    area is 44 % of the icon, no side over 56 %, and centred by its bounds, so a
    small or off-centre `icon.svg` lands like its neighbours.
  - The mark is, in order: the app's own drawing (`icon.svg`, 24 x 24 filled
    shapes) once hatchd has checked it at icon size (`hatchd/src/glyph.mjs`:
    covers 6 to 60 % of its box, inside 0.5..23.5, at least half its ink in
    pixels that stay at least half covered at 24 px); else the Material Symbols
    glyph named by `app.json` `icon` at 50 %; else the first letter.
  - hatchd checks every app's `icon.svg` that has no current `glyph.json` after
    the built-in app update at start (built-in apps ship `icon.svg` only).
  - Evidence: `research/premium/icons-2026-12-10/` (sheet.mjs draws the same calls).
- **Flat** (`icons.style` `"flat"`, the earlier look): background tone 90
  (light) / 30 (dark), glyph in the same hue at tone 30 / 90, no gradient or shadow.
- Themed icons on: background `primaryContainer`, foreground
  `onPrimaryContainer`, like every other themed icon.
- **Lens** (`icons.style` `"lens"`, the default since 2026-12-30): every app made here is
  a round lens of its colour with a white mark, on every phone and whatever shape the
  phone's own icons have (`LensIcon.kt`, `glyph.mjs` renderLens). A full icon (next)
  from before that date is shown as one too, once, on this phone only: `icon.svg` stays, nothing
  is committed or sent to people it is shared with, and `iconLook` shows it as drawn again. Not
  when the person had a say in the icon (named in the wish, drawn again since, a picture, or
  somebody else's app: `git.iconAsked`). `hatchd/src/iconlens.mjs` finds its ground along the edge, takes the
  rest as the mark, and takes the ground's colour, or the strongest colour of the mark
  when the ground is white, grey, black or a pale tint. Light and dark inks on one colour
  both turn white, the dark one half as strong. Without a clear ground and mark it stays
  the picture, cut round. `icons.style` `"tile"` shows full icons as they were drawn.
- **Full icons** (owner 2026-12-11): an `icon.svg` with its own colours (a
  gradient, two or more paints, or one paint other than black or white) is the
  whole icon. hatchd renders it with resvg to `.hatch/icon-full.png` (512 px);
  the phone scales it into the adaptive icon's visible 72 units and the system
  mask shapes it, the same in light and dark. A colourless glyph that needs more
  than filled shapes (strokes, text, transforms) is rendered by hatchd to a mask
  (`.hatch/glyph-mask.png`) and drawn as the mark. Only an icon that cannot render
  (does not parse, scripts, `<image>`, outside links, over 200 KB) falls back to
  the symbol; size, coverage and 48 px legibility are notes to Claude
  (`hatchd/src/iconart.mjs`, evidence `research/premium/free-icons/`).
- `icons.glyphs` `false` ignores every app's own drawing (symbols only).

`miniapp-CLAUDE.md` ("The icon") tells Claude to draw `icon.svg`, pick a
fitting symbol name as the fallback and a confident `color`. hatchd writes the
checked glyph to `.hatch/glyph.json` (absolute M, L, C, Z; the phone draws it
only while its sha1 matches `icon.svg`) and a preview to `.hatch/icon.png`.

## 9. The first minute's look

- Full-screen `surface` in Hatch's own fixed look, from the first frame.
- Hero wave (160 dp tall) above the words. It makes room when the keyboard is up
  and at text sizes over 130 %.
- One headline, at most two `body` lines, then what to tap at the bottom,
  within reach of a thumb. A text button for the way round it.
- What the person asked for stays in sight on a card, on every screen after it.
- Waiting is a line of words with the real megabytes, never a made-up bar.
- Questions on home: one card above the bar, a title, one line of why, Not now
  and one filled button.

## 9a. Version wash and afterglow (what changed)

When a new version of the app on screen loads:

1. Keep a picture of the old frame on top and cross-fade it out over `short`,
   so the reload never blinks.
2. **Wash:** a 220 dp band runs from the bottom edge to above the top in 700 ms
   (`emphasizedDecelerate`): transparent, `primary` 12 %, `tertiary` 8 %,
   transparent. Above the app, below the bar.
3. **Afterglow:** 320 ms after the reload, each changed kit element (new
   `hatchId`, rect moved more than 2 dp, or style hash changed) gets the
   point-at outline style (2 dp `primary`, 4 dp outside, radius + 4, 4 dp halo
   at 14 %, 18 dp glow at 30 %) for 1600 ms: in and settle from scale 1.04 over
   the first 15 %, hold to 45 %, then fade.
4. At most 3 glows; more than 3 changes shows only the wash.

Tokens `reveal`. Remove animations: no wash, the afterglow shows for 1 s with no fade.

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

## 13. Owner decisions on the builder interaction (A5, 2026-12-05)

Manager defaults for design/interaction/INTERACTION.md section 10, all applied:
Undo inside the pill; no red while Hatch fixes things itself (red only on
giving up); talk while pointing with the new cancel rule; the 3 s home-options
hold counts only when silent; Stop throws away the half-done change; a small
local picture of the app per change for the timeline (storage per picture
needs measuring on the S23); Done lasts about 1.8 s; the `born` haptic; "Tell
me when it's back" schedules a notification at the reset time.
