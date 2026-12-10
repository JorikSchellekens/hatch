# Audit: the status lines above the Hatch bar (2026-12-10)

Owner report, build 241: "Nearby Chat is ready  Open" sat above the bar on the
home screen a day after the automatic after-update pass fixed Nearby Chat
(hatchd: "after update: nearby-chat fixed (4a83a39)"). The day before it read
"Movies is ready +1 Open", before that "2 changes working...". A sideways swipe,
a downward swipe and a tap elsewhere did not move it, and it covered the bottom
row of the home screen.

## Everything that shows near the bar

| Thing | Made by | Cleared by | Lives | Several at once |
|---|---|---|---|---|
| Working away line ("Changing X…", "N changes working…", "X is ready", "+N", "Open", amber "X: that change didn't work") | hatchd `appStatus.mjs` entries, read by `app/src/bar/awayLine.ts` | opening the app (`visible`), Remove, Go back to before it existed | ready and needs: forever (kept in `app-status.json` across restarts) | top one by name, then "+N" |
| Bar's own Done, Undo | this bar's turn | timers (Done about 1.8 s, Undo 10 s) | seconds | one turn |
| Red "It didn't work" pill | this bar's turn failed | timer (2 s, 4 s when long, longer with Try again) | seconds | one turn |
| Amber "Claude needs a break" | this bar's turn hit the limit | collapses to an amber dot after 4 s; the dialog clears it | until dismissed | one turn |
| Heard capsule (the words, in quotes) | a request sent | its own 1.3 s animation, no touch | 1.3 s | one |
| Example chips (Choosing) | a turn asking which app | a pick | while choosing | one set |

Only the working away line had no end. The others are short-lived or tied to a
turn the person is watching.

## Root cause of the stuck pill

1. **Unasked work made a call to action.** The after-update fix turn
   (`engine.fixAfterUpdate`) announces itself with `started` (marked
   `afterUpdate: true`). `AppStatus` treated it like a request from the owner:
   working while it ran ("2 changes working…"), then ready when it committed
   with the app off screen. So every app the update pass fixed became
   "X is ready  Open", plus an Android notification, for a change nobody asked
   for.
2. **Ready had no end but opening the app.** The entry was saved to disk and
   survived restarts. The only ways out were opening that exact app or deleting
   it. Nearby Chat was not opened, so the line stayed a day (Movies was opened,
   which is why "+1" went away).
3. **No way to dismiss it.** The chip was a plain `Pressable`: a tap opened the
   app, and no gesture put it away. `engine.dismissStatus` existed but was only
   wired to "Try again" on a removed new app.
4. **It covered the dock.** The bar reserves 64 dp above the navigation inset
   (`bar.reserve`). The idle pill uses 48 dp of it (8 dp gap + 40 dp pill). The
   chip sat 8 dp above the pill and was 32 dp tall, so its top was 88 dp up:
   24 dp past the reserve. The dock has 8 dp padding, so the chip covered the
   bottom 16 dp of the dock icons, across up to 320 dp: all four dock icons on
   the S23.
5. **"+1" said nothing.** "Movies is ready +1" hid that the other one was also
   ready, and a count across states (ready plus working) mixed different news.

Smaller gaps found on the way:
- An app opened while hatchd was not connected (engine restarting) and closed
  again before it reconnected never cleared its line: `visible` is not queued
  and hello only sends what is on screen at that moment.
- The line could appear while its window was not in front (a timer would then
  run out unseen).

## Intended behaviour (now built)

Principles: never stuck; news nobody asked for is quiet; ready clears once the
app is opened by any route or after a set time; several finished changes are
one honest line; nothing covers icons the person needs; failures stay until
seen but can be dismissed; the existing motion and tokens.

| State | Before | Now |
|---|---|---|
| Asked change working in another app | chip above the pill, until it ends | line inside the idle pill for 10 s from when the window is in front, then a breathing dot at the pill's end; the icon's ring as before |
| Asked change ready | chip until opened, forever | line inside the pill for 10 s once, then a dot; clears when the app is opened by any route, swiped away, or after 12 hours (the icon dot and the notification go with it) |
| Asked change needs you (failed, stopped halfway, sign-in, limit) | amber chip until opened | amber line inside the pill until the app is opened or the line is swiped away; no time limit |
| After-update fix (unasked) | "N changes working…", then "X is ready  Open" and a notification | the icon's ring while it runs; nothing after. The change is in the app's Changes list with Undo; a fix that failed is the Getting fixed screen's to show when the app opens |
| Several ready | "Movies is ready +1" | "Movies and Nearby Chat are ready"; three or more: "Movies and 2 more are ready". Open opens the one named first. A swipe clears them all |
| Several needs you | "A: that change didn't work +1" | "B and 1 more need you" |
| Mixed states | "+N" across states | the line speaks for the most pressing group only (needs, ready, working); the others show on their icons |
| Dismiss | none | slide the pill sideways or down past 64 dp (`cancelDragDistance`, the same as "slide to cancel" while talking); TalkBack: a Dismiss action on the line |
| Opened from the drawer, a notification or Recents | cleared only if hatchd was connected | cleared at once on the phone, and `seen` is queued for hatchd if it was away |
| Layout | 88 dp up, over the dock | inside the 64 dp reserve: covers nothing |

### Timings, and why

- **Line inside the pill: 10 s** (`bar.awayAnnounce`). The same as Undo
  (`bar.undoChipFor`): the time the bar already gives a person to act on news
  in the pill. Counted from the first moment the line's window is in front, so
  news that arrives while the phone is in a pocket is still announced once.
  Once per piece of news per JS instance, so going home and back does not
  re-announce it.
- **Ready lasts 12 hours** (`READY_FOR_MS` in hatchd, `HATCH_READY_FOR_MS` to
  override). A design choice, not a measurement: a change asked for in the
  evening still greets the owner in the morning; it is never yesterday's news on
  the home screen. The change itself stays in the app's Changes list.
- **Needs you: no time limit.** A failure the person asked about waits to be
  seen, but it is one swipe away, and it now sits inside the pill.
- **Swipe distance: 64 dp**, reused from `cancelDragDistance`.

## Code

- `hatchd/src/appStatus.mjs`: `unasked` entries for `started.afterUpdate`,
  dropped on done, error and needs; ready expiry (`READY_FOR_MS`, a timer for
  the oldest entry, filtered from `list()`, dropped on `load()`).
- `app/src/bar/awayLine.ts`: groups, the new lines, `awayShow` (line, dot or
  nothing), `isDismissFling`.
- `app/src/bar/HatchBar.tsx`: the line inside the idle pill, Open carved out of
  the pan like Undo, the swipe in the pan's pending state, the dot.
- `app/src/bar/AwayDot.tsx` replaces `StatusChip.tsx`.
- `app/src/engine/client.ts`: `appVisible` clears the line locally and queues
  `seen` while disconnected; `onVisibleChange` for the bar.
- `packages/kit/src/appStatus.ts`, `sdk/kit.d.ts`: `unasked` on an item;
  `statusSummary` skips it.

## Not changed

- The bar's own Done, Undo, red error, amber limit and the heard capsule: they
  are tied to a turn the person is watching, and they sit in or just above the
  pill for seconds only.
