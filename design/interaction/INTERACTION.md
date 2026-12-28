# Talking to Hatch: the builder interaction

How every moment where a person talks to Hatch should look, move, sound and feel.
It builds on `design/DESIGN.md` (bar, wave, tokens) and `SPEC.md` §3.3, §4.0, §4.2,
§5 and §12 items 3 to 5. Where this page and DESIGN.md disagree, this page is the
newer design. The last sections list exactly what it changes, so the A5 engineer
can apply it.

- **Prototype:** `design/interaction/prototype/index.html`. One file, no network.
  Open it in Chrome on a laptop or a phone. It has a state switcher (22 states),
  "Play the whole story", Dark, Slow motion x4, Remove animations, and Show touches.
  You can also link to a state: `index.html?state=pointing&dark=1`.
- **References:** the source posts in §1.

All sizes are dp and all times are ms. Easing and spring names are the tokens in
`design/tokens.ts`. Measured from the token maths: `spatial` settles in 420 ms with
1.6 % overshoot, `spatialFast` in 210 ms with 0.1 %, `effects` in 220 ms with none.

---

## 0. What makes it special

1. **The words travel.** What you said floats up from the bar for a moment, then
   it becomes the bar's status line. You see that Hatch heard you, and the request
   turns into work. (Dynamic release island; WOS island.)
2. **The wave carries the progress.** Each step Claude takes sends one bright spark
   along the wave, left to right, and the status line rolls up. The progress is
   alive, but there is never a percentage. (Tests visualised; agentic toasts.)
3. **A new app comes out of the bar.** A drop lifts out of the wave and lands on the
   home screen as the new icon. A ring of moving dots shows the app is being made.
   Then the app opens from that icon, while it is still being made. (Orbs: one shape
   across states; photo-download dotted ring.)
4. **You see what changed.** Each new version washes up the screen from the bar.
   The parts that changed glow once, then settle. (Spreadsheet-ui: the content washes
   in where it was made; dither-waves: the state change travels as a wave.)
5. **Undo runs time backwards.** The wave flows right to left, the old version fades
   back in, and the finishing sweep runs the other way. Undo sits inside the pill,
   with a thin line that drains over 10 s, so you can see how long you have.
   (Hold-to-delete: an honest countdown.)
6. **Talk while you point.** Hold the bar, drag up, and keep talking. A thread of
   wave runs from the bar to a crosshair. One outline springs from thing to thing.
   Let go on "this circle" while you say "make this green". (Dynamic island morph;
   audio-reactive visualizer.)
7. **Calm states keep the same shape.** Needs you, usage limit and fixing are all
   the same pill in a different mood. With a usage limit, the wave lies down as a row
   of dots that fills in as the reset time comes closer, so it shows a real clock.
   Red appears only when nothing more will happen by itself. (Orbs Idle/Searching/Error;
   WOS island alert and completion states.)
8. **The voice shows on the screen edge.** While you talk, the bottom edge of the
   screen glows in the wave colours with your voice. You can tell the phone is
   listening from across the room. (Audio-reactive voice visualizer; glass recorder.)

## 1. Inspiration (inspora.design, studied 2026-12-05)

