# What to check on the S23

Newest build at the top. Tick a box by telling the manager session what you saw
("A2 step 3: worked" or "A2 step 3: the bar froze"). Anything odd is worth a line.

Download: https://github.com/JorikSchellekens/hatch/releases/tag/latest
(open in Chrome on the phone while logged in to GitHub, install hatch.apk over the old one)

---

## A4: Hatch as your home screen (APK from 2026-12-05 23:05 onward)

Never run on a phone yet. If it ever gets in your way, switch back: pull down the notification
shade, tap the gear (Settings) > Apps > Default apps > Home app > One UI Home.

1. [ ] Open Hatch once. Then press Home, choose Hatch, then "Always". (If not asked:
       Settings > Apps > Default apps > Home app > Hatch.) Expect your wallpaper, the date at the
       top, a dock (Phone, Messages, Browser, Camera), Hello and Tip Splitter near the bottom.
2. [ ] Tap Chrome: it grows out of the icon. Press Home: back on Hatch.
3. [ ] Swipe up on empty space: an A to Z list of all apps. Swipe down or Back to close.
4. [ ] Tap the bar, type "chro": the list filters to Chrome, last row "Make: chro".
       Type "chrome" and Enter: Chrome opens (nothing goes to Claude).
5. [ ] Long-press Chrome: its shortcuts, App info, Uninstall, Hide, Remove. App info works.
6. [ ] Long-press Hello: Change it, Send to nearby phone, Share as file, History, Delete.
       History opens the history sheet.
7. [ ] Drag one icon onto another: a folder. Open it, rename it, tap outside.
8. [ ] Long-press empty space > Widgets > Clock: it appears. Long-press it > Resize, drag, tap.
9. [ ] Long-press empty space > Home settings > Notification dots on. If Android says it is
       restricted: "Open App info" > three-dot menu > "Allow restricted settings", then turn it
       on again. Expect dots on apps with notifications.
10. [ ] Swipe down on empty space: the notification shade opens.
11. [ ] Hold the Hatch bar 3 seconds: a buzz and "Home screen options". Tap Close.
12. [ ] Type: put Chrome in the first slot of the dock. The dock changes when it is done.
13. [ ] From inside any app, press Home twice: page one, everything closed.
14. [ ] Does pressing Home feel instant? (target under 0.4 s)

---

## Sharing and apps from friends (APK from 2026-12-05 23:05 onward)

Never run on a phone yet. Allow "Nearby devices" when Hatch asks.