Inspora is a curated feed of short motion clips: micro-interactions, AI and voice
UI, status pills and dashboards. Most posts are 3 to 25 s videos. The frame
sheets once kept in `inspo/` were removed to open-source the repo (they are
other people's work); open the source links instead.

| Post | Source | What Hatch takes from it |
|---|---|---|
| `dynamic-release-island.png` | https://www.inspora.design/posts/dynamic-release-island | One pill that expands for detail and collapses back. A sweep fills the pill when the work goes live. Done is a direction (left to right), not a flash. |
| `wos-island-animations.png` | https://www.inspora.design/posts/wos-island-animations | The same pill moves through alert, follow-up and done states. Only colour and icon change; the shape stays. |
| `audio-reactive-voice-visualizer.png` | https://www.inspora.design/posts/audio-reactive-voice-visualizer | The voice waveform runs along the bottom edge of the input, not through the text. This is why the bar's wave now sits on the pill's lower edge (§3.2), and where the screen-edge voice glow comes from. |
| `orbs-components.png` | https://www.inspora.design/posts/orbs-components | One object for Idle, Listening, Thinking, Searching, Done and Error. Each state changes the object's texture, not the object. The usage-limit dots and the icon's dotted ring come from here. |
| `spreadsheet-ui.png` | https://www.inspora.design/posts/spreadsheet-ui | A soft colour wash moves through the area where the result lands, then the content is just there. This is the version wash (§3.6). |
| `dither-waves.png` | https://www.inspora.design/posts/dither-waves | A state change carried by a wave of colour across the card. Hatch uses a much quieter version: one band, no pixels. |
| `hold-to-delete.png` | https://www.inspora.design/posts/hold-to-delete | A hold that shows its own progress, and a countdown you can see. This gives the hold-to-talk charge and the draining Undo line. |
| `agentic-toasts.png` | https://www.inspora.design/posts/agentic-toasts | Summaries of work done by an AI, readable at a glance, with one action. This is the model for the collapsed step lines in the conversation sheet. |
| `tests-visualised.png` | https://www.inspora.design/posts/tests-visualised | A repair shown as a calm status ("Fixing 3 failing tests"), not an alarm. Hatch shows "Fixing a small problem…" with no red. |

Looked at and not used: glossy and liquid-glass orbs (not native Android; heavy
blur), dither textures at full strength (too loud next to Gmail and Maps), confetti
and particle bursts (a party for something that happens many times a day).

## 2. Principles

- **One shape.** Everything happens in or from the pill. Nothing else on screen
  talks to you, except the sheet you open on purpose.
- **Every motion answers "where did that come from?"** Words go into the bar. The
  new icon comes out of it. Versions wash up from it. The pointer thread runs back
  to it. Undo runs the other way.
- **No fake progress.** No percentages, no bars that fill to an end the system cannot
  know. Use things that are true: steps that happened (sparks), a real clock
  (usage dots), a real countdown (Undo line).
- **Red means you need to know.** When Hatch is handling something itself, the user
  sees calm Working, not an error.
- **Native first.** M3 surfaces, roles, type, springs and system gestures. No glass,
  no gradients on buttons, no bubbles that bounce.
- **60 fps or simpler.** Every effect here has a cheaper fallback (§9).

---

## 3. Shared pieces

### 3.1 The pill

As in DESIGN 5.1. Idle is 40 dp tall, 168 dp wide on home and 96 dp wide in apps.
Expanded is 56 dp tall and the screen width minus 16 dp on each side. Width, height
and radius move together on `spatial`. Inside the pill there are three slots:
**lead** (40 dp: mark, mic, check, app icon or status icon), **content** (one line
of `body`, or two lines for a long message) and **trail** (48 dp: mic or send).

### 3.2 The wave in the bar: on the lower edge

The bar always has words in it (status, live words, a question). So the bar's wave
runs along the pill's **lower edge**: centre line `cy = h - 10`, not `h / 2`. The
text sits above the wave and never looks crossed out. Same maths and layers as
DESIGN 5.2. Text-on-wave alpha goes from 0.45 to 0.7, because the wave no longer
crosses the text.

- Working: `A = 4` (was 5), the same breathing.
- Listening: `A = 2 + 7 * level` (was `2 + 12 * level`), the same smoothing and speed gain.
- The onboarding hero wave keeps `cy = h / 2`, because no text sits on it.

### 3.3 Spark (one per step)

Every `tool` event from hatchd adds the step kick from DESIGN 5.2. It also sends
one **spark** along the front layer:

- A `primary` dot with a 3 dp radius and a soft 10 dp glow. It rides the front
  layer's curve from the left end to the right end in 900 ms (x eases out, quadratic).
  Alpha follows `sin(pi * p)`, so the dot appears and fades smoothly.
- At most 4 sparks are alive at once. Further steps only add to the kick.
- Steps never buzz.

### 3.4 Status line roll

A new status line enters from 10 dp below and fades in over `medium`
(`emphasizedDecelerate`). The old line leaves 10 dp up and fades out over `short`
(`emphasizedAccelerate`). Each line stays at least 1200 ms (DESIGN rule, kept). If
steps arrive faster, only the newest waiting line is shown.

### 3.5 Sweep (finishing)

A band of `primary` at 22 % alpha with a 60 dp soft leading edge. It crosses the pill
in 420 ms (cubic ease-out) and fades over the last 30 %. Done sweeps left to right.
Undo and Go back sweep right to left, in `secondary`.

### 3.6 Version wash and afterglow (what changed)

When a new version of the app on screen is loaded (hatchd `bundled`, once per request):

1. **Swap without a flash.** Most versions update the screen in place, in one frame.
   When a part of it has to be built new, a picture of the old screen stays on top
   until the new one has drawn, then fades over `short`. The version waits for a calm
   moment first (SPEC 6.2); once it has waited 1.5 s the idle pill says "Your change is
   ready" with Show, then settles into a dot. Undo and Go back run the wash the other way.
2. **Wash:** a 220 dp band runs from the bottom edge to above the top in 700 ms
   (`emphasizedDecelerate`). It is a vertical gradient: transparent, then `primary` at
   12 %, then `tertiary` at 8 %, then transparent. It draws above the app and below
   the bar. Meaning: the new version came up out of the bar.
3. **Afterglow:** 320 ms after the reload, when the changed elements have finished
   their own layout transitions, each changed element gets an outline in the same
   style as the point-at outline. It is 2 dp `primary`, 4 dp outside the element's
   bounds, with radius equal to the element's radius plus 4 dp, a 4 dp halo at 14 %
   and an 18 dp glow at 30 %. It lives for 1600 ms: it fades in and settles from
   scale 1.04 to 1 over the first 15 %, holds until 45 %, then fades out.
4. **At most 3 glows.** If more than 3 elements changed, show only the wash. Then the
   whole screen is "what changed".

"Changed" means a kit-tagged element (`hatchId`) is new, or its layout rect moved by
more than 2 dp, or its style hash changed. See §9 for how to get this cheaply.

### 3.7 The thread (point-at)

While point-at is active, a line runs from the top centre of the pill to the
crosshair. It is 2.5 dp wide and bows up by 20 dp at its middle. A small travelling
sine sits on it: 3 dp amplitude with the same `env` taper, one cycle per 60 dp,
moving at 0.6 cycles/s. Its stroke is a gradient: `primary` at 80 % at the bar,
fading to 0 at 60 % of the length. So it reads as "pulled out of the bar" without a
line across the app.

---

## 4. State by state

Each state lists what you see, what moves, and the haptic. New copy strings are in §7.

### 4.1 Idle

- **Home:** as DESIGN 5.3. A 168 dp pill with the mark and "Ask Hatch", a blurred
  40 % fill.
- **In an app:** a 96 dp pill with the mark only.
- **With Undo (new):** for 10 s after a change, the idle pill is 92 dp wider. The extra
  part holds an **Undo** chip (84 x 32, `secondaryContainer`, radius `full`, undo icon
  plus "Undo") inside the right end of the pill. A 2 dp line along the chip's bottom
  (`onSecondaryContainer` at 50 %) drains from right to left, linearly, over 10 s.
  The chip scales from 0.8 to 1 on `spatialFast` and fades in over `short`, starting
  `short` after the pill lands. The pill keeps its own 48 dp touch target on the mark
  side: tap there to type, hold there to talk. Any new request removes Undo.
  - Why inside, not 8 dp above: apps put their main buttons right above the reserve.
    A chip above the bar covers them. Inside the pill, the reserve stays 64 dp and
    nothing in the app is covered.
- **Usage-limit dot:** while Claude needs a break, the idle pill carries an 8 dp
  `attention` dot at its right end. Tap the pill to see the details (§4.12).

### 4.2 Resting line (in apps)

As DESIGN 5.2a, with one change: the 3 s timer starts when Undo leaves the pill, not
when the change finishes. The line never replaces a pill that still offers Undo.

### 4.3 Tap: typing, and the example chips

- The pill expands on `spatial` and rides the keyboard frame by frame (Reanimated
  `useAnimatedKeyboard`, not a timed animation). Haptic `expand`.
- Placeholder: "Make an app, or find one" (home), "What should change?" (app).
- **Example chips** (home, empty field): `surfaceContainerHigh`, radius `sm`, `label`
  type, 8 dp above the pill. They rise 8 dp and fade in over `short`, 40 ms apart
  (never more than 3). Tapping a chip sends it at once. The chip fills `primary` for
  150 ms, the other chips fade, and the chip's words become the heard line (§4.5).
- The trail is the mic, and the send arrow (`primary` circle) joins it as soon as
  there is text. The mic stays, so voice is there at all times (UX pass
  2026-12-08). Tap the mic: the words go into the field as you talk, the mic
  carries a halo that follows your voice, and the next tap stops. Hold the mic:
  talk, let go, and it sends after the same 1.5 s countdown as a hold on the bar
  (a 2 dp line drains along the field; touching the field stops it). The
  conversation sheet's reply box has the same trail (app/src/bar/Dictate.tsx).

### 4.4 Hold: talk

1. **Charge (0 to 250 ms):** from the touch point, a `primaryContainer` circle grows
   inside the pill, from scale 0 to 1 over 250 ms (linear), to about 2.4 times the
   pill's width. You can see the hold working, so holding is easy to learn. Letting
   go before 250 ms is a tap: the circle fades over `short`.
2. **Listening (250 ms):** the pill expands on `spatial` and turns
   `primaryContainer` (Working stays grey, so the two never look alike). Header:
   mic and "Listening" in `primary`; at the right, what ends it: "Let go to send"
   (or "Tap to send" when no finger is down). Below it, every word heard so far,
   growing the pill up to 4 lines, then older lines scroll up. "Talk now" before
   the first word. The wave follows the mic level (§3.2). Haptic `talkStart`.
   The charge and Listening start from the resting line too (DESIGN 5.2a).
3. **Voice glow (new):** a 220 dp radial gradient at the bottom edge of the screen,
   behind the bar: `primary` at 34 %, then `tertiary` at 14 %, then transparent. Its
   opacity is `0.2 + 0.8 * level`, with the same smoothing as the wave.
4. **Cancel:** slide 64 dp sideways. The pill turns `surfaceContainerHighest` and
   reads "Let go to cancel". Slide back to keep talking.
5. **Point while talking (apps):** drag up more than 24 dp above the pill and you are
   in point-at (§4.10). Listening carries on.
6. **Release (or a tap on the listening pill):** haptic `talkSend`. The pill turns
   grey at once and shows the words under "Sending…" with a 2 dp `primary` line
   draining along its bottom for 1.5 s (a real countdown), then they lift (§4.5).
   Tap the words to change them in the typing field instead; the send button sends
   now. While the last words come in (at most 2 s) the header reads "Catching your
   last words…" and the line waits. If no words came: "Didn't catch that. Try
   again?" for 1.6 s, then idle. Decision (2026-12-06): a short countdown rather
   than a confirm step, so talking stays one gesture but the owner can always see
   and fix what was heard.
6a. **Every hold ends.** Besides release and tap: the system taking the touch,
   another window taking focus, the app leaving the screen and a 10 minute cap all
   end it. Those read "Stopped listening" and send nothing until the person taps
   send or changes the words. The media volume is never left muted.
6b. **First time (microphone permission):** "Allow the microphone, then talk" (amber)
   while the system asks. Once allowed, Listening starts at once with "Tap to send"
   (the prompt took the finger). Denied: "Hatch needs the microphone to hear you.
   Tap to allow." (opens settings).
6b2. **Tap or hold comes from the touch itself:** when the finger went down and
   came up, not when the app got to it. A finger that lifted before 250 ms always
   opens typing, however busy the phone was; only a finger still down past 250 ms
   starts listening. A lifted finger never starts the microphone.
6c. **Other notes (calm, 3 s):** "The microphone is busy in another app.",
   "Talking isn't set up on this phone. Tap to type.", "Hatch can't hear your
   language on this phone yet.", "Couldn't hear you just now. Try again?".
7. **First times only:** if nothing is said for 1.2 s in an app, the content reads
   "Talk, or drag up onto something". Show this only the first 3 times.

### 4.5 Heard: the words lift into the bar

When a request is sent (typed, tapped chip or spoken):

- What was said appears in quotes, 12 dp above the pill, in a `surfaceContainerHigh`
  capsule (radius 16, `body`). It rises 8 dp and fades in over the first 25 % of
  1300 ms, holds until 70 %, then rises 12 dp more and fades out (`emphasized`).
- At the same moment, the pill content rolls to the first status line (§3.4).
- Meaning: "I heard this", and the request turns into the work.

### 4.6 Did you mean (two choices)

When hatchd's routing is unsure (SPEC 4.0):

- The heard capsule shows the words, as in §4.5.
- The pill reads "New app, or change your home screen?". The wave lies low:
  `A = 1.5`, alpha 60 %, no breathing.
- Two chips rise from the bar, as in §4.3: "Make a new app" and "Change my home
  screen". The chosen chip fills `primary` for 200 ms, the other fades, and the bar
  goes to Working.
- No haptic. A choice is not an alert.

### 4.7 Working

- Expanded pill. Lead: the app's 26 dp icon tile when the request is making a new app
  (it links the bar to the icon on home), otherwise empty. Content: the status line
  (§3.4). The wave breathes on the lower edge, with a spark for each step (§3.3).
- Tap the pill: the conversation sheet opens on the live turn (§4.11).
- Haptic: none while working.

### 4.8 Making a new app: the icon is born, then the app opens while it is being made

Timeline on home, with real durations from hatchd:

1. **Sent:** Working, "Making Water Counter…".
2. **Placeholder icon (SPEC 12.3: under 10 s):** as soon as hatchd has written the
   placeholder `app.json`, a **drop** lifts out of the bar's wave. The drop is a
   12 dp `primary` dot with a 12 dp glow. It flies in an arc to the first free grid
   cell in 620 ms (`emphasized`). The apex is 90 dp above the higher end and 30 dp to
   the side. The drop grows from 0.6 to 1.6 times its size, and then the icon grows
   out of it: scale 0 to 1 on `spatial`, opacity over `short`. The label fades in over
   `medium`. Haptic `born` (new). If the current page is full, the drop goes to the
   first page with room, and the home pages slide there first (`long`, `emphasized`).
3. **Being made:** a ring of dots around the icon, 7 dp outside it: 2.5 dp `primary`
   dots, about 29 of them, turning once every 14 s. This is the same pattern as the
   wave dots in §4.12. The mini-app badge is already there. The bar's lead shows the
   same icon.
4. **First look:** on the first good version, the status line reads "First look.
   Still making it…". The app opens from its icon with the best native transition
   (clip reveal from the icon bounds, 500 ms, `emphasized`). The home screen scales to
   0.94 and fades. The bar does not animate across: it is already in the same Working
   state at the same place, so it looks continuous.
5. **Being made, in the app:** every new version arrives with the wash and the
   afterglow (§3.6). The person watches the app fill in.
6. **Done:** as §4.9, with "Water Counter is ready". On home, the dotted ring closes
   into a solid ring over `long` (`emphasized`), then fades out over `medium`.

If the person leaves while it is being made, the icon keeps its dotted ring, and the
system notification "Water Counter is ready" (COPY 8) arrives when it is done.

### 4.9 Done

Replaces the DESIGN 5.3 pulse timeline. The total is about 1.8 s, longer than the
old 1 s, so "Water Counter is ready" can be read.

1. **Settle, 0 to 280 ms:** `A` eases to 0 (time constant 90 ms) and the layers fade out.
2. **Sweep, 280 to 700 ms:** the sweep crosses the pill left to right (§3.5). The lead
   becomes a check that draws itself in 260 ms (`emphasized`, stroke 2.6 dp, `primary`).
   The content rolls to the done line ("Done", "{name} is ready" or Claude's
   one-line answer). Haptic `done` at 280 ms.
3. **Hold, 700 to 1800 ms:** so the line can be read. A line that must be read (an automation answer such as
   "Water count, every day at 05:17", or any done line over 40 characters) holds 80 ms a
   character, up to 7 s, and may take two lines (the pill grows to the two-line height).
4. **Collapse:** to idle on `spatial`, with Undo inside the pill (§4.1) when the
   turn changed something.

### 4.10 Point-at

1. **Enter:** hold the bar (listening starts, §4.4), then drag up more than 24 dp above
   the pill top. Haptic `pointEnter`. The voice glow fades out, because the crosshair
   now shows where you are. Listening carries on.
2. **Crosshair:** a 32 dp ring (2 dp `primary`) with a 4 dp dot, 56 dp above the
   finger, over a 30 % `surface` disc so it reads on any background. The thread (§3.7)
   runs back to the bar.
3. **Outline:** one outline for the whole gesture, as in DESIGN 5.5. Its x, y, width,
   height and radius move to each new target on `spatial`, so it glides instead of
   jumping. The rest of the screen gets a 12 % `scrim`. The label chip ("this button",
   "this circle") sits 10 dp above the outline and moves with it. Haptic
   `pointTarget` on each new target.
4. **Talk while pointing:** live words keep appearing in the pill. Release while
   there are words: the request is sent with the target ("make this green").
5. **Release with no words:** the outline and label stay. The crosshair and thread go.
   The bar opens Typing with "What should change here?", and holding the mic still works.
6. **Cancel (changed):** the crosshair is over nothing (the pill reads "Let go to
   cancel"), or the finger drops below the pill's centre line. Releasing then cancels.
   The old rule ("back into the bar band") made buttons just above the bar
   unreachable: their crosshair position needs the finger in that band.
7. **After sending:** the outline fades over `short`. The afterglow (§3.6) shows the
   result on the same element.

### 4.11 The conversation sheet: chat and timeline are one view

Open it by swiping up on the bar, tapping the bar while it works, or Long-press, then
History on home.

- **Sheet:** M3 bottom sheet, `surfaceContainerHigh`, radius `lg` on top, drag handle.
  It opens over `long` (`emphasizedDecelerate`) and closes over `medium`
  (`emphasizedAccelerate`). A drag release uses `spatial`. Scrim 32 %. The idle bar
  hides while the sheet is open; a Working bar stays visible under it.
- **Top row:** a 32 dp app icon tile, the app name (`title`), and "New conversation"
  (text button, with the COPY confirm dialog).
- **Timeline rail:** a 2 dp `outlineVariant` line down the left (64 dp column). Each
  turn hangs on it with a **picture of the app after that turn** (34 x 70, radius 7,
  `outlineVariant` border). The newest finished turn is marked "Now", with a `primary`
  border and a 3 dp halo at 25 %.
- **Each turn:** the person's words in a `primaryContainer` bubble on the right,
  Claude's one or two sentences in plain `body`, then the steps line ("Changed the
  buttons · 2 edits", `label`, `onSurfaceVariant`, chevron). Tap the steps line to open
  a checklist of the steps (height over `medium`, each with a check). Then the time
  (`small`) and "Go back to here".
- **Live turn:** its rail node is a tiny live wave (the bar's wave at 28 x 16). Steps
  appear one per line as they happen (rise 8 dp and fade in, `medium`). The current
  step has a 16 dp live wave where a spinner would be. A tonal **Stop** sits below.
- **Stop:** cancels the turn. The app stays as it was before the turn (see owner
  decision 5). The bar reads "Stopped. Your app is as it was." for 1.4 s.
- **Go back to here** (or tap a picture): it happens at once, with no confirm dialog,
  because it can be undone. Later turns dim to 45 %. A line "Back to how it was at
  {time}." joins the rail as the new Now. The sheet closes. The bar runs Going back
  (the wave runs backwards), then the version wash, then Done with Undo.
- **History** (home long-press menu) opens this same sheet for that app.
- **Home, swipe up:** "Recently made": the apps you made, newest first. Tap one to
  open it.

### 4.12 Calm states

All of these are the same pill. Only the fill, the icon and the wave's texture change.

| State | Look | Motion | Haptic |
|---|---|---|---|
| **Needs you: sign in** | `attentionContainer`, person icon, "Sign in to Claude". Tap opens sign-in. | One soft pulse (DESIGN 5.3). No wave. | `needsYou` |
| **Claude needs a break** | `attentionContainer`, clock icon, "Claude needs a break. Back at {time}." The wave becomes a row of 1.6 dp dots, about every 9 dp, on the lower edge. Dots up to "time passed / time to wait" are at 55 %, the rest at 16 %, and the next dot breathes (2.4 s). | One soft pulse. After 4 s, back to idle with the amber dot (§4.1). Tap opens the detail dialog with "Tell me when it's back" and "OK". | `needsYou` once |
| **Fixing** (auto-fix running) | Plain Working: "Fixing a small problem…". **No red and no error haptic**, because nothing is needed from the person. | Working. | none |
| **It didn't work** (auto-fix gave up, or the change was rolled back) | `errorContainer`. The pill grows to 76 dp and radius 28 for two lines: "That change didn't work, so your app is as it was. Try saying it another way." | Stays 4 s, then idle. | `error` |
| **Couldn't reach Claude** | Same as above, one line. | | `error` |
| **Waking the engine** | Working with "Waking the Hatch engine…". | | none |
| **App hit a snag** (crash screen) | DESIGN 6 crash screen. The illustration is the Hatch wave drawn flat in `outline`, with one small kink: still, not animated. Then the headline, body, "Undo last change" (filled) and "Fix it" (tonal). | Fix it: the bar goes to Working, "Fixing it…". Undo: the bar goes to Going back. | none on show |
| **Safe mode** | DESIGN 6 banner card over the built-in fallback home. The bar is the same. | The fallback appears instantly, with no animation, because something broke. | none |
| **Home options** (hold 3 s on home) | M3 dialog: "Undo last change", "Fix it", "Reset home", "Close". | At 1.5 s of a silent hold on home, the pill content reads "Keep holding for home options". At 3 s, the dialog opens. | `safeMode` at 3 s |

### 4.13 Onboarding finale (SPEC §5 screen 8)

- The hero wave (160 dp, centred) and the chips are on screen. Tapping a chip:
  the chip fills `primary` for 150 ms. Then the hero wave **shrinks into the bar**: its
  height and amplitude move to the pill's size on `spatial`, and its centre line moves
  to the pill's lower edge. The chip's words become the heard line, then the first status.
- There is no home grid yet, so the drop has nowhere to land. The app **grows out of
  the bar** instead: a clip reveal from the pill's bounds, 500 ms, `emphasized`, on the
  first good version. Then the rest is the same as §4.8 steps 5 and 6.
- When the person later reaches home, the icon is already in the first free cell
  (no flight).

---

## 5. Motion table

| Moment | What moves | Duration / spring | Easing |
|---|---|---|---|
| Hold charge | `primaryContainer` circle from the touch point, scale 0 to 1 | 250 | linear |
| Bar expand / collapse | pill width, height, radius | `spatial` (420) | spring |
| Ride the keyboard | pill bottom | frame by frame with the keyboard | (keyboard) |
| Chips in | rise 8 dp + fade, 40 ms stagger | `medium` / `short` | `emphasizedDecelerate` |
| Heard line | rise 8, hold, rise 12, fade | 1300 | `emphasized` |
| Status roll | in from +10 dp / out to -10 dp | in `medium`, out `short` | decelerate / accelerate |
| Spark | dot along the front layer | 900 | ease-out quad |
| Step kick | speed and amplitude boost | DESIGN 5.2 | exponential decay 600 |
| Drop flight | dot on an arc, 0.6 to 1.6x | 620 | `emphasized` |
| Icon born | scale 0 to 1, fade in | `spatial` / `short` | spring |
| Dotted ring | one turn | 14 s | linear |
| Ring closes | dash gap to 0, then fade | `long`, then `medium` | `emphasized` |
| App opens from icon | clip reveal | 500 | `emphasized` |
| Version swap | old frame cross-fade | `short` | linear |
| Version wash | 220 dp band, bottom to top | 700 | `emphasizedDecelerate` |
| Afterglow | in 15 %, hold to 45 %, out | 1600, starting 320 after reload | `emphasized` |
| Done | settle 280, sweep 420, check 260, hold 1100, collapse | about 1800 + `spatial` | see §4.9 |
| Undo in pill | chip scale 0.8 to 1 + fade, after `short` | `spatialFast` | spring |
| Undo countdown | 2 dp line drains | 10000 | linear |
| Undo / Go back | wave runs backwards, then wash, settle, reverse sweep | 900 + 280 + 420 + 1300 hold | as Done |
| Point outline | x, y, w, h, radius to each target | `spatial` | spring |
| Thread | travelling sine | 0.6 cycles/s | continuous |
| Sheet | open / close | `long` / `medium` | decelerate / accelerate |
| Needs you pulse | scale 1 to 1.03 to 1 | 600 | `emphasized` |
| Limit dots | next dot breathes | 2400 period | sine |
| Voice glow | opacity follows the mic level | attack 50, release 200 | one-pole |

**Remove animations on:** all durations are 0. The wave, sparks, thread and ring are
drawn still. Done shows the check and a plain colour flash. The wash is skipped. The
afterglow shows for 1 s with no fade (it carries information, so it stays).

## 6. Haptics

As DESIGN 5.7, plus one new event and some clarifications.

| Event | Android constant | expo-haptics fallback | Note |
|---|---|---|---|
| `born` (new): the new icon lands | `CONTEXT_CLICK` | impact light | Once per new app. It marks the moment the app exists. |
| `done` | `CONFIRM` | two light impacts 90 ms apart | Fires at the start of the sweep (280 ms). |
| `undo` | `CLOCK_TICK` | impact light | Also for Go back to here. |
| Stop, choosing a chip, steps, sparks, wash, afterglow | none | none | No buzz for things the person can watch. |
| Fixing | none | none | No `error` while Hatch is fixing by itself. |

## 7. Copy (new keys for COPY.md)

All strings follow VOICE.md. None of them uses the hard-banned words.

| Key | String |
|---|---|
| `bar.status.firstLook` | First look. Still making it… |
| `bar.status.undoing` | Undoing… |
| `bar.status.goingBack` | Going back… |
| `bar.status.signingIn` | Opening Claude sign-in… |
| `bar.listening.pointHint` | Talk, or drag up onto something |
| `bar.safe.hint` | Keep holding for home options |
| `bar.stopped.kept` | Stopped. Your app is as it was. |
| `bar.done.fixed` | Fixed |
| `bar.a11y.undo` | Undo. {count} seconds left. |
| `bar.needs.limit.title` | Claude needs a break |
| `bar.needs.limit.remind` | Tell me when it's back |
| `bar.needs.limit.ok` | OK |
| `notify.limitBack.title` | Claude is back |
| `notify.limitBack.body` | You can make changes again. |
| `point.this.button` | this button |
| `point.this.text` | this text |
| `point.this.number` | this number |
| `point.this.circle` | this circle |
| `point.this.row` | this row |
| `point.this.list` | this list |
| `point.this.card` | this card |
| `point.this.picture` | this picture |
| `point.this.switch` | this switch |
| `point.this.field` | this box |
| `point.this.icon` | this icon |
| `sheet.now` | Now |
| `sheet.undid` | Undid "{query}". |
| `safe.undone` | Your home screen is back |
| `safe.wasReset` | Home is reset |
| `home.a11y.making` | {name}, being made |

Status paraphrases in the prototype (made by Hatch from the request, COPY 2 rules):
"Making Water Counter…", "Drawing the icon…", "Making the main screen…", "Adding a
glass for each drink…", "Making your buttons bigger…", "Making the circle green…".

The point-at labels name the kit component in plain words (DESIGN 11). A kit
component that has no label falls back to "this part".

---

## 8. Implementation notes (React Native, Reanimated, Skia)

- **Pill:** shared values for width, height and radius on `withSpring(spatial)`.
  Content slots use Reanimated layout animations (custom entering/exiting for the
  status roll). Keyboard: `useAnimatedKeyboard` drives the pill's bottom on the UI thread.
- **Wave, sparks, sweep, dots:** one Skia `Canvas` per pill. Build the three layer
  paths in one `useDerivedValue` worklet from a frame clock (as DESIGN 5.2 says).
  Sparks: a shared array of up to 4 start times; each spark is one `Circle` whose
  position comes from the front-layer formula. Sweep: one `Rect` with a
  `LinearGradient` shader whose stops move. Dots: one `Points` draw call.
- **Spark glow:** do not use `BlurMask` per spark. Draw a small radial-gradient circle
  (`RadialGradient` from `primary` at 60 % to transparent, radius 8 dp) under the dot.
  It costs the same as one circle.
- **Hold charge:** a `Circle` in the same canvas with an animated radius. No extra view.
- **Voice glow:** one `Animated.View` with a pre-rendered radial gradient (a Skia
  `Canvas` that never redraws, or a static image). Only its opacity changes.
- **Drop flight:** an `Animated.View` on home, with `withTiming` on x (`emphasized`) and
  a two-part `withSequence` on y for the arc.
- **App opening:** a mini-app is its own `MiniAppActivity`. Use
  `ActivityOptions.makeClipRevealAnimation` from the icon's bounds (SPEC 3.1 already
  notes that a third-party launcher cannot use Quickstep transitions). The new
  activity's bar must start already in the turn's state, with no entrance animation:
  read the turn from the engine client before the first frame.
- **Afterglow detection:** kit components already carry a `hatchId`. After a reload,
  the host asks the kit registry for `{hatchId, rect, styleHash}` of the visible tagged
  views, using `measureInWindow`. It does this once, 320 ms after the reload, and
  compares the result with the list taken before the reload. Do not measure per frame.
- **Timeline pictures:** after Done (once the collapse has finished, never during an
  animation), capture the mini-app root with `react-native-view-shot` at 1/4 scale as
  JPEG, and save it to `<id>/.hatch/snaps/<commit>.jpg`. `.hatch` is already
  git-ignored. The sheet loads them lazily.
- **Point-at hit test:** use the same registry rects, cached when point-at starts and
  refreshed every 100 ms while the finger moves (lists may scroll under it). Find the
  smallest rect that contains the crosshair, with 8 dp of slack. Use a worklet, so the
  outline follows on the UI thread.
- **Thread:** one Skia path of 30 points, only while point-at is on.

### 8.1 What might be expensive (measure on the S23)

| Item | Why it might cost | Cheaper fallback |
|---|---|---|
| Blur behind the idle pill on home (existing) | real-time backdrop blur | a flat `surfaceContainerHigh` fill at 70 % |
| Resting-line glow (existing, 5.2a) | `BlurMask` every frame, always on in apps | the plain 6 dp stroke |
| Version wash | a 220 dp translucent band over the whole app for 700 ms (overdraw) | half the height, or skip it when the afterglow covers the change |
| Afterglow measurement | `measureInWindow` on every tagged view after a reload | only the views whose props changed (style hash first, then measure) |
| Timeline pictures | GPU readback and JPEG encode on Done | capture at 1/6 scale; skip when the battery saver is on |
| Voice glow | full-width translucent view, changing opacity at 60 fps | throttle opacity updates to 30 Hz |
| Two-activity continuity of the bar | the pill is drawn by two activities in turn | accept a 1-frame handoff; check that it never flashes |

The numbers (ms per frame, JPEG size, measure time) need measuring on the S23. None
is estimated here.

---

## 9. Changes to DESIGN.md

Apply these after the current bar work lands. Section numbers are DESIGN.md's.

1. **5.2 The wave:** in the Hatch bar, the centre line is `cy = h - 10` (the lower
   edge), not the pill's middle. `alphaUnderText` changes from 0.45 to 0.7. Working
   `A` changes from 5 to 4. The hero wave keeps `cy = h / 2`.
2. **5.2 (new paragraph) Spark:** add §3.3 of this page. Tokens: `wave.spark =
   { dur: 900, radius: 3, glow: 8, max: 4 }`.
3. **5.3 Listening:** add the hold charge (§4.4 step 1) and the voice glow (§4.4
   step 3). Listening `A = 2 + 7 * level` (tokens `wave.listening.Arange` from 12 to
   7). Dragging up in an app enters point-at while listening continues.
4. **5.3 Working:** status line changes become the roll in §3.4 (was a cross-fade over
   `short`). The 1.2 s minimum stays. When the request makes a new app, the lead
   shows the app's icon tile.
5. **5.3 Done and the "Done timeline":** replace the pulse (stroke 2.5 to 4 dp, fill
   overlay 0 to 24 %) with settle, sweep, check, hold and collapse from §4.9. Tokens:
   `wave.done = { settle: 280, sweep: 420, check: 260, hold: 1100, sweepAlpha: 0.22,
   sweepEdge: 60 }` (removes `pulse`, `pulseFill`, `pulseStrokeMax`).
6. **5.3 Undo chip:** Undo is no longer a chip 8 dp above the idle bar. It sits inside
   the idle pill (§4.1): the pill is 92 dp wider, and the chip is 84 x 32 with radius
   `full` and a draining 2 dp line. Tokens: `bar.undoExtraWidth: 92`,
   `bar.undoChip = { w: 84, h: 32 }`.
7. **5.3 Error:** red only when no automatic fix follows. While auto-fix runs, show
   Working "Fixing a small problem…" with no red and no `error` haptic. The red pill
   may take two lines (76 dp tall, radius 28).
8. **5.3 Needs you:** add the usage-limit look from §4.12: the wave becomes a row of
   dots that fill with the time passed. After 4 s, the pill goes back to idle with an
   8 dp `attention` dot. Tokens: `wave.limitDots = { r: 1.6, gap: 9, on: 0.55,
   off: 0.16, breathe: 2400 }`, `bar.limitCollapseAfter: 4000`.
9. **5.2a Resting:** the 3 s timer starts after Undo leaves the pill.
10. **5.5 Point-at:** point-at now starts from listening (hold, then drag up), so a
    person can talk while pointing. The outline moves between targets on `spatial`.
    Add the thread (§3.7). Cancel happens when the crosshair is over nothing, or the
    finger is below the pill's centre line. Remove "drag back into the bar band".
11. **5.6 Gestures:** "Hold 3 s on home" applies only to a silent hold (no partial
    words), with the hint at 1.5 s.
12. **5.7 Haptics:** add `born` (`CONTEXT_CLICK` / impact light). `done` fires at the
    start of the sweep. Clarify that fixing has no haptic.
13. **6 Conversation sheet and History:** replace them with §4.11: one view, a
    timeline rail with a picture of the app after each turn, expandable step lines,
    a live turn with a mini wave and Stop, and Go back to here applied at once with
    Undo. History opens the same sheet.
14. **7 Home (new item):** a mini-app being made shows a dotted ring 7 dp outside its
    icon (§4.8 step 3). The new icon arrives by the drop flight (§4.8 step 2).
15. **New section "Version wash and afterglow":** §3.6 of this page. Tokens:
    `reveal = { wash: { height: 220, dur: 700 }, glow: { delay: 320, dur: 1600,
    max: 3, stroke: 2, halo: 4 } }`.
16. **9 Onboarding look:** the finale shrinks the hero wave into the bar and grows the
    first app out of the bar (§4.13).
17. **COPY.md:** add the keys in §7.

## 10. Needs an owner decision

1. **Undo inside the pill** instead of a chip above it. Recommended: a chip above the
   bar covers the app's own bottom buttons (the prototype shows the overlap).
2. **No red while Hatch fixes things itself.** Red only when it gave up.
3. **Talk while pointing, and the new cancel rule** (crosshair over nothing, or the
   finger back below the middle of the bar).
4. **Safe-mode hold only when silent.** Otherwise, hold-to-talk and the 3 s
   home-options hold collide.
5. **Stop throws away the half-done change** (the app stays as it was). The other
   choice keeps what was done so far. Keeping it can leave a half-changed app.
6. **A small picture of the app after every change**, kept on the phone for the
   timeline. It uses some storage per change (needs measuring), and it is never sent
   anywhere.
7. **Done takes about 1.8 s instead of about 1 s**, so "{name} is ready" can be read.
8. **One new haptic (`born`)** when a new app's icon lands. This adds one buzz to the
   "nothing else buzzes" rule.
9. **"Tell me when it's back"** schedules a notification at the reset time (it uses
   the notification permission that onboarding already asks for).

## 11. About the prototype

- Plain HTML, CSS and JS in one file. It draws the wave on a canvas with the exact
  DESIGN 5.2 formula and layers. The springs are the token springs, converted to
  CSS `linear()` curves. The colours are real M3 TonalSpot schemes from seed
  `#1F9E89`, generated with material-color-utilities 0.4.0, light and dark.
- What is faked: the timings are shortened (a real turn takes about a minute); the
  speech is simulated (words and a speech-like level); Water Counter is a mock; the
  timeline pictures are drawn schematics; haptics show as a label above the phone (and
  vibrate on phones that allow it).
- Checked in headless Chrome at 412 x 915, in light and dark, through every state and
  the whole story. There are no console errors.