One phone:
1. [ ] Long-press Tip Splitter, tap "Share as file", save it (Files, or send it to yourself).
2. [ ] Open the saved Tip Splitter.hatch, pick Hatch if asked. Expect "Add Tip Splitter?"
       saying it starts locked. Tap "Add it": a second Tip Splitter appears. Open it: it works,
       and has no Hatch bar (apps from others can't be changed by asking).
3. [ ] Share Nearby Chat as a file the same way, import it, open the copy. Expect
       "Nearby Chat wants to use nearby phones. Allow?" with Allow once / Always / No.
       Tap No: it stays usable. Reopen: it asks again. Tap Always: it stops asking.
4. [ ] Open the built-in Nearby Chat: a "Running in the background" notification appears with
       Stop. Tap Stop: the app closes and the notification goes away.

Two phones (optional, both with Hatch):
5. [ ] Long-press an app on phone A, "Send to nearby phone", pick phone B. B shows
       "<A> sent you <App>. Add it?". Try again with Wi-Fi and mobile data off on both.
6. [ ] Open Nearby Chat on both, chat both ways, then lock B's screen and keep sending from A
       for 10 minutes: messages arrive on B as notifications.

---

## A3: change an app (APK from 2026-12-05 22:20 onward)

Needs A2's engine set up first (A2 steps 3 to 7). Never run on a phone yet.

1. [ ] Install over the old build, open Hatch, wait up to a minute. The bar should connect
       on its own (no Termux prompt). Behind the scenes the engine's key moved somewhere safer.
2. [ ] Open Tip Splitter and leave it alone 3 s: the bar shrinks to a thin moving wave line.
       Touch near the bottom: the full bar comes back.
3. [ ] Type: make the total bigger. While it works, tap the status line: a sheet shows it live
       with Stop. When done, tap Undo within 10 s: it goes back.
4. [ ] Swipe up on the bar: the chat shows your requests with short step lines. Try
       "Go back to here" on an older one, open History, try New conversation.
5. [ ] In any app, press and hold with two fingers: the bar opens for typing.
6. [ ] Ask an app: add a button that crashes when tapped. Tap it. Expect a friendly screen with
       "Undo last change" and "Fix it". Tap Fix it: the bar says "Fixing it..." and it works again.
7. [ ] On the home grid say: make everything rounder. Then: make all my apps dark.
       Open apps restyle without restarting; Undo reverts each.
8. [ ] Swipe up on "Ask Hatch" on home: "Recently made" lists your apps.
9. [ ] With a file manager, check that /sdcard/Hatch/.token no longer exists.

---

## Bluetooth and network (in builds from 2026-12-05 21:27 onward)

Two new apps appear on the grid: BLE Scanner and UDP Ping. Never run on a phone yet.
Report any red text word for word.

One phone:
1. [ ] Open BLE Scanner, tap Scan, allow the permissions. Expect rows of nearby Bluetooth
       devices (name or "Unnamed device", address, signal in dBm).
2. [ ] Also try Scan with Location switched off in quick settings: does it still find devices?
3. [ ] Tap Stop, tap a named device (earbuds, watch, TV). Expect "Connecting...", then
       "Connected" and a list of sections. Tap "Device name": it shows the name.
       Some devices refuse while paired to another phone; try another if so.

Two phones (optional, when you have a second phone with Hatch):
4. [ ] Phone B: BLE Scanner, "Be a test device", Start. Phone A: Scan, tap "Hatch test device".
       Greeting shows "Hello from <B>", Counter on Live ticks with B, "Say hi" shows on B.
5. [ ] Both phones on the same Wi-Fi, open UDP Ping on both, tap Ping on A: B appears with a
       round trip in ms. If nothing shows, try a phone hotspot (guest Wi-Fi often blocks this).

---

## A2: ask for an app (ready 2026-12-05, build from commit 631663c onward)

First time on a real phone. The engine setup and sign-in were only tested on the Mac,
so those are the steps most likely to break. If one fails, tell me which step and what you saw.

1. [ ] Install the new hatch.apk over the old one. Your Hello and Tip Splitter are still there.
2. [ ] Open Hello, go home, open Recents: does Hello's card now show its own icon (a letter on a
       colour) instead of Hatch's? (If not, One UI may ignore app task icons; tell me.)
3. [ ] Engine: Hatch offers to get the engine. Tap it. It downloads Termux (from GitHub, not
       the Play Store) and Android asks to install it. Tap Install, then come back to Hatch.
       If you already have the Play Store Termux, Hatch shows how to swap it.
4. [ ] Allow the permission Hatch asks for (it lets Hatch start the engine).
5. [ ] Hatch copies one line and opens Termux. Tap and hold in Termux, tap Paste, then press
       Enter. Go back to Hatch. This is the only time you see Termux.
6. [ ] Wait for the setup progress to finish. It downloads about 575 MB. Please time it
       (start to finish, and whether you were on Wi-Fi). The spec target is under 3 minutes.
7. [ ] Sign in with Claude: tap the button, log in on the page that opens. It should come back
       to Hatch on its own. If the page shows a code instead, copy it and go back to Hatch.
8. [ ] On the grid, tap the bar and type: Count my glasses of water today. Send.
       Expect: an icon appears quickly, the bar shows a moving wave and a status line,
       and the new app opens by itself while it is still being made, then Done.
       Please note roughly how long until it opened and until Done.
9. [ ] Inside the new app, tap the bar and type: make the buttons bigger.
       Expect: it changes in place. Then tap Undo within 10 seconds: it goes back.
10. [ ] Anything that felt slow, ugly or confusing: one line each.

---

## A1: it opens and runs apps (accepted 2026-12-05)

- [x] Hatch installs and opens
- [x] Hello and Tip Splitter both work
- [x] Recents shows them as separate cards with their own names
- [x] Hello's animation is smooth
- [x] Apps open fast from the grid
- [ ] Recents cards show each app's own icon (they showed Hatch's icon; see A2 step 2)
