# What to check on the S23

Newest build at the top. Tick a box by telling the manager session what you saw
("A2 step 3: worked" or "A2 step 3: the bar froze"). Anything odd is worth a line.

Download: https://github.com/JorikSchellekens/hatch/releases/tag/latest
(open in Chrome on the phone while logged in to GitHub, install hatch.apk over the old one)

---

## A thing's place in its own window, and the glass after a start (branch glass/next)

Kotlin changed, not built here: HomeLayerView and HatchHomeLayerModule (onQuiet), HomeCamera (new), HomeActivity (onHomeGone).

1. [ ] In an app swipe up on the field, slowly, then fast: its place follows the finger. Let go low: it goes down again. The same from the small mark.
2. [ ] Pull it further up, scroll, pull down from the top; open People, go back with Android's Back.
3. [ ] Trip Split, Add someone: the People page over the app, ready to send a link. In the same place: change what a person can do, stop a link.
4. [ ] Remove the app from its own place: the app closes, home offers Undo.
5. [ ] On home ask for a new app, touch "Working on": its place, with steps as they come. Stop works.
6. [ ] Open the field, tap the microphone, put Android's question aside: the sheet still stands, the field is glass, no dark block.
7. [ ] Restart Hatch: the field has nearly its final shade at once and turns to glass without a flash. Made icons are never letters (after the second start).
8. [ ] `adb logcat -s HatchGlass` while you use home for a minute: how often, "held the main thread" and "there after" in ms, the first one after installing above all. "none" means the picture failed. Nothing while a finger is down or the sheet is up.
9. [ ] Swipe home's page and pull the sheet up at once: are the old page's icons behind the glass, and for how long?
10. [ ] TalkBack: open a page of the place and go back: the focus is on the line you came from. Close it: on the field.
11. [ ] Font at its largest: nothing in the place is cut that matters.
   - Each canvas says "canvas N of React instance X, size: ready", then "M pictures in T ms" after each movement.
   - Open Automations, go Home, swipe up: home's 1080x2400 canvas must still say pictures. The app's canvases may have the same N, with another X.
   - The same after two apps in a row, after an app that Android ended, and with an app that draws on a canvas itself. Then back in the app: its own canvas still moves.
   - `adb logcat -s HatchKeyboard ReactNativeJS`: "up, H px, said by Android" (or "by looking": then Android's word did not reach the field), and "field: keyboard K dp, T ms after the tap; it waited at L dp".
     First tap after a start and after an app: the field is never behind the keys. L is 0 only until a keyboard was seen once.
12. [ ] Icons behind the glass are sharp, in the right place and the right way up, with the wallpaper between them (not black).
13. [ ] Right after installing, open the sheet many times in the first five minutes: it stays glass.
14. [ ] Dark wallpaper, Android in light mode, `bar.material: solid`: the sheet is dark. A light wallpaper in dark mode: light.

## The first minute, an invitation and a shared app on the sheet (branch glass/c)

Kotlin changed, type-checked but not built: Invites (new), ShareLinkActivity, HatchShareModule, HatchRuntimeModule (showWallpaper),
MiniAppActivity (the look of the Trying row), GroupNames, StoreMove, Copy. Seen in the browser stage only.
"The first minute", "Told when you're in" and "Sharing" below stay valid; where they say a dialog, it is now the sheet on home.

1. [ ] Clean install, open: your own wallpaper behind a solid sheet, no flash of another colour. Allow the folder: the sheet clears
       to glass in about a second, without moving. Write down whether it stutters. With a live wallpaper it stays solid.
2. [ ] Type half a wish, swipe Hatch away, open it: the words are in the field. Say it, tap Change: they are back, keyboard up.
3. [ ] At the end home arrives on the same wallpaper: no blank frame between the sheet going down and home.
4. [ ] With the keyboard up and the largest font: the question and the field are in view.
5. [ ] A friend's group link from a chat: home comes to the front with the question and stays up. Pull it down: a card on home;
       Open brings it back. Restart the phone before answering: it is there again.
6. [ ] Join without a name saved: only "Join as ..." or a typed name joins. In: "Tell you when friends change it?" once, Tell me or
       Later, then "You're in ..." and the app on its group.
7. [ ] Nobody answers: Later asks "Tell you when you're in?" once. Swipe Hatch away right after Join: you still get in later.
8. [ ] Tap a second invitation while the first is still joining: the second is asked, the first goes on by itself.
9. [ ] A shared app: Try it, percent, it opens with the Trying row. Press Home while it is being fetched: nothing opens over another app.

## Change it, on an app from someone else (branch fix/received-change)

Kotlin changed, type-checked but not built: Unlock (new), MiniAppActivity, HatchGrantsModule, SharedApps, Copy. The engine changed.

1. [ ] Open an app a friend sent, or a group from its "You're in" notification on a new phone while Hatch still gets ready: a small
       "Change it" bar is at the bottom from the first frame, over nothing of the app. It steps aside for the app's keyboard, and
       turning the phone keeps it above the navigation bar.
2. [ ] Tap it: "Make Chores yours to change it?". Not now: nothing changes. Again, Make it mine: the app starts again with what was
       in it, the usual Hatch bar open for typing. Ask for a change: it is made. Its group still works.
3. [ ] The same from "Change it" when you hold its icon on home. Your own apps open at once, with no question.
4. [ ] After that the maker changes the app: nothing on your phone changes, and its menu has no "Stop updates" and no "No longer updated".
5. [ ] A tried app: Trying and Keep it first; after Keep it, the "Change it" bar.
6. [ ] With the engine still downloading, ask for a change in an own app: the bar says "Getting Hatch ready…".
7. [ ] Changes, Remove: the conversation says "Take out: Bigger buttons", with no code, and that change goes, the rest stays.

## Told when you're in, and who is who (branch fix/told-when-in)

Kotlin changed, type-checked but not built: ShareLinkActivity, GroupUpdateNotice, GroupNames, Copy.

1. [ ] A new phone B (Android 13 or later, notifications never asked), A's Hatch closed. B opens A's group link: there is no Join until
       there is a name. Wait until "Nobody from the group answered yet": Later: Hatch asks "Tell you when
       you're in?". Tell me: Android asks. Allow, then open Hatch on A: B gets "You're in ...", and a tap opens the group.
2. [ ] The same with Later or "Don't allow": the next time nobody answers, Later does not ask again.
3. [ ] As 1, but restart B after Later and do not open Hatch there. Open Hatch on A and keep it open: the notification comes with the
       next catch-up (about 30 minutes; Android decides). Write down how long.
4. [ ] Tap Later while it still says "Waiting for a phone from the group": at most the question of 1, and Hatch goes on.
5. [ ] A group with 5 people of whom 2 are here: "2 here now". Two people without a name: each says when they joined, in the list and
       when tapped. After somebody is removed those times are still the same.

## Sharing screens, the menu that rests, words that show (branch fix/sharing-screens)

Two phones or emulators, A and B, in one Shopping List. No Kotlin changed.

1. [ ] B can only look: no field at the bottom of Shopping List, but one line, "You can look, not change anything here.", clear of
       the Hatch bar. B taps an item: nothing is drawn over anything. A makes B "can use it": the field comes back by itself.
       The same in Group Chat, Photo Feed (no round button) and Chores.
2. [ ] Shopping List, Clear, on a phone that can change things: "cleared, Undo" stands above the field, not on it.
3. [ ] A removes B while the list is open on B: the list stays, with "You're no longer in this group. What you had stays on this
       phone." Close Hatch on B, open it again: still there. Remove from this phone: gone, and the first screen shows.
4. [ ] Leave a group: the question says that what is in it goes from this phone, and it does.
5. [ ] Hold an icon in a middle column of home, near the top and near the bottom, on an emulator with density 420 (2.625):
       after half a second the menu draws no frames (was about 28 a second), and a screen reader reads its rows.
6. [ ] Signed out, Android 16, first open and coming back, 20 times: the bar always has its words. Also the steps in the
       conversation while Hatch works, and the bubble's cards.

## Reaching friends: a server that hands things on (branch feat/connect)

Kotlin here is type-checked, not built: GroupsEngine, GroupsCatchUp, SharedApps, ShareLinkActivity, GroupUpdateNotice, Copy.
Two phones, A (yours) and B, both on **mobile data** with Wi-Fi off, on different networks if you can. Steps 1 to 3 need no
server. From 4 on, one is running (packages/mailbox/README.md) and Hatch is built with its address (`SERVER` in GroupsEngine.kt).
Without one, Reaching friends has no choice of server: one line, links still waiting, and the report.

1. [ ] No server, both apps open: does a tick in the shopping list arrive? Write down the seconds, or "never", and the connection
       report of both phones (Home settings, Copy connection report). Read it first: no names, nothing you wrote.
2. [ ] The same with A on Wi-Fi. Then switch A to mobile data while both are open: how long until the next tick arrives?
3. [ ] Aeroplane mode on A, tick something: "No connection. Your changes are safe on this phone and go out later." Off again: it arrives.
4. [ ] Server on, step 1 again: it arrives, also when the report says that no phone is connected (then it went over the server).
5. [ ] A ticks something with B's Hatch closed for 5 minutes: "Sent, not yet received by B". Close A, turn A off, open B: it is
       there. How many seconds?
6. [ ] A sends a new link and closes Hatch. B opens it: "Nobody from the group answered yet", and that you need not wait. Leave
       both phones alone. B gets a notification when it is in; write down how long it took. Tap it: the app opens.
7. [ ] Step 6, but A stops the link before B opens it: B never gets in.
8. [ ] A shares an app and turns the phone off. B opens the link: it installs.
9. [ ] A removes B from a group: B gets nothing new, with the server too.
10. [ ] Stop the server: everything from step 1 works as it did. Start it: "Connected" comes back by itself.
11. [ ] Reaching friends, None: the words change, and groups still work when both are open.
12. [ ] A day of normal use with the server on: what does Android's battery page say for Hatch, against a day before this build?
13. [ ] A phone on the build before this one, in a group with both: everything arrives there while somebody is online.
14. [ ] Reaching friends in light, dark and the largest font.

## Sharing: who can do what, and one link (branch feat/sharing)

Two phones, A (yours) and B. Start with a group that already existed before this build, on both.

1. [ ] Update A only. The old group works both ways, nobody is missing, what B adds arrives. Update B: still so.
2. [ ] A, in Shopping List: Add someone. It reads well, in light, dark and the largest font. Pick "Can only look", Show the code,
       scan it with B's camera. How far away does it still scan? B's question says it can only look.
3. [ ] B sees the list and "You can look, not change anything here." Ticking something on B: a small message, and it does not
       change on A.
4. [ ] A taps B's name, "Can use it": B can add things within a few seconds. Back to "Can only look": B's earlier things stay.
5. [ ] A removes B. The words are right, B gets nothing new, B's old link does not bring it back.
6. [ ] A: long-press Chores, Share. The sentence, then "Send a link". B taps it: "A shared Chores" (or "Someone shared" when you
       are in no group together), Try it, percent, the app opens.
7. [ ] On B, "Trying Chores" with Keep it: in a row under the app: nothing of the app is behind it and its lowest
       button works; light, dark and the largest font. Type in the app: the row goes and comes back, no jump left. Go home: it is not on
       the home screen. Tap the link again: the same app opens, still with Keep it. Keep it: it is on the home screen.
8. [ ] Change Chores on A: B gets it, with Undo. B: long-press, Stop updates. Change it again: nothing on B, "No longer updated".
9. [ ] Try an app and do not keep it. A day later, after opening Hatch, it is gone, and so is what it kept
       (`adb shell run-as dev.hatch ls files/stores cache/apps`, on a debug build). Sign in to something or take a photo in another
       one while trying it, then Keep it: all of it is still there, also after closing Hatch.
10. [ ] Try an app while it asks for something (camera): the question is as for any app from someone else.
11. [ ] A phone without Hatch: the link's page shows the icon and name. Get Hatch, install, back to the page, Open Chores. Only
       the folder is asked, with "Opens next" and the name in view; then Chores opens over home. Swipe Hatch away at the
       folder step and open it: the same step. (The new page is not live until the site is published.)
12. [ ] Home settings, Share your home screen. B in a group with A: Try it, then Go back in Changes. B in no group with A: the words
       say only the look comes, and B's home still works as its own.
13. [ ] An invite sent from the old build (/j/), opened on B: Hatch asks to join. Do it before the site is published and after,
       also from inside a browser (its button), and once on a phone that still has the old build.
14. [ ] A taps B's name: "Invited by you." B invites C: A sees "Invited by B."

---
## A field above the keyboard, and the bar's words (branch fix/bar-and-field)

1. [ ] Signed out: Shopping List in a group, tap the field at the bottom: it sits just above "Sign in to Claude", which
       sits on the keyboard. Type, add, keyboard down: all back in place. The same in Chores, Trip Split and Group Chat.
2. [ ] The same signed in (the bar steps aside; its space stays empty), and in an app someone sent you.
3. [ ] In an app, tap the Hatch bar and type, send: the app behind does not move. Then tap the app's own field: it does.
4. [ ] A field in the middle of a long page: it stays in view when the keyboard comes.
5. [ ] Signed out, 20 times each: close Hatch from Recents and open it; open an app from cold; leave for another app and
       come back; reinstall. "Sign in to Claude" is in the amber bar every time, on home and in apps.
6. [ ] A change: status lines still roll, and the last one rolls into the done line.

## Every app its own things (branch feat/app-stores)

Make a backup of anything you would miss first: this moves saved secrets and databases, once.

1. [ ] Before installing: open an app of yours that keeps you signed in, and one with a list in a database. Install. Both are
       as they were. Home, drawer icons, Swapshop pictures, a photo in an app, a video and a web page in an app all show.
2. [ ] `adb logcat -s HatchStores` during that first start: no "not moved yet".
3. [ ] Start again: an app opens as fast as before. `adb shell am start -W` for home and one app, 10 times each, old and new
       APK. Send the numbers (needs measuring on the S23).
4. [ ] In an app of yours: pick a photo, save a file with `new File(Paths.document, 'a.txt')` and share it, print a page,
       take a picture. All work.
5. [ ] (second phone) Check that Swapshop has a picture: `adb shell ls /sdcard/Hatch/apps/swapshop/.hatch/icon.png`. If not, open
       Swapshop once and ask Claude for a change in it. Send Closed doors from the other phone, open it, wait (it takes a
       minute or two). Expect "0 fail". Send `logs/closed-doors.log`, whatever it says.
6. [ ] Tap "Ask for files", Allow once: it starts again and tries more. "0 fail, 0 unsure".
7. [ ] (second phone) An app from someone else that shows a picture, a web page and one that signs in: the pictures show. It
       is signed out once after this update; sign in, close it, open it: still signed in.
8. [ ] Sign in to a site in a web page of an app from someone else. The same site in an app of yours does not know you.
9. [ ] Unlock an app from someone else: its data is still there. Torrent, sent from someone else, says it has no worker
       until it is unlocked; then it works.
10. [ ] Turn on backup and make one. An app with a database, back from that backup on another phone (or after clearing
       Hatch's data): the list is there. Apps from someone else are signed out after a restore, your own on the same phone are not.
11. [ ] Memory of one app from someone else, before and after: `adb shell dumpsys meminfo dev.hatch`.

## Backup and restore (branch feat/backup): do this first

Use a spare phone for the restore if there is one. Needs a new native build.

1. [ ] Home settings, Backup, Turn on backup, A folder: Android's picker opens. Does Google Drive show up there? (We
       think not. If it does, tell us.) Pick a folder in Documents. The code shows; Copy and Send it to yourself work.
2. [ ] I've kept it. Turn on: "Backing up", then "Last backup: today, ...". How long did it take, and how big is the
       "Hatch backup" folder? Back up now again: much quicker, and the folder hardly grows.
3. [ ] Choose another place, Google Drive or another cloud app: save two files in Drive. Both get a size in Drive after
       two backups with a change in between. Restart the phone: Back up now still works.
4. [ ] Leave the phone charging overnight: "Last backup" is from the night. Home and the battery page show nothing odd.
5. [ ] Delete the folder, leave it charging: one notification, not one every few hours. Home settings says what to do.
6. [ ] New or reset phone: first screen, Restore (top right). Allow files, pick the folder, type the code with one
       letter wrong ("isn't right"), then right. The phone's name, date and number of apps are correct.
7. [ ] Restore: "Putting your apps in place" shows, then Hatch opens home by itself, not first run, and never the phone's
       other home screen. How long from the tap until home? Apps, their data, conversations, Undo and
       History, automations and places are there. Icons of Android apps fill in as the Play Store brings them.
8. [ ] An app from a friend still says "From ..." and asks again for what it may use. Claude asks to sign in.
9. [ ] A shared group: with a friend's phone on, new messages go both ways within some minutes. Before that the old ones
       can be read, and Home settings lists the group with Start again. The old phone switched on again breaks nothing.
10. [ ] Restore on a phone with apps: it says how many it replaces. On one where only the built-in apps were used, from Home
        settings: it says the backup takes the place of what they keep, and has Not now. Afterwards Go back to before brings them all back.
11. [ ] Force stop Hatch while it says "Getting your apps back": everything is as it was. Try again: works.
12. [ ] Restore a backup made with another code, then Back up now: the picked folder has a second folder beside the
        first, and the first is unchanged. Go back to before: Show the code shows the old code, and Back up now works.
13. [ ] Restore twice in a row, then Go back to before: the phone is as it was before the first restore.
14. [ ] Go back to before with many apps: how long until home shows? Again, and force stop Hatch while "Putting your apps in
        place" shows: open Hatch, it goes on and home opens. The same with a restart of the phone instead of a force stop. A minute later
        /sdcard/Hatch has no .restore. .before-restore stays for 7 days.
15. [ ] Turn off "All files" access for Hatch, Back up now: it says it couldn't read its files, "Last backup" stays.
16. [ ] An app with a worker that shares files (a torrent app): the Backup screen names it when its store isn't in it.
17. [ ] **Never locked out.** Restore, then turn off All files access, open Hatch, Go back to before: Hatch opens as it
        was and Home settings says it needs access. Don't do it: the message goes. Again, with access given and Try
        again: it goes back.
18. [ ] The halfway screen (it needs a stop at the right moment, so by adb on a debug build: put "moving": true and
        "step": "out" in files/hatch/restore.json after a restore and turn All files access off): Home shows "Hatch isn't
        done putting your apps in place", also after pressing home and after a restart of the phone. Allow files: Hatch
        opens by itself. Choose another home app opens Android's list. Look at it in dark and with large text.
19. [ ] Google Drive, two files: Home settings shows "Read back in full" under the place. Unplug during a backup by
        night: it says it was stopped, and the next one works.
20. [ ] After a restore an app from a friend with a sign-in asks to sign in again.
21. [ ] Reset phone with a screen lock and Google's backup on: is the code already filled in?
22. [ ] After a restore, delete /sdcard/Hatch/.before-restore with a file manager, then Go back to before: everything stays as
        it is, and Home settings names the apps that were deleted from there.
        Backup shows what the copies take. Delete the copies names apps that are only there; after it the space is free.
23. [ ] After step 18: dots on icons work without a restart of the phone, and so does double tap to sleep.
24. [ ] During step 18, with an update waiting and the screen off: Hatch still updates itself.
25. [ ] Dialogs over full screens: Home settings, Backup, Go back to before, Turn off and Delete the copies open in front, and
        Back closes only the question. The same in an app Claude makes with a kit Dialog and a Toast inside a Modal. Folders
        on home open and close as before.

---

## Asking feels instant (branch feat/instant; design/INSTANT.md)

hatchd changed. No Kotlin. Keep the journal of before: `adb pull /sdcard/Hatch/logs/journal.jsonl`, and compare with
`bun scripts/journal.mjs` after ("on screen after" and the knobs are new lines).
1. [ ] On home, say "hide the names under the icons". They go in under a second, Done says "Names under icons: off", Undo
       brings them back with every icon where it was. The same typed, and "bigger icons", "make the bar smaller", "dark mode".
2. [ ] Drag an icon, then "bigger icons", then Undo: the size goes back, the icon stays where you put it.
3. [ ] In Water: "set the goal to 10". Then "make it nicer": that goes to Claude as always.
4. [ ] Ask for a small change in an app ("make the title say Groceries"). It is on screen while the bar still says it is
       working, and Done follows. Does that feel right? Nothing blinks when Done comes.
5. [ ] The same, and Stop between the change showing and Done: the app is as it was.
6. [ ] Ask for a new app, on home. It opens with a first screen that works and fills in; typing in it while it fills in
       keeps the words. Note the seconds to the first screen and to Done.
7. [ ] Memory: `adb shell dumpsys meminfo dev.hatch` during a turn and a minute after it. The type checker is up during the
       turn and must be gone after it.
8. [ ] The first request of a new conversation starts at all (the rules are now one long argument to the CLI). An app that
       had a conversation before the update still answers.
9. [ ] Journal: `files`, `prepare` and `commit` of ten small changes (were 1954 and 1118 ms for prepare and commit).
10. [ ] Which model and effort: `HATCH_EXPERIMENT_KEY=<an API key> RUNS=1 KINDS=words bun hatchd/test/model-time.mjs`, then
       without RUNS and KINDS. It costs money on that key; it never uses the login.

---

## The first minute: say what you want (branch feat/first-minute)

Kotlin here is not compiled yet: EngineV2, HatchRuntimeModule, ShareLinkActivity, DefaultApps.
A clean install is needed: uninstall Hatch, move /sdcard/Hatch aside, install, open. Put it back afterwards.

1. [ ] **Home before the engine is ready:** clean install, open, "Look around first", allow the folder. Home is there at
       once with Swapshop and Automations and they open, while the download still runs. Never "Your home screen hit a snag".
2. [ ] The same with aeroplane mode on from the start. Then turn it off: the download goes on by itself, no tap.
3. [ ] Clean install, stopwatch: tap an idea, allow the folder (turn on the switch: Hatch comes back by itself, no back
       button), sign in (Hatch comes back by itself). Home shows it being made in the bar. Write down: seconds to home,
       to the first thing in the app, to Done, and what the download took. Keep all three ideas' results: they work?
4. [ ] Press or hold the microphone instead: Android asks for it, then it listens. No to the microphone: you can still type.
       Keyboard up: the question and the field are in view.
5. [ ] After saying it, swipe Hatch away, open it: the words are there, at the step still to do. Once more between
       Sign in and home, and once with the phone restarted: it is made once, not twice.
6. [ ] Sign in before the download is done: "Sign-in opens as soon as Hatch is ready", and it does. Close the browser
       halfway: "Open sign-in again" works. "No Claude plan? Look around first." leads to home, with what you asked for kept.
7. [ ] Folder refused (press back): it says why, the button is still there.
8. [ ] Less than 500 MB free: it says how much it needs; "Free up space" opens Android's page; after freeing, it goes on.
9. [ ] On home: "Hear when it's ready?" while the first app is made; "Keep Hatch as your home screen?" after it is there;
       the rescue button after that; "Keep automations running?" with the first automation. One a visit, No is for good.
10. [ ] Home settings, "What Hatch may do", and the same from the rescue: each row turns its thing on, says On on return.
11. [ ] A friend's link before Hatch is set up: only the folder is asked, then the link opens.
12. [ ] Update over the build you have: straight home, no first run, no question you answered before.
13. [ ] Settings of the engine on Termux: after the folder, the Termux steps, then the sign-in, then the wish is made.
14. [ ] TalkBack: title, text, ideas, bar, in that order; the card reads "You asked for ... Change". Largest font: all three
       screens scroll and the button stays in reach.
15. [ ] Allow the folder, and at once press Home and open Hatch again (two windows): home comes up whole.

## Automations with the screen off, home's reload, asking again (branch feat/swapnil-prs, PRs #3 and #4)

Timed automations. Swapnil's 24 hours on a Pixel 7 were before the changes of this branch: repeat step 2.
Get ready: `node hatchd/bundler/bundle.mjs examples/interval-probe`, copy that folder to
`/sdcard/Hatch/apps/interval-probe`, open Interval Probe once. Logs: `adb logcat -s HatchRules`.

1. [ ] Close and open Interval Probe five times. "Next run" does not move.
2. [ ] Unplugged, screen off, 24 hours, opening the app a few times. Its runs in Automations: about 96, no two at the
       same time, no gap much over 15 minutes (`due` and `lateMs` in the log). Then `adb shell dumpsys batterystats
       dev.hatch`: how long the wake lock `hatch:rules` was held. No sound and no notification that stays.
3. [ ] Close Hatch's windows, `adb shell am kill dev.hatch`, see that the process is gone (use another home app for
       this), screen off, `adb shell dumpsys deviceidle force-idle`. The next run comes on time (`react: cold`).
       While it runs and after: `adb shell ps -A | grep -i -e hatch -e bun -e claude`. No Bun, Claude or `:engine`
       process that was not there before. Then `adb shell dumpsys deviceidle unforce`.
4. [ ] "Remind me at <in 3 minutes>", phone off now, on after that time: the reminder comes once, not again after a
       second restart.
5. [ ] Two rules for now + 3 and now + 4 minutes: Do Not Disturb on, then off. Phone off now, on 10 minutes later:
       both ran, in that order. The same but on after 40 minutes: neither ran, Automations says "Missed".
6. [ ] A rule every 15 minutes, and one that asks Claude at the same time. The first runs on time while Claude still
       works; when Claude is done the notification with Undo comes.
7. [ ] Interval Probe open on screen while its rule runs: nothing flickers. In an app with a live connection, run its
       rule by hand: the connection on screen stays.
8. [ ] Android 12 only: take "Alarms & reminders" away from Hatch. Rules still run, later. Give it back: on time again.

Home and permissions.

9. [ ] Ask for a change to home from the conversation sheet. It is there when the turn ends, once, without a restart
       or a flash. Go back in Changes: the old home comes back. Then ask for a change that breaks home: the good
       home stays, no safe mode.
       Clean install, opened at once: if "Your home screen hit a snag" shows, home replaces it by itself when the
       engine has built it.
10. [ ] In an app that reads steps and sleep, choose No. Use it again: it does not ask. Its menu, Permissions: "Health
       Connect: steps (ask again)", not ticked. Tick, Cancel: nothing. Tick, Done: one question; No: still there.
       Tick both, Done: one question for both; Always: both are ticked next time and the app reads them.
11. [ ] The same in an app from someone else that uses Bluetooth: after Always it starts again once and Bluetooth works.

---

## Design polish: home, drawer, bar (branch design/polish)

1. [ ] Light mode: the clock and battery are dark in the drawer and Swapshop, white on home. Open Swapshop, go
       home, open the drawer, go back to Swapshop: right every time. Switch to dark with Swapshop open: they turn white.
2. [ ] Set a nearly white wallpaper: names, date, page dots, the resting bar and the clock turn dark at once. Set a
       dark one: white again.
3. [ ] Dock icons sit under the grid's columns. Open the bar: it does not touch them.
4. [ ] Drawer: slide down the letters at the right. The big letter follows the finger and the list lands on it, also
       with the finger off the strip. Starting a scroll on the last column does not catch the letters.
5. [ ] Keyboard up in the drawer: the letters thin out and stay clear of the field. Type nonsense: "No apps called" and
       "Make:" show.
6. [ ] Largest font size: names take two lines where they fit, icons in a row stay level, nothing overlaps.
7. [ ] Ask something vague ("make it blue") on home: the answers sit on a card above the bar; long ones wrap.
8. [ ] Open a folder and close it while it is still opening: it turns round without a jump.
9. [ ] TalkBack: the drawer's handle reads "Close apps" and a double tap closes it.
10. [ ] Flick the drawer shut and catch it half way, then flick it up; also catch it while it opens. No jump under the finger.
11. [ ] Open an app from home and from a folder: it grows out of its icon.
12. [ ] The conversation sheet: pull down a little, pause, let go: it comes back. Flick it: it goes. Catch it on the way.
13. [ ] Keyboard up and down with the bar open: the bar stays on the keyboard's edge all the way.
14. [ ] Stop the engine in Termux, ask for something: the bar says "Can't make changes now. Tap to fix it." within a few seconds, and tapping it helps.
15. [ ] Long-press an icon, drag, drop: a firm tick, then a soft one. The letters in the drawer tick once each.
16. [ ] Ask for a change and watch Working, Done, Undo and a question: the bar is never missing and never floats.
17. [ ] In an app, ask for something that also needs Home ("put a button for this on my home screen" in other words). At
       "Also change Home?" tap "Stop the change" in the bar; again, but swipe up and stop from the sheet. The app and
       Home are as they were, nothing in Changes, and after restarting Hatch there is no question. No still makes the rest.
18. [ ] Drawer up and down, slowly and by flick: "Ask Hatch" is gone before the icons reach it and back after they left.
19. [ ] Folder: the icon becomes the card and the card goes back to the icon, one thing all the way, never see-through.
20. [ ] Keyboard (its own commit, "For the phone test"; `git revert` it alone if it is worse): the bottom row of first run
       and Home's "Change it" sheet stay on the keyboard's edge up and down, with gesture and with button navigation.
21. [ ] Recovery (long-press the app, Recovery), Getting fixed and first run: the clock is readable, light and dark.
22. [ ] Centred texts (first run, empty screens) break into even lines, no single word on the last one.
23. [ ] Notifications: working says "Hatch" and the app's name; its channel is called "Making and changing apps".
24. [ ] Home settings at the largest font: every explanation shows in full; Developer explains Termux without cut lines.
25. [ ] Shopping List: tick one (one buzz, not two), Clear, Undo: the same items are back in the same order. Chores: mark
       done, Undo. Group Chat: a long message from someone else wraps and stays on the screen.
26. [ ] Automations: tap a saved place: it goes, and Undo brings it back. Times look like the phone's clock (12 or 24 h).
27. [ ] An app someone sent you that crashes: "Try again" is the main button, and nothing offers to have Claude fix it.
28. [ ] Largest font: a long one-word name on home ("Authenticator") shrinks a little before it is cut.
29. [ ] Long-press an icon: its name is on top, "Remove from Home" before "Delete", and the menu clears the status bar.
31. [ ] Text fields with several lines: the label does not touch the first line (it does in the browser's stand-in).

## Views that Android lost (branch fix/bar-stuck): do this first

The floating bar inside one app (2 of 6 sends on build 399), and the question with no Yes and No under it.
Needs a new native build (app/plugins/withMountOrder.js). Before anything else, see that it is in the build:
`grep -c hatch-mount-order app/android/app/src/main/java/dev/hatch/MainApplication.kt` after prebuild says 1.
1. [ ] `adb logcat -c`, then in one app, on a screen with no text field, 20 times: tap the bar, type a word, tap Send,
       let the turn finish (or Stop it). The pill comes down with the keyboard every time.
2. [ ] `adb logcat -d | grep SurfaceMountingManager | grep -E "reused|already has a parent|Unable to find viewState"`:
       nothing. ("Unable to find viewState ... for commandId blur/hotspotUpdate/setPressed" comes from
       MountItemDispatcher and was in good runs too: not this bug.)
3. [ ] A request that asks a question ("Also change Home?"), 5 times: the buttons are there and work.
4. [ ] Home, the drawer, the sheet, the bubble's sheet, onboarding, one scroll-heavy app: they look and move as before.
       The order of view changes is now React Native's own everywhere, so compare frame times with build 399 too.

## Sound that went on after its app closed (branch fix/bar-stuck)

1. [ ] An app that plays a long sound with useAudioPlayer. Playing: leave the screen that plays it (if it has more than one);
       play again and close the app in Recents. Silence both times, and no media notification stays.
2. [ ] Playing: ask for a small change ("make the title blue"). The sound goes on through the change without a gap.
3. [ ] Playing: ask for another sound file in its place. The old one stops. Never two at once.
4. [ ] The same three with a video (expo-video). A recording: close the app while it records; the green microphone dot goes.
5. [ ] An app that reads text aloud (expo-speech): close it in the middle of a sentence; it stops.

## The bar stuck half way up the screen (branch fix/bar-stuck)

Use a and b: two of your own apps made on this phone (not received ones), with a text field or just
their Hatch bar. Over adb, `K` shows what Android says about the keyboard:
`K() { adb shell dumpsys window | grep -iE "mCurrentFocus|type=ime|mImeShowing"; }` (the names differ between
Android versions: any line that says whether the ime source is visible will do), and
`P() { adb exec-out screencap -p > "$1.png"; }` takes a picture. `openApp() { adb shell am start -n dev.hatch/dev.hatch.runtime.MiniAppActivity -a android.intent.action.VIEW -d hatch://app/$1; }`
opens an app (from a shell this may be refused, as the activity is not exported: then tap it on home or in Recents).

To provoke it (build 273 or 399; it is a race, so try 10 times, quickly):
1. [ ] Open b, then home, then a. Tap a's bar (`adb shell input tap X Y` on it); wait for the keyboard.
2. [ ] With the keyboard up, go straight to b: `adb shell input keyevent KEYCODE_APP_SWITCH`, tap b's card.
       Also: `adb shell input keyevent KEYCODE_HOME` and open b; and swipe a away in Recents with its keyboard up, then open b.
3. [ ] `K` says the keyboard is not visible, `P b`. The bug: b's pill (Working, Done with Undo, a question)
       sits a keyboard's height up, or its idle pill is missing. To see it as a floating pill, have a
       change running in b ("make the title blue") before step 1.

To confirm the fix, on the new build:
4. [ ] The same steps, 10 times each: b's bar is at the bottom every time. Come back to a: its bar is at the bottom.
5. [ ] Normal use, in an app and on home: tap the bar, keyboard up, the bar sits just above the keys with the same
       gap as before; Back, the keyboard's own down arrow, or Send: the bar comes down in one move.
6. [ ] With the bar open for typing: the emoji panel, the suggestion strip, voice typing, another keyboard,
       one-handed, floating. The bar follows the height; with a floating keyboard it rests at the bottom.
7. [ ] Begin the back gesture with the keyboard up and let it go half way: the bar stays with the keyboard.
8. [ ] With the keyboard up: pull the shade down and up, screen off and on, a permission question, a dialog.
       Each ends with the bar on the keyboard or at the bottom, never between.
9. [ ] The bar's sheet (Reply), home's "Change it" sheet for an Android app, the bubble's sheet, and the
       first run's bar: each sits on the keyboard, and comes down with it. Drawer search: keyboard up at once.
10. [ ] `adb logcat -d | grep "keyboard leftover"`: nothing. If the bar ever hangs for a second and then
        drops, this line says which window and what Android reported (no words you typed). Send it.

## Lighter Hatch (branch perf/lean, hatchd 0.8.70)

Take the table on the build before and on this one: `scripts/perf/table.mjs`, same state (perf/PLAN.md 2).

1. [ ] The line above the bar lies still on home and in an app. Press it, let go: it moves, then settles. It moves
       while Hatch works or listens. The table's "frames drawn" row is 0 in a still app.
2. [ ] Open Chores, scroll down, open a screen, go home, use other apps for 2 minutes. `adb shell am send-trim-memory
       dev.hatch COMPLETE`: the log says "put away". Open Chores: same screen, same scroll, no blank.
3. [ ] The same with half a sentence typed, with a timer running and with music playing: none is put away.
4. [ ] Leave Hatch for a minute: `adb shell ps -A` shows no Claude. During a change, or with a question open, it stays.
       Come back, press the bar, ask: the journal's `start` phase says what the first change cost.
5. [ ] Two phones: leave Hatch for 5 minutes, let a rule save in a shared app: the friend has it within 30 s, and
       the log (HatchGroups) shows no network after.
6. [ ] Swapshop: looks as before, Get turns into Got when the app is in. Many apps scroll smoothly.
7. [ ] Send and open a file of a few MB in a shared app; over 64 MB says it is too big.
8. [ ] Termux fallback (only a phone or emulator that has Termux set up; not your own). With the built-in engine
       unable to start: Settings > Developer says so with the reason, and Share opens the share sheet. Restart the
       phone 4 times: the log (HatchEngine) says "trying the built-in engine again" 3 times, never a 4th.
9. [ ] The same phone with a build whose engine works, started while a long change runs: the change finishes first,
       then the log says "changing over". Hatch asks you to sign in once; the next change to an old app works.

## Everything together: the short list (branch test/next, hatchd 0.8.50)

Steps marked (owner) need your own accounts, your eyes or a second phone. The longer lists are below.

1. [ ] Install over the build you have, open Hatch. Home with your changes, icons, drawer, Chores and
       your copies are there. "Hatch updated your home screen" shows if Home changed.
2. [ ] In an app with a list and a form: scroll, open a note, type half a sentence, ask "make the Save
       button bigger" and keep typing. It comes in about 2 s after you stop; the words and the place stay.
3. [ ] Hold a dialog open while a change finishes. The bar says "Your change is ready"; Show brings it in.
4. [ ] In the same app: "let me log one from where I see all my apps". "Also change Home?": No, then
       again with Yes. With Yes both change at the same moment, and one Undo takes both back.
5. [ ] Ask it once more and tap Stop at the question. Neither screen moves.
6. [ ] (owner) Change AntennaPod ("call Subscriptions My shows"), confirm Android's installer, then Undo a
       second change. While it works, home stays quick and `adb shell ps -A | grep dev.hatch` lists `:apkcopy`.
7. [ ] (owner) Turn the Hatch bubble on, give both permissions, open the copy, ask through the bubble.
       The sheet opens over the app; no bubble on home, the lock screen or a banking app.
8. [ ] (owner, second phone) Open Closed doors from a friend's phone: "0 fail". Ask for files, Allow once:
       it starts again once, still "0 fail".
9. [ ] `adb pull /sdcard/Hatch/logs/journal.jsonl`, `bun scripts/journal.mjs journal.jsonl`: one line for each step
       above, one `shown` for step 3, the copy's line as `android:...`, and none of your words.
10. [ ] (owner) Home, History, Go back on the Home update. Install the next build: what it had added returns.

## Keep the place: changes while you use an app (branch feat/keep-place, hatchd 0.8.40)

Ask Hatch for a small test app first: "Make an app with a list of 60 notes; a note opens its own
screen with a form (title, text); a minute timer with Start on the first screen; a button that
plays a long sound." Then, each time, ask from the bar and keep using the app.

1. [ ] Half a form: open a note, type half a sentence, ask "make the Save button bigger". The words
       are as you left them. One change on screen, not several.
2. [ ] Keep typing while it works: nothing changes under your fingers. About 2 s after you stop, it
       comes in, with the cursor and keyboard still there. Keep a dialog open for long: once it is
       closed the change comes in, or the bar says "Your change is ready" with Show.
3. [ ] Scroll far down, open a note (two screens deep), ask "show the date under the title". You are
       still on that note; Back, and the list is where it was.
4. [ ] Start the timer, ask "make the timer text blue". It counts on and does not jump.
5. [ ] Play the sound, ask "add a pause button". The sound goes on with no gap.
6. [ ] Type in a form, ask "call the title field Subject, in the code too". Your words are still there.
7. [ ] A failed change: ask for something it gets wrong (tell me what you asked). In the end the app is
       as it was, with your words.
8. [ ] Undo after each of these: the same calm change, the wash runs the other way, your place stays.
9. [ ] Ask for a change, then go home before it is done. Come back: the new version is there.
10. [ ] With an app open, change the text size in Android Settings and come back: same screen, same words.
11. [ ] Home: ask for a change while the drawer is open and scrolled. The drawer stays.
12. [ ] After an Undo, open Changes: "Now" is on the change before the undone one.
13. [ ] Watch for a flash, a blank frame or a jump in any of these. Send the app's log: it has the time
        of each new version in ms (`[hatch] new build`).
## Hatch bubble (hatchd 0.8.30)

Owner idea: Hatch's own small bubble over any Android app, in place of the "Ask Hatch" tab
injected into copies. Start from Home settings with the bubble off.

1. [ ] **Turning it on.** Home settings, **Hatch bubble**: turning the switch on first shows
   the explanation (what it does, the two Android permissions, never on banking, lock screen,
   calls, full-screen video). **Not now** leaves it off. **Turn it on**: two rows appear,
   **Allow Display over other apps** and **Allow Usage access**; each opens the right Android
   screen. Grant both, come back: the rows are gone. Turn it off and on again: no
   explanation the second time.
2. [ ] **Where it shows.** Open AntennaPod (or any app Hatch may change): a round bubble
   with the Hatch mark appears at the right edge, low, within about a second. Open a copy:
   it shows. Hatch home, a Hatch app, Android Settings, the Play Store installer, a banking
   app (Revolut), the lock screen: no bubble. The first time on a big app it may take a
   few seconds to appear (Hatch checks the app once; then it is remembered).
3. [ ] **Touches.** With the bubble on screen, use the app normally, including right next
   to the bubble and the bottom gesture bar: every touch reaches the app, no "touch
   blocked" toast, no lag. Drag the bubble to the left edge and up: it snaps to the edge;
   leave the app and come back: it is where you left it (per app).
4. [ ] **Calls, video, keyboard.** During a phone call and a WhatsApp call: no bubble.
   Play a video full screen (YouTube): the bubble hides, and comes back when you leave full
   screen. Tap a text field in the app so its keyboard opens: note whether the bubble hides
   (it should; whether Android tells an overlay about another app's keyboard and status
   bar is unknown until this check).
5. [ ] **Tap: the bar.** Tap the bubble on an app with no copy yet: the first time on this
   phone, the "Changing {name}" note (starts fresh, Android asks once). **Change it**: the
   Hatch bar opens over the app, typing, "What should change?". Type or hold the mic. Send:
   the sheet closes and the bubble shows the ring of dots turning. Leave the app and come
   back: the ring is still there. When the change adds a permission, the bubble gets a dot;
   tap it: the bar asks "This change lets {name}: ..." with Allow and change.
6. [ ] **Done and Undo.** After Android installs the change (the first time with its
   confirm), the copy opens; the bubble shows "Done | Undo" for 10 s with a draining line.
   Tap **Undo** (a second change, not the first): the ring again, then Done; the change is
   gone. Tap the bubble while it works: the conversation with Stop.
7. [ ] **Long-press.** Hold the bubble: "Hide the bubble on {name}", "Turn the bubble
   off", Cancel. Hide: it is gone on that app only. Home settings shows "Hidden on 1 app";
   tap it: it is back.
8. [ ] **Assistant gesture.** With Hatch as the digital assistant, use the gesture in an
   app: the same bar opens over the app. On Hatch home: "Open an app first, then ask."
   Choose Hatch as the assistant again first if Android forgot it (the entry has a new name).
   `adb shell am start -n dev.hatch/dev.hatch.launcher.BubbleSheetActivity`: refused.
9. [ ] **Cost.** With the bubble on, use the phone normally for an hour, then
   `adb logcat -d -s HatchBubble | grep poll`: one line per 300 reads with the average and
   worst time of a read; write them here. Compare Hatch's battery use in Android's battery
   screen with a day with the bubble off. Needs measuring on the S23.
10. [ ] **The question.** Ask for a change that needs a permission: the whole list shows above
   **Allow and change**, also when it is long (it scrolls).
11. [ ] **Windows over it.** With another app's floating window over the bubble's Undo, tap there:
   the sheet opens, nothing is undone. With the sheet open, the floating window is hidden.

---

## App copies (PR #2 with review fixes, hatchd 0.8.30)

Test app: AntennaPod 3.13.0 from F-Droid (open source, no Play licence checks).
Install it first: `adb install antennapod.apk` from
https://f-droid.org/repo/de.danoeh.antennapod_3130095.apk, open it once, subscribe to
one podcast. Hatch must be the default home, signed in to Claude, built-in engine.
Keep `adb logcat -s HatchAppCopies` running.

1. **First copy and the note.** Hold AntennaPod on home, tap **Edit a copy**. The note
   "You’re making a copy for yourself. Some apps don’t allow this; Hatch refuses apps
   that check for copies." shows with **I understand**; **Make the change** stays
   disabled until it is tapped. Ask: "Change the Subscriptions title to My shows".
   While it runs, go back to home and open the drawer: icons and the app list load at
   once (nothing waits for the copy). Logcat shows `copier heap limit X MiB -> Y MiB`:
   note both numbers. `adb shell ps -A | grep apkcopy` shows `dev.hatch:apkcopy`.
2. **Manifest review.** Ask for a change that needs a new permission: "Add a button
   that takes a photo for the episode notes". If Claude adds the camera permission, the
   screen lists "use the camera (android.permission.CAMERA)" with **Build it** and
   **Don’t build**. Tap **Don’t build**: "Nothing was built". Ask again and tap
   **Build it**: the build goes on. (If Claude solves it without a permission, nothing
   is listed: note that.)
3. **Install.** Stay on the Hatch screen: Android's installer opens; confirm. Then
   repeat a change and switch to another app while it builds: a notification "Your
   copy of AntennaPod is ready to install" appears; tapping it opens the installer.
4. **The copy replaces the original.** After install: the drawer shows one AntennaPod,
   with the Hatch dot, in the same home cell, folder or dock slot as before; search
   "AntennaPod" in the drawer and in the Hatch bar finds one. Tapping it opens the copy
   (the change is there). `adb shell pm list packages dev.hatch.copy` lists the copy;
   the original is still installed. Home settings, **App copies**, lists it.
5. **No tab inside the copy.** The copy has no "Ask Hatch" tab any more (the Hatch
   bubble replaced it; see "Hatch bubble" below). A copy built before this change loses
   its old tab at its next change. Long-press the copy's icon on home: **Change it**,
   **Back to the original** and Uninstall are there; no share row.
6. **Second edit updates in place.** Ask for a second change from the Hatch bubble.
   Android offers an update (not a new app); both changes are present; the copy's
   subscriptions and settings are kept. `adb shell run-as dev.hatch du -sh
   no_backup/app-copies no_backup/app-copy-work`: one tree for AntennaPod, no leftover
   work folder after the build.
7. **Back to the original.** Long-press the copy, **Back to the original**. Hatch says
   so and Android asks to uninstall the copy. Accept: the original AntennaPod is back
   in the same cell without the dot, and `run-as dev.hatch ls no_backup/app-copies` no
   longer lists de.danoeh.antennapod. Repeat once and cancel the uninstall: the original
   shows, the copy is hidden from the drawer and listed in settings as "Not in use".
8. **Uninstall outside Hatch.** Make a copy again, then `adb uninstall <copy package>`:
   the original comes back on home, and the project folder is gone.
9. **Refusals.** Try **Edit a copy** on an app that checks Play licences (any paid Play
   app, or one with Play Integrity, for example a game from the Play Store): "This app
   checks whether it's a copy, so Hatch won't copy it." Try a banking app: "Hatch doesn't
   copy banking or payment apps." Nothing is decoded (no folder in no_backup/app-copies).
10. **Original updated.** With a copy installed, update the original (`adb install -r`
    a newer F-Droid AntennaPod): the copy's menu shows **Update your copy**; it opens
    the edit screen with the earlier requests listed for review.

### Changes to Android apps as turns (feat/pr2-progress)

11. **Refused before typing.** Hold Revolut (or any banking app): the menu shows
    "Hatch can't change Revolut" with "Hatch doesn't copy banking or payment apps." under
    it, greyed. Nothing to type.
12. **First change.** Hold AntennaPod, **Change it**: the note "Changing AntennaPod / Hatch
    makes your own version..." with **Change it**. Then "What should change?". Type
    "Change the Subscriptions title to My shows", send: the sheet closes at once and
    home is free. The bar's Working pill rolls "Looking at your app…", "Making changes…",
    "Getting AntennaPod ready…", "Android asks once to install it". AntennaPod's tile
    (home, drawer, drawer search) keeps its icon and label with the turning ring the
    whole time. Open another app meanwhile: the away line "Changing AntennaPod…" shows in
    its bar. `adb logcat -s HatchAppCopies` shows no `UninitializedPropertyAccessException`.
13. **Install and Done.** Confirm Android's installer: the bar says Done (with Claude's one
    line), the tile becomes the copy (same icon, Hatch dot) without a blank frame or a
    second AntennaPod, and the copy opens by itself if home was in front (note whether it
    did and how it felt). Leave before confirming: "AntennaPod is ready" in the away line
    and the ready dot on the tile; opening the app clears both.
14. **Permissions asked in the bar.** "Add a button that takes a photo for the episode
    notes": if Claude adds the camera permission, the bar asks "This change lets
    AntennaPod: use the camera..." with **Allow and change** / **Don't change**. Don't
    change: "Stopped. Your app is as it was."
15. **Stop.** Ask a change, open the sheet, Stop: "Stopped. Your app is as it was.", the
    ring closes, `run-as dev.hatch ls no_backup/app-copy-work` is empty within a minute.
16. **Second change: silent update.** Ask a second change. Note whether Android asks to
    confirm the update (it should not on Android 12+ when Hatch installed the copy:
    `setRequireUserAction(USER_ACTION_NOT_REQUIRED)`). This needs the phone to verify.
17. **Undo.** Tap Undo on the second change's Done: "Undoing…", then "Undone"; the first
    change is still there, the second is gone, data kept. Undo on the first change: the bar
    says to use Back to the original.
18. **Failure and Try again.** Turn off Wi-Fi mid-change: the bar shows the failure with Try
    again; the tile's ring stops, the original stays; Try again runs it again.
19. **Hatch killed mid-change.** `adb shell am force-stop dev.hatch` during "Getting
    AntennaPod ready…", reopen home: within ~20 s the tile shows needs you and the away line
    "AntennaPod stopped halfway". During "Android asks once to install it" instead: the
    installer's answer still ends it (Done or why not) after Hatch is back.

On the Mac: `bun run check` (hatchd tools, intents, shortcut moves) and in
app/android `./gradlew :hatch-launcher:testDebugUnitTest` (JVM tests; set
`HATCH_COPY_ROUNDTRIP_APK=/path/antennapod.apk` for the full decode/edit/build round trip).

---

## Phone-wide performance

Use the same phone, refresh rate and resident apps for each build. Collect cold and warm samples separately.

With [Perfetto Trace Processor](https://perfetto.dev/docs/analysis/trace-processor) available, run
`python3 scripts/perf/android.py run.pftrace --serial DEVICE --package PACKAGE --seconds 30 > run.json`.
Repeat each interaction scenario with a new trace path and take the median of at least three runs. Omit
`--serial` to reanalyze an existing trace. Check `data_loss` and report the whole process tree.
Confirm that the injected gestures worked in the intended window. Use the same Home customization and keyboard
configuration for both builds. Let post-install checks and downloads finish before measuring idle CPU.
For a static prompt, also record a foreground trace with no touches to catch unnecessary frame callbacks.
Add `--power` to capture hardware power rails on supported phones. These measure device-wide
power, so use the same foreground workload, display brightness, charge and thermal conditions.

1. Trace a cold Home start, a warm return from an Android app and the drawer sequence below. Record tap-to-content and dropped frames. Compare returning to the same spot in the Android app.
2. Open a local mini-app cold and again from Recents. Repeat with a received app before and after the spare warms. `adb logcat -d -s HatchOpen HatchInstances` shows first draw and spare lifecycle. When leaving Hatch, confirm that a memory trim releases only the unused spare. Reopen the received app and check permissions and retained data.
3. With a regular Android app in front for 30 s, capture Perfetto CPU scheduling and process memory. Include `dev.hatch`, `dev.hatch:engine` and their Bare/Bun children. Pair that with `adb shell dumpsys meminfo dev.hatch` and system available memory. Repeat after opening and closing several mini-apps to check for accumulating memory.
4. Run a Hatch turn, leave it for an Android app, and return. The turn completes and the bar animation resumes when visible. Repeat with a rule that runs a background action. The idle background capture should not include either workload.
5. Compare equal screen-off intervals on battery with the same network and background settings. Record device charge, thermal status, Hatch wake locks and CPU/network deltas from `adb shell dumpsys batterystats dev.hatch`. Measure idle, scheduled rules, and any explicitly enabled nearby background app separately.
6. Open the conversation sheet with recent apps and return to the drawer. The icons should appear without blocking the slide-in or forcing Home's sizes to regenerate. After bundling a mini-app, wait 30 s for the esbuild process to exit, then bundle another edit and verify that it completes.

---

## Home and drawer responsiveness

Pixel 7 build 241 baseline, personalized Home, two warm opens, a four-character search and two closes.
Perfetto recorded 7 app-deadline misses across 98 Home frames. The slowest frame was 71.5 ms.

1. On the same device and refresh rate, repeat the drawer sequence three times per build with Perfetto's FrameTimeline, CPU scheduling and app view tracing. Compare the Home layer's app-deadline misses, slowest frame and longest Fabric mount slice.
2. Repeat immediately after a fresh process start. Record the `home first full frame` log, watch for icons arriving after the first drawer swipe and check when the search keyboard appears.
3. Scroll quickly, use the letter scrubber, type a search and press Enter. On a personalized Home that focuses search while swiping, check that it still does so.
4. [ ] Landing PR #1 on main (hatchd 0.8.16). On the owner's personalised Home, after the built-in update merges: open the drawer right after a fresh start and again warm. The list is filled (never empty, also if your index.tsx does not pass `prepared`), the search field has the cursor, the keyboard comes up once with no flicker or hide-and-show, and the Ask Hatch pill is gone while the drawer is open. Record one Perfetto trace of this sequence and compare app-deadline misses with the table in PROGRESS.md.
5. [ ] Icons after the merge: home, drawer, the bar's Recent list and Shelf show every mini-app icon; delete a mini-app, force-stop Hatch, open home: `adb shell run-as dev.hatch ls cache/app-icons` has no folder for it and no flat `<id>-<key>.png` files.
## Swapshop, the friends' app store (APK after feat/swapshop)

Not built with Gradle here; rendered on the Mac only (research/premium/swapshop/). Needs two phones.

- [ ] 1. Swapshop is in the drawer after the update; the old Shelf app is still there, unchanged.
- [ ] 2. Open a shop ("The flat"), Add a friend, the second phone scans the QR and joins.
- [ ] 3. Put your apps up: tap Chores and one app you made. Hatch asks "Swapshop wants to share your apps
  as links" once. Each app drops onto your plank. Take one down: it leaves.
- [ ] 4. Second phone: your plank shows those apps with Get. Tap one: Hatch's question opens. Try it, Keep it,
  come back: the Get tag turns into a check within a few seconds. Tap it: the app opens.
- [ ] 5. Android Back: from the chooser to the shop, from the shop to the list of shops, then out.
  With Swapshop open in Recents, Back in another app still works normally there.
- [ ] 6. Rename an app you put up ("call it Brew"): the friend's plank shows the new name after sync.
- [ ] 7. `adb logcat | grep "icon "` or logs/swapshop.log: note the icon sizes ("icon chores 144 N").

---

## Closed doors (APK after arch/next)

Not built or run on a phone yet. Needs a second phone, or a `.hatch` file of `examples/closed-doors`.

1. [ ] Before anything else: home draws its icons, the drawer opens, Chores opens, a photo in an app
       shows, and a Hatch update downloads. (The file check changed for every app.)
2. [ ] Send Closed doors from the other phone and open it. Expect: no question, "0 fail". Any "FAIL": send `logs/closed-doors.log`.
3. [ ] Tap "Ask for files", Allow once. Expect: the app starts again by itself within a few seconds
       and lists eleven more lines, all "pass". Note the seconds.
4. [ ] Close it from Recents and open it: the file lines are gone again (Allow once ended).
5. [ ] Tap "Ask for files", Always. Close, open: the file lines are there without a question.
       Long-press its icon, Permissions, untick files while it is open: it starts again without them.
6. [ ] An app from someone else that uses the camera or location: open it, answer the question with
       Allow. Expect: it works after one restart for each permission, and the next open has none.
7. [ ] The same with No. Expect: the rest of the app works; the part that needs it says "Not allowed".
8. [ ] An app of yours that saves or picks a file still does.
9. [ ] Memory and open time of 2, 4 and 8 instances, unlocked and not touched, on a release build:
       `node scripts/perf/instances.mjs --serial DEVICE > instances.json`. Send the table.

## What Hatch did, in one file (APK after arch/next, hatchd 0.8.29)

Not run on a phone yet.

1. [ ] Make three changes in an app, stop a fourth, and run one rule. Then
       `adb pull /sdcard/Hatch/logs/journal.jsonl` and `bun scripts/journal.mjs journal.jsonl`.
       Expect: five lines that match what you did, and a table of where the time went.
2. [ ] In the file, the four turns have `phases` that add up to `ms`. Nothing you typed is in it.
3. [ ] Turn off Wi-Fi and data, ask for a change. Expect: the bar says why it could not, and the
       file's last line has a code and the same reason.
4. [ ] Share an app and open a share link on this phone. Expect: one line each, without names of people.
5. [ ] Use the phone for a day, pull it again, and send the table to the session: it decides what
       to make faster.

## Updates of the built-in apps (APK after arch/next, hatchd 0.8.28)

Not run on a phone yet. The first update after this build still works from history; the exact
record starts there, so steps 2 to 4 need one more build.

1. [ ] Install over a personalised Home. Expect: your changes and Hatch's are both there. If it says
       it kept your version, note the reason it gives.
2. [ ] Install the next build. Expect: the same, and no file you did not touch is different from the
       shipped one.
3. [ ] Home, History, Go back on "Hatch updated your home screen". Expect: home as before the update.
4. [ ] Install the next build after that. Expect: what the undone update had added is there again,
       with the new things.
5. [ ] `adb pull /sdcard/Hatch/apps/.git`, then `git for-each-ref refs/upstream` in it: one line for
       each built-in app.

## Also change Home? (APK after arch/next, hatchd 0.8.27)

Not run on a phone yet.

1. [ ] In an app of yours, ask "add a button for this to my home screen". Expect: no question;
       both change; one Undo takes both back.
2. [ ] In the same app, ask "let me log one without opening the app, from where I see all my apps".
       Expect: the bar asks "Also change Home?" with Yes and No above it. Tap No: the app may
       change, home does not, and the reply says so.
3. [ ] Ask it again and tap Yes. Expect: it goes on by itself, both change, one Undo for both.
       Note the seconds between Yes and the next status line (Claude starts again there).
4. [ ] Ask it again, leave to another Android app before the question. Expect: a notification
       "It has a question for you."; opening it shows the question in the app's bar.
5. [ ] On home: "I always want big numbers". Expect: "Saved for all your apps: ..." with Undo.
       Tap Undo, then ask "what do you know about my taste?": the line is gone.
6. [ ] "Make everything rounder", then Undo. Expect: all apps change when it is done, and back.
7. [ ] On home: "remind me at 21:00 to drink water". Expect: no question, the rule is there.
8. [ ] Move an icon on home, then ask home for a change and tap Stop. Expect: the icon stays moved.
9. [ ] Ask for a change that names home, and force-stop Hatch while it works. Open Hatch. Expect:
       both apps as before, and "stopped halfway".
10. [ ] How often it would ask, from your own history (prints counts only):
       `node scripts/count-taps.mjs <a copy of the apps folder>`.

## Mini-app icons stay drawn (APK after the "Icons never go blank" commit, fix/icons-vanish)

Before this, any request for a mini-app icon at another size (the bar's Recent list, an app
like Shelf calling launcher.miniApps.icon) deleted the file the grid and drawer showed, so
icons went blank (only the "made with Hatch" dot left).

1. [ ] Open the drawer and home: every mini-app icon is drawn.
2. [ ] Open Shelf (or any app that lists every app's icon), let it load, go home.
       Expect: every icon on home and in the drawer still drawn, also after a few minutes.
3. [ ] Tap the bar, open the sheet's Recent list, close it. Open three mini-apps from the
       drawer one after another, going home each time. Expect: no icon goes blank.
4. [ ] In the drawer, search "esp" (Espresso) and a few other names: each result has its icon.
5. [ ] Force-stop Hatch (Settings, Apps, Hatch, Force stop) and press Home. Expect: icons drawn
       in the first frame, none blank.
6. [ ] If any icon is blank: note which, what you did just before, and run
       `adb shell run-as dev.hatch ls -R cache/app-icons | head -50`.
## Shelf gaps: share links as text, Hatch links in apps, clipboard ask, FAB, keyboard (APK after feat/app-links-api)

Not compiled with Gradle here (no build run); nothing has run on a phone yet.

- [ ] 1. In a new app of yours: "show the share link of Chores". It asks "<App> wants to share
  your apps as links. Allow?". Always: the link shows; asking again gives the same link.
  No: the app says it could not, nothing is shared.
- [ ] 2. On a second phone, an app calls `hatch.device.openUrl(link)` with that link: Hatch's
  "Someone shared Chores" opens (not Chrome). Try it, Keep it: Chores is there, locked.
  Same for a group invite link: the join question opens.
- [ ] 3. An app of yours reads the clipboard (Paste button): "<App> wants to read what you
  copied. Allow?". No: nothing is read. Copy buttons (setStringAsync) never ask.
- [ ] 4. An app with a kit FAB and a long list: scroll down, the FAB slides off to the right;
  scroll up or reach the end, it comes back. Open Add someone (QR dialog): no FAB over it.
- [ ] 5. Keyboard up on a kit text field (Group Switch name field): tap a button just above
  the keys (around 540,1370 on the S23): the button presses, the bar does not open. The bar
  pill is gone while that keyboard is up and back when it closes.

---

## What the site promises: screenshots, notification brief, near a pharmacy, apps that expire (APK after feat/site-capabilities)

Kotlin compiled on the Mac (gradle compileDebugKotlin); none of this has run on a phone yet.
Notification access, location all the time and Claude sign-in are needed.

Screenshot to calendar (media trigger + claude "answer"):
- [ ] 1. In the bar: "Whenever I screenshot a gig poster or train ticket, add it to my
  calendar". Claude should write a rule `media {kind: screenshot}` -> `claude` with
  `answer` (title, start, end...) -> an `action` of a calendar app (it may make one).
  The Done card asks for photos (Android) and "New screenshots and photos" (Hatch).
- [ ] 2. Screenshot a gig poster from the web. Within a minute an event is in the
  calendar app. Automations' recent runs show the rule ok. Say how long it took.
- [ ] 3. Screenshot something that is not an event (the home screen): the run log shows
  the claude step ok with skip, no event, no notification.
- [ ] 4. `adb shell run-as dev.hatch ls files/hatch/rules/media`: at most 10 pictures.
- [ ] 5. Android 14: choose "Select photos" instead of "Allow all": Automations should
  still say photos is needed (selected photos do not see new screenshots).

Morning brief from notifications (claude "with": ["notifications"], target home):
- [ ] 6. "At 7:30, scan my overnight notifications and put anything that actually needs me
  on my home screen." The rule's claude step has `"app": "home"` and `"with":
  ["notifications"]`; the ask says "Your notifications".
- [ ] 7. Get a few notifications, then Run now in Automations. Home shows a short brief;
  Changes on home has it with Undo. `adb shell run-as dev.hatch cat
  files/hatch/notifications.jsonl | wc -l` is above 0; turn the rule off, wait for a sync
  (open Automations): the file is gone.
- [ ] 8. A mini-app with `hatch.notifications.history('com.whatsapp')`: first call asks
  (as list does) and returns few; after more WhatsApp messages it returns them, newest first.

Near a pharmacy (place `kind`):
- [ ] 9. "When I'm near a pharmacy and my Pills app says I have fewer than 5 left, buzz me."
  The rule is `place {kind: pharmacy}` with a `data` state on the Pills app; the ask is
  "Places near you". `adb logcat -s HatchRules | grep nearby` shows "N places of pharmacy".
- [ ] 10. Walk or drive past a pharmacy (within 120 m). Say if it buzzed, and how late.
- [ ] 11. Travel more than 2.5 km: logcat shows a new lookup only when the grid cell changed.

Apps that expire:
- [ ] 12. "Make a live map for Saturday's pub crawl that self-destructs on Sunday." app.json
  gets `"expires"`. To test now: "make it expire in 2 minutes". Within a minute after that
  time it leaves the drawer and home, and a quiet note "<name> is put away" shows.
- [ ] 13. Home's Recently removed: Bring back. It is back with its data and does not go
  away again.
## The line above the bar: never stuck (APK after ux/ready-pill, hatchd 0.8.12)

What changed (design/READY_PILL_AUDIT.md): the "X is ready  Open" line now sits inside the idle
pill instead of above it, shows for 10 s and then shrinks to a dot, can be swiped away, clears
when the app is opened any way or after 12 hours, and the automatic after-update fixes no longer
make one at all.

Look:
- [ ] 1. Leftovers gone. After installing, the old "Nearby Chat is ready" line is gone within
  12 hours of when it finished (it finished yesterday, so it should be gone at once). Nothing
  covers the dock.
- [ ] 2. Ready, one app. In app A ask for a small change to app B ("make Tip Splitter's button
  green", from home or another app), go home before it finishes. While it works: the pill grows
  to full width with "Changing Tip Splitter…" and a breathing dot for about 10 s, then shrinks
  back to "Ask Hatch" with a small breathing dot at its right end. When it finishes: the pill
  grows again with "Tip Splitter is ready" and Open, for about 10 s, then a small dot. The dock
  and the bottom grid row are never covered.
- [ ] 3. Open works. Repeat 2 and tap Open while the line shows: Tip Splitter opens; back home,
  no line and no dot.
- [ ] 4. Opened another way. Repeat 2, but open Tip Splitter from the drawer instead. Back home:
  no line, no dot, no dot on its icon, and the notification (if one came) is gone.
- [ ] 5. Swipe away. Repeat 2 and slide the pill sideways (or down) while the line or the dot
  shows: it goes, with a light tap. Open the drawer: no dot on Tip Splitter's icon either. A
  short slide, or a slide up (the conversation sheet), does not dismiss it.
- [ ] 6. The pill still works while the line shows: a tap on the words opens typing, a hold
  talks, swipe up opens the conversation. Only Open opens the app.
- [ ] 7. Several. Ask for changes to two apps from a third, go home, wait for both: one line,
  "Movies and Nearby Chat are ready" (newest first). Open opens the first one named.
- [ ] 8. Failure stays until seen. Ask for something that fails in another app (or turn off
  Wi-Fi mid-change): an amber "X: that change didn't work" line in the pill that does not shrink
  by itself. A sideways slide puts it away; opening X also clears it.
- [ ] 9. After an update, quiet. Install the next APK. While the after-update pass runs, an app
  it fixes may show the working ring on its icon, but the pill shows no "changes working" line,
  and when it is done there is no "is ready" line and no notification. The fix is in the app's
  Changes list.
- [ ] 10. Not seen yet. Ask for a change in another app, then lock the phone before it
  finishes. Unlock later and go home: the "is ready" line shows for about 10 s then (not used
  up while the screen was off).
- [ ] 11. TalkBack (optional): on the line, the actions menu has Dismiss.
- [ ] 12. Clean swap (APK after fix/polish-1210). Watch the line shrink back after 10 s, and appear: the line's words fade out first, then "Ask Hatch" fades in (and the reverse); the two texts are never both readable on top of each other, even for a moment.
## One search in the drawer (APK after fix/drawer-one-bar)
- [ ] 1. Swipe up on home: the drawer opens with its field focused and the "Ask Hatch" pill fades away (nothing floats above the keyboard). Drag the list so the keyboard goes: still no pill at the bottom. Close the drawer: the pill fades back. Tap the bar on home and type an app name: the bar stays and the drawer filters as before. Inside any app the bar is unchanged.
- [ ] 2. Right after an APK update restarts home, two quick swipe-ups starting on an icon (`adb shell input swipe 540 1500 540 400 250`, then `540 1750 540 600 300`): each opens the drawer and never opens the icon the swipe started on.
## Premium apps (APK after design/premium-apps, hatchd 0.8.12)

Rules to compare against: sdk/miniapp-CLAUDE.md "Design: premium by default" (Avoid list and checklist).

- [ ] Ask the bar for a new app, e.g. "a pomodoro timer" or "a budget for this month". When it opens:
  can you name its one signature thing (a drawn dial, a filling shape, bars) in five seconds?
- [ ] Its biggest text is the answer (time left, money left), much bigger than anything else.
- [ ] It is in its own colour (the icon's hue), not the wallpaper teal.
- [ ] None of: a tinted card on top of grey cards, a row of segmented buttons as the main control,
  an empty state that is an icon in a circle, a thin grey slider, a column of text buttons.
- [ ] Tapping its main control sinks a little and buzzes; values move rather than jump.
- [ ] Older apps (Wean Off, Budget, Pomodoro, Plants, Tip Splitter) still open. Their segmented
  buttons are now a pill track with a sliding thumb, sliders thicker, empty states a ghost row:
  anything broken or cramped?
- [ ] Drag a slider in an old app inside a scrolling screen: it follows the finger, the page does not scroll.
- [ ] Trip Split (built in): open a trip. The amount you are owed or owe is the big number, bars per person, add row at the bottom.
## Icons, recipe 2 (APK after design/premium-icons)

Compare with research/premium/icons-2026-12-10/sheet-dark.png.
- [ ] Drawer: Budget, Pomodoro, Wean Off, Plants have the new tile (lit top left, deeper bottom
      right, white mark with a soft shadow), not the old flat look. If still old: the icon cache
      did not refresh (AppIcon RECIPE).
- [ ] Automations, Trip Split, Chores, Shopping List, Group Chat show their new marks (two nodes,
      split disc, sparkles, bag with a check, two bubbles), not the Material symbol, after the
      first start of this APK.
- [ ] Same icons in Recents (open Budget, swipe to Recents) and in the long-press menu.
- [ ] Light and dark wallpaper, light and dark mode: the marks read at drawer size; nothing
      touches the circle's edge.
- [ ] Say "make a new icon for Budget": only icon.svg (maybe color) changes and the drawer shows
      a custom mark, not a wallet.
## Drawer opens with search ready (APK after apps/drawer-search, shipped home)
Use a home that is the shipped one: a fresh install, or Rescue, Reset home screen (Undo brings
yours back afterwards).
1. [ ] Swipe up to open the drawer: the field at the top ("Search apps or ask Hatch") has the
       cursor and the keyboard is up. The whole A-Z list is still there under it.
2. [ ] Type the first few letters of an app: the list filters with each letter, the drawer stays
       open, and the Ask/Make row shows under the results. Enter opens the best match.
3. [ ] Type words that name no app, then Enter: the drawer closes and Hatch takes them, as Enter
       in the Hatch bar does.
4. [ ] Open the drawer, drag the list: the keyboard goes away and the whole drawer shows.
5. [ ] Open the drawer, press Back: the keyboard closes first; Back again closes the drawer.
       Open it again: the field is empty and focused.
6. [ ] With the drawer closed, tap the Hatch bar and type an app name: the drawer opens with the
       results, the top field is hidden, and typing on does not close the bar or the drawer.

---

## Opening an app without jank (APK after perf/open-jank)

Before (build 240, S23 Ultra at 120 Hz, open Budget from the drawer, 3 rounds): 53-62 frames,
5-9 janky (9-15%), p99 65-73 ms, all "slow UI thread"; "Displayed" 176-190 ms after the tap.
What changed: the app's window no longer draws the empty surface and the half-built app while
the system grows it out of the icon. It shows the starting window (the app's surface colour)
until the first screen is committed, then draws once (capped at 1 s). The Recents name and icon
are made off the main thread.

Measure, with the phone on USB (3 rounds, Budget closed from Recents between rounds):
1. `adb shell dumpsys gfxinfo dev.hatch reset`
2. On home, open the drawer, tap the letter B in the side scroller, tap Budget. Wait 2 s.
3. `adb shell dumpsys gfxinfo dev.hatch` and note: Total frames rendered, Janky frames,
   99th percentile, and the slow UI thread count.
4. `adb logcat -d -s HatchOpen ActivityTaskManager | grep -E "HatchOpen|Displayed dev.hatch"`:
   the hold per open ("Budget held N ms (content)") and Displayed. Displayed will be later than
   before (it now marks the first frame with the app in it); the time until the app's content
   is on screen should be the same or shorter. If a line says "(cap)", the 1 s cap fired: say so.
Look:
- [ ] 1. The open still grows out of the icon. During it you see a plain surface colour, then
      the app and its bar appear together. No Hatch egg or other icon in the middle.
- [ ] 2. Back from the app, the bar, swipe-up sheet and "Change it" (bar opens for typing)
      work as before. Recents shows the app's own name (and icon where One UI draws one).
- [ ] 3. Opening an app that is already open (from Recents or home) is instant, as before.

---

## Open regression (APK after perf/open-regression)

Build 249 opened Budget and Tip Splitter with 22-27 % janky frames, p99 93-129 ms (build 241:
Automations 8.6-8.8 %, p99 32-38). Measure both apps, before (build 249) and after (this APK),
from the home grid and from the drawer, so the drawer's focused search field (keyboard up)
is separated from the kit changes. Put Budget and Tip Splitter on page one of home first.

Per open (3 rounds per app, per place, per build; close the app from Recents between rounds):
1. App code unchanged between builds: `adb shell ls -l /sdcard/Hatch/apps/budget/dist/app.js /sdcard/Hatch/apps/tip-splitter/dist/app.js` (note the times once per build).
2. Find the icon: `adb shell uiautomator dump /sdcard/ui.xml >/dev/null && adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -E 'content-desc="(Budget|Tip Splitter)"' | grep -o 'bounds="[^"]*"'`. Tap the centre of the bounds with `adb shell input tap X Y`. From the drawer: open it first (`adb shell input swipe 540 2000 540 600 200`), wait 1 s, dump again, tap.
3. `adb shell dumpsys gfxinfo dev.hatch reset`, then the tap, wait 3 s, then `adb shell dumpsys gfxinfo dev.hatch | grep -E "Total frames|Janky|99th|Slow UI|Slow bitmap|Slow issue draw"`.
4. `adb logcat -d -s HatchOpen | tail -1` (the hold: "held N ms (content|cap)").
Report per row: build, app, grid/drawer, frames, janky %, p99, slow UI thread, held ms.

One trace per app on each build (from the grid), for the frames that are still late:
```
adb shell perfetto --txt -c - -o /data/misc/perfetto-traces/open.pftrace <<'EOF2'
buffers: { size_kb: 131072 fill_policy: RING_BUFFER }
data_sources: { config { name: "linux.ftrace" ftrace_config {
  ftrace_events: "sched/sched_switch" ftrace_events: "sched/sched_waking"
  ftrace_events: "power/cpu_frequency"
  atrace_categories: "gfx" atrace_categories: "view" atrace_categories: "input"
  atrace_categories: "wm" atrace_categories: "am" atrace_categories: "dalvik"
  atrace_categories: "res" atrace_apps: "dev.hatch" } } }
data_sources: { config { name: "android.surfaceflinger.frametimeline" } }
data_sources: { config { name: "linux.process_stats" process_stats_config { scan_all_processes_on_start: true } } }
duration_ms: 8000
EOF2
```
Start it, tap the icon within 2 s (`adb shell input tap X Y`), then
`adb pull /data/misc/perfetto-traces/open.pftrace open-<app>-<build>.pftrace`. In
ui.perfetto.dev, Query (SQL):
```
select a.ts, a.dur/1e6 ms, a.jank_type from actual_frame_timeline_slice a
join process p using(upid) where p.name = 'dev.hatch' and a.jank_type != 'None' order by a.ts;
select t.name thread, s.name, s.dur/1e6 ms from slice s join thread_track tt on s.track_id = tt.id
join thread t using(utid) join process p using(upid) where p.name = 'dev.hatch'
and (t.tid = p.pid or t.name = 'RenderThread') and s.dur > 4e6 order by s.dur desc limit 40;
```
What to look for in the late frames: `RNSVG`/`SvgView` draw or `Bitmap` uploads (Svg drawn in
software), Reanimated `commit` or `layout` slices every frame (an animation through the shadow
tree), `traversal` after the hold released, and keyboard or insets work in the drawer opens.

---

## UX pass: talking to Hatch (APK after the ux-pass branch lands; design/UX_PASS.md)

Voice everywhere:
- [ ] 1. Tap the bar to type. A mic sits at the right of the field. Tap it and say "make it
      blue": the words appear in the field as you talk and the mic has a halo that moves with
      your voice. Tap anywhere: it stops, the words stay in the field, the send arrow is there.
- [ ] 2. Type "make it", tap the mic, say "blue": the field reads "make it blue" (one space).
- [ ] 3. Hold the mic in the typing field, say something, let go: the words land in the field,
      a thin line drains along its bottom for about 1.5 s, then it sends. Again, but touch the
      field before the line runs out: nothing is sent, the words wait.
- [ ] 4. Tap the mic, start talking, then press send before stopping: it sends once your last
      words are in (they are part of the sent request).
- [ ] 5. Swipe up in an app with a conversation: the reply box has the same mic. Steps 1 to 4
      work there too; a held mic sends a reply into this conversation.
- [x] 6. Tap the mic in the typing field, then press Back to close the keyboard: the mic stops
      (no listening with nothing on screen saying so).
- [ ] 7. Mic permission off (Settings > Apps > Hatch > Permissions): tap the mic. The system asks;
      deny: the placeholder (bar) or the line under the reply box says "Allow the microphone in
      Settings to talk." Say nothing after tapping the mic: "Didn't catch that. Try again?".
- [ ] 8. Hold to talk on the bar itself still works as before (hold, talk, let go, countdown).

Never lose what was said:
- [ ] 9. Airplane mode, then ask for a change in an app. The red pill shows "Couldn't reach
      Claude..." with a Try again chip for about 6 s. Wi-Fi back on, tap Try again: the same
      request runs (the heard capsule shows the words).
- [ ] 10. Same failure, let the red pill go away by itself. Tap the bar: the typing field opens
      with your words, selected (typing replaces them, send sends them).
- [ ] 11. Tap the red words themselves (not the chip): the typing field opens with them to change.
- [ ] 12. Signed out of Claude: ask for something. "Sign in to Claude"; sign in. When you come
      back, the request runs by itself.
- [ ] 13. During a usage limit, ask for something. After the amber pill, tap the bar: your words
      are back in the field.

The conversation sheet:
- [ ] 14. A turn that failed (step 9) shows a calm line in the sheet ("Couldn't reach Claude, so
      nothing happened.") and Try again on the newest one; Try again sends it into the same
      conversation. Details shows the raw reason in small type.
- [x] 15. The header shows the app's name and three icons: Conversations, Changes (clock), New
      conversation. A long app name is no longer cut short by text buttons.
- [x] 16. New conversation starts at once (no dialog) and the line under the reply box says
      "New conversation. The last one is in Conversations." Open Conversations: the last one
      is there and a reply in it carries on. The New conversation icon is not shown while a
      change runs or while the conversation is still empty.
- [x] 17. Conversations list in an app: last, a quiet "Forget everything about <name>". It asks
      first; Forget empties the list, the app and its saved things stay.
- [x] 18. Tap a turn's small picture on the rail: Changes opens, scrolled to that change (before
      and after). The app is NOT put back. Go back to here still goes back.
- [x] 19. Long-press a reply or your own message in the sheet: the text can be selected and copied.
- [x] 20. Home, swipe up: at the end of Conversations, "Older conversations" shows ones older
      than a week too.
- [x] 21. An empty conversation's reply box reads "What should change?" (app) or "Make an app,
      or find one" (home), not "Reply".
- [x] 22. The tour's rescue page says "Swipe up on the bar to see every change and conversation."

Build 238 on the S23 Ultra, checked over adb (2026-12-09): 6, 15 to 21 pass on the device (17: the dialog asks first; cancelled, nothing forgotten). 22 is checked in app/src/onboarding/strings.ts, not on the device. 1 to 5, 7 to 14 need a voice or a failure set up, still to do. Seen: after a long-press, tapping elsewhere in the sheet does not clear the selection (only a tap on the same text does), and the copy menu covers the turn picture.

## Automations tell the truth (APK after fix/automations-truth, hatchd 0.8.6)

Start with notification access and usage access OFF for Hatch (Settings > Notifications >
Device and app notifications > Hatch off; Settings > Apps > Special access > Usage data
access > Hatch off).

- [ ] 1. Home bar: "at <2 minutes from now> play Mr. Brightside by The Killers on Spotify".
      Claude's answer says it starts working once you allow notification access; the Done
      card shows "Works once Hatch can read notifications" with Allow. Do not tap Allow.
      When it fires: Spotify opens; Automations shows "Opened Spotify. Couldn't start the song
      without notification access" (not "Played music").
- [ ] 2. Tap Allow on a new Done card (or Automations > the rule > Allow), switch notification
      access on, come back. Automations no longer lists it. Spotify running and paused: say the
      same with a time 2 minutes ahead. The song plays, and the run says "Played music".
- [ ] 3. Spotify fully closed (swipe it away in recents), access on: same rule again. Spotify
      opens and plays the song; note how long it took (log line `run {...}` has `ms`).
- [ ] 4. Paste a Spotify link: "at <2 min> play https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B".
      rules.json has `"uri": "spotify:track:003vvx7Niy0yvhvHt4a68B"`. It plays. With
      notification access off it plays too, and the run says "Can't tell if it played without
      notification access".
- [ ] 5. "Whenever I open Instagram, remind me to breathe". Done card: "Works from anywhere
      once you allow usage access" with Allow; tap it, it opens Usage data access, switch
      Hatch on, come back. Then open Automations: the rule says "Waiting for your OK"; Allow
      asks Hatch's own OK ("see which apps you open"): Always.
- [ ] 6. Open Instagram from recents, from another launcher (or a notification), not from
      Hatch home: the notification comes within about 2 s. Open it from Hatch home: exactly
      one notification, not two. `adb logcat -s HatchRules` shows "appOpened: watching usage events".
- [ ] 7. Usage access off again: opening Instagram from recents does nothing; from Hatch home
      it still fires. Screen off for a minute then on in Instagram: no notification.
- [ ] 8. Home bar: "add a card on my home screen with my latest WhatsApp messages", with
      notification access off. The card shows "Allow notification access to show WhatsApp
      messages here" and Allow (not an empty space). Allow, switch it on, come back: the card
      shows messages (after Hatch's own OK for WhatsApp notifications).
- [ ] 9. Battery: with an appOpened rule on and usage access on, a normal day; note any battery
      or heat difference (the 2 s poll's cost needs measuring).
## One data layer: records, groups, your devices (APK after the feat/one-data-layer merge; needs two phones with this APK)

Old saved state (hatch.data, useStore, useShared, old groups) is imported once on the first
start; the after-update pass moves each app's code to the new API and is told what was imported.
Phone A and phone B.

**The import (do this first, on the phone with real data, before anything else)**
- [ ] Before installing: note a few numbers you can check (puffs this week in Break My Vaping,
      a Budget total, a Gym session, Plants, Pomodoro settings, the last Trip Split expense and
      Group Chat message).
- [ ] Install. Open Hatch: the Getting fixed screen runs for the apps. When done, each app shows
      the same numbers as before. Write down any app that came back empty or different.
- [ ] Trip Split and Group Chat: the same group, the same members, the old expenses and messages.
      A new message from the other phone (once it has this APK too) arrives.
- [ ] Say so if anything is missing: the old files are still on the phone and nothing was
      deleted, so it can be imported again by a fix.
- [ ] Re-homing top-up (phone that already ran the v1 import, e.g. the owner's): install the
      fix/import-rehome build, open Hatch, then `adb logcat -d -s HatchImport`. Expect a line
      `import top-up: marker v2, ...` and `re-homed home/vaping.puffs -> break-my-vaping/vaping.puffs:
      N added of N` (and vaping.cravings if it was home-owned too). Wean Off shows its old puffs.
      A second start logs only `import done before: marker v2, ...`.

**Two-device personal sync**
- [ ] A: Home settings shows **Your devices** with this phone. Tap **Add a device**: a code
      and a QR code. Send it (Send it) to B.
- [ ] B: Home settings, **Join my other device**, paste the code, Join. "Done. Your data is on
      both devices now." How long did it take? (needs measuring: write the seconds here.)
- [ ] Both: Your devices lists both phones; the other one says "Here now".
- [ ] A: open Water (or any app that logs), add 3 glasses. B: the same app shows 3 without a
      restart. How long?
- [ ] B: add one while A is in airplane mode. A back online: both show 4.
- [ ] A: **Take out** B. B keeps what it had; new glasses on A no longer reach B.

**Group chat with two groups**
- [ ] A: Group Chat (from examples): start "Climbers", then go back and start "Family". The
      list shows both.
- [ ] A: in Climbers, Add someone: the link and QR code. Send the link to B.
- [ ] B: tap the link: Join. Group Chat opens **on Climbers** (not the list).
- [ ] Write from both sides; messages show at once on the writer's phone and within a few
      seconds on the other (how long?). Long-press a message, react; the other sees it.
- [ ] A: invite B to Family too. B's list shows both chats; Climbers messages never show in
      Family.
- [ ] Scroll up in a chat with more than 50 messages: Older messages loads the rest.

**Invite routing**
- [ ] B: with Group Chat already open on another screen, tap a second invite link: the app
      comes to the front on the new group.
- [ ] An app without `"handles": {"invite": true}` cannot make invite links (its checks fail
      when Claude makes one).

**Share-to routing**
- [ ] Make an app that takes shared text ("a reading list I can share links to"). Its app.json
      has `"handles": {"share": ["text/plain"]}`.
- [ ] Chrome, Share a page: **Hatch** is in the share sheet. Pick it: with one such app it
      opens at once with the link; with two, "Send to" lists them.
- [ ] Share a photo from Gallery to an app with `"share": ["image/*"]`: the app gets the picture.

**Notification taps**
- [ ] An app that notifies with `open` (a chat message): tap the notification; the app opens
      on that group and message.

**Rules on records**
- [ ] "At 21:00 if I've had fewer than 6 glasses, nudge me": the rule fires with the right
      count from the new records.

---

## Share an app as a link (APK after the feat/share-link merge; needs two phones with this APK)

The sender is phone A, the receiver phone B. Both on any network (not the same Wi-Fi on purpose,
once: try B on mobile data).

- [ ] A: long-press one of your apps. The menu shows **Share**, then Share as file.
- [ ] A: Share opens the Android share sheet with text like "Jorik shared Tip Splitter with you:
      https://hatch.mempoolsurfer.com/a/...". Send it to B in WhatsApp or Signal (or SMS).
- [ ] B: tap the link. If B is not in a group with A, Hatch (not the browser) asks "Someone
      shared Tip Splitter" with "The link says it's from Jorik. Hatch can't check that."
      If B is in a group with A: "Jorik shared Tip Splitter". If the browser opens
      instead, say so (App Link verification for `/a/`), and try the Open in Hatch button on the
      page.
- [ ] B: Try it. "Getting Tip Splitter…", then a percent. How long from Try it to the app opening?
      (needs measuring: write the seconds here).
- [ ] B: the app opens, is on the home screen, and is locked: its menu shows "From Jorik" (only
      when A's name was known; else no "From"), and anything like Bluetooth asks first.
- [ ] A: change the app ("make the button green"). With Hatch open on both, B gets a
      notification "Jorik changed Tip Splitter" and the app shows the change. Undo puts the old one
      back. How long did it take?
- [ ] B: change B's copy yourself, then A changes it again: B keeps B's own version (no update).
- [ ] Sender offline: share another app from A, then close Hatch on A and wait 3 minutes (or turn
      on flight mode). B opens the link and taps Try it: after about 45 s, "Jorik's phone isn't
      reachable right now. Ask them to open Hatch, or to send the app as a file." with Try again.
      Open Hatch on A, tap Try again on B: it arrives.
- [ ] The link opened on a laptop shows the `/a/` page: "Jorik shared Tip Splitter on Hatch"
      (needs Caddy to serve `/a/*` with `a/index.html`, see PROGRESS).
- [ ] Share as file still works from the same menu, and its share sheet offers Quick Share
      for the phone next to you (Send to nearby phone is gone).
- [ ] A group app: make a group in an app on A and invite B. B joins and gets the app (now through
      the app's link). A changes the app: B gets "Jorik changed ...", Undo works.
- [ ] Stop sharing: on A, long-press the shared app. **Shared links** shows "Shared since ..."
      with Stop sharing. Stop. With Hatch open on B, B's app menu shows "No longer updated" (how
      long did it take?), and the app still works. Opening the old link on a third phone says
      "They stopped sharing this app." Shared links is gone from A's menu until A shares again.
- [ ] Group with three phones A (creator), B, C, all with the group's app. A removes C. A changes
      the app: B gets the change, C does not and C's menu shows "No longer updated". A direct link
      A sent C before still works for C.
- [ ] Home settings, Share your home screen, Share: B opens the link and is asked "Try it?"; B's
      home does not change again when A changes theirs.

---
## Routing check on the Mac, before a release (real Claude, no phone)

What the home bar does with each prompt in `hatchd/test/routing-prompts.json`: chat, a new
app, a change, the agent opening an app (`OPEN APP:`), or the bar opening it at once with no
Claude turn ("open gym"). The 12 prompts from the build 227 run are in it, plus the open,
usage and sharing ones. It runs hatchd against a temp `/sdcard/Hatch` with the shipped home
and two seeded apps (Gym, Reading, with a week of usage), and needs `claude` signed in.

    HATCH_ROUTING=1 HATCH_ROUTING_QUICK=1 bun hatchd/test/routing.mjs   # no app-making prompts, a few minutes
    HATCH_ROUTING=1 bun hatchd/test/routing.mjs                         # all of them, about 15 minutes
    HATCH_ROUTING=1 HATCH_ROUTING_ONLY=gym bun hatchd/test/routing.mjs  # prompts containing "gym"

One PASS or FAIL line per prompt; the table goes to `hatchd/test/routing-last.json`
(git-ignored). `HATCH_ROUTING_KEEP=1` keeps the temp folder, `HATCH_ROUTING_LOG=1` prints
hatchd's log after a failure. Not part of `bun run check`: it spends real turns.

## Open, usage, sharing and the bottom of apps (APK after fix/routing-gaps)

1. [ ] On home, type "open gym" (any app you have): it opens at once, no Thinking. Same for
   "open the gym app", "launch spotify", and inside another app's bar.
2. [ ] "start a pomodoro" still goes to Hatch (Thinking), not straight to an app.
3. [ ] "take me to my gym tracker": Hatch thinks, then opens Gym (no conversation sheet).
4. [ ] "which of my apps do I use the most": names an app and a rough amount of time, no raw
   event lists.
5. [ ] "how do I share an app with a friend": press and hold, Share sends a link; Share as file.
   Not "Send to nearby phone".
6. [ ] Make an app with a FAB (for example "build me a budget tracker"): on its empty screen
   the FAB sits above the Hatch bar and covers no text; a long list's last row scrolls above
   the FAB. Nothing sits under the bar or the Undo chip.

## Builds 222 to 227 on the S22 Ultra, checked by the manager over adb (2026-12-07)

- [x] Agent decides (hatchd 0.8.2+): "whats happening tomorrow" on home answers from the calendar in 12 s, no app made, no commit, no Undo; the sheet opens itself with the answer (227).
- [x] Home with the "New: a tour of Hatch" card: the icon grid is whole, the card floats above the bar and hides while typing (225; 222 squashed the grid).
- [x] Rule said on home ("every evening at 9 remind me to stretch"): armed (HatchRules "synced 1 rules", 0.8.4; 0.8.2 synced 0), listed in Automations under Home, switch off and on logged, no Switch crash.
- [x] "delete the stretch reminder" in Automations: removed in about 16 s, synced 0 rules. The open list now updates by itself (onChanged, 227; 225 needed a reopen).
- [x] Small look change: "make the corners a bit rounder" 13.9 s, "put the corners back how they were" 14.4 s; theme.json roundness 1.3 then 1. The Undo chip shows for 10 s (tokens.bar.undoChipFor).
- [x] Keyboard (227): the bar and the sheet's Reply field sit fully above the keyboard with a gap (IME 852 px = 303 dp; Android's reported height left out the 15 dp nav bar).
- [x] Sheet keys (227): Back closes the keyboard, then goes back to the list only if the chat was opened from it, then closes the sheet; Home closes the sheet.
- [x] Tour: the owner opened it from the card and went through to the rules scene; no crash.

## Rules: Tasker for every app (APK after the feat/triggers merge, 2026-12-07)
Allow once on the phone (Hatch never switches these on itself; the Automations app's setup card
has a button for each): Notification access for Hatch (already on for dots), Location "Allow all
the time" (places), Do Not Disturb access (only for dnd or ringer steps), Calendar (event rules),
Nearby devices (Bluetooth names).
1. [ ] Update over the last build. The Automations app is in the drawer. Old automations from
       Settings are in it (one "Moved your automations here" change in its history).
2. [ ] On home say "every evening at 9 remind me to stretch". Done shows "Stretch: every day at
       21:00" with Undo. Undo removes it. Say it again, then "change it to 10pm".
3. [ ] In Automations: the rule shows when it runs and "Next 22:00". Switch it off and on. Run now
       posts the notification, titled with the rule, with "Stop this". Stop this turns it off.
4. [ ] Owner's example: say "start playing 'get out of bed bitch go' when the uber is 2 minutes
       away". Done shows "Uber wake-up: when Uber says <= 2". The first time, Hatch asks to read
       Uber's notifications. Order an Uber (or wait for one): when the app says 2 min or less,
       the song plays once in Spotify, media volume at 80%, even with Hatch closed. It does not
       play again while the same ride notification updates. If Spotify was not running and
       nothing plays, a "Tap to play" notification appears instead: say which happened (the run
       log line shows route session, browser or tap).
5. [ ] Places: in Automations, "Save where I am" as "home". Say "when I leave home, turn on Do
       Not Disturb". Location "all the time" is asked. Walk out: DND turns on (a few minutes late
       is normal for geofences).
6. [ ] "when I plug in my phone, say charging" speaks with the screen off.
7. [ ] "when headphones go in, open Spotify": with Hatch closed it shows "Tap to open Spotify".
8. [ ] An app's own rule: in any app ask "remind me every day at 8 to log my weight". The rule
       lands in that app (Automations groups it under the app). Remove the app: the rule goes.
       Bring it back: the rule is back.
9. [ ] A Claude step: "every night at 3 make the water app's button bigger" asks for "Claude in the
       background". Run now: a notification says what changed, with Undo. A fourth run in a day
       says "Skipped: Claude already ran 3 times today".
10. [ ] A received app with a rule asks "running things in the background" when opened.
For the manager: logcat tag `HatchRules`; rules/runs.jsonl in Hatch's files holds every run with
lateness, React cold or warm, CPU ms. Measure: Uber rule end to end (notification to sound),
geofence delay, battery over a day with 5 rules.
## Build 216 on the S22 Ultra, checked by the manager over adb (2026-12-07)

Passed:
- [x] Hold on the bar in Deep Focus listens, 3 of 3 (it failed 3 of 3 for the owner on 210). The app had just restarted after the install, so the old failure may need a longer-running app to show; owner: tell the manager the time if it happens again.
- [x] A silent 4.5 s hold on the home bar opens the rescue screen (fixed look, five options with what each keeps).
- [x] Reset home screen replaced home; Undo the last home change brought back all 17 home files byte for byte (md5 before and after); home loads as before.

Not checked yet (owner):
- [ ] Put Hatch rescue in quick settings (Android shows its own prompt), then open it from the pull-down.
- [ ] In an app say "delete it please": Done "Removed <name>" with Undo; Undo brings it back with its chat. Swipe up on home: "Bring back".
- [ ] Reset the look and its Undo.

## Build 210 conversations on the S22 Ultra, checked by the manager over adb (2026-12-07)

Passed:
- [x] A question on home ("What could I build to sleep better?") opens the sheet as a chat with "Thinking", then a plain answer. No change made.
- [x] Reply in the sheet sends a follow-up in the same chat and the answer arrives there.
- [x] Swipe up on home shows Conversations (newest first, title, app, when) above Recently made.
- [x] Tapping a conversation opens it with a back arrow and a Reply field.
- [x] Hold on the resting line in Wean Off listens (HatchVoice logs a hold every time, right after opening and once settled).

Found and fixed (check on the next APK):
- [ ] Hold while a change is running in that app now listens (it did nothing; the Working bar took only taps). A tap still opens the live sheet; Stop still stops.
- [ ] A new question typed in the home bar starts its own conversation (it joined the morning's home edits).
- [ ] Replies show bold and bullets, not raw ** and - characters.
- [ ] The Reply field keeps a clear gap above the keyboard (owner saw it clipped).
- [ ] A turn that changed nothing shows a small dot on the rail, not an empty picture frame.
- [ ] The home list opens at its top (it opened scrolled past the conversations after a chat).

## Build 206 on the S22 Ultra, checked by the manager over adb (2026-12-07)
Done on the phone, with screenshots:
- [x] Update over build 111 keeps everything (versionCode 206, same key); engine process starts with home; no crashes.
- [x] Crack icon in App info (green, cracked egg). Cold start of home: wallpaper, then bar at about 2 s, home at about 2.75 s.
- [x] Resting line: pill at 1 s, line with the fade under it by 6 s. One tap on the line opens typing.
- [x] Home + on the Wean Off panel logs a puff without opening Wean Off ("1 puff today", toast).
- [x] One request in Wean Off changed Wean Off and home (about 42 s, one commit); one Go back to here undid both.
- [x] Away from the app: dotted ring on the icon and "Changing Deep Focus…" while working, then a dot and "Deep Focus is ready · Open".
Found and fixed (build 209, installed 2026-12-07 12:13):
1. [ ] Log a puff from the home panel when Wean Off has no puffs yet, then open Wean Off: no
       "Wean Off wants to use your Home data" question; the puff shows (6ab2bb8).
2. [x] Open any app from home: no flat grey frame before it (build 209: 0 grey frames, was 16) (3edfda1).
3. [ ] Ask an app for a change, go home before it finishes, open it from "ready", swipe up:
       Now has a picture, not an empty frame (7fc0fa4). [x] build 209: picture taken on open.

## Drawer: scroll back up and keep going closes it (APK after the "Drawer: scroll back to the top" commit, 2026-12-06)
1. [ ] Open Hatch. Within a few seconds home redraws once (the default-app update).
2. [ ] Open the drawer, flick the list down a long way, then straight away drag down in one long
       slow movement: the list scrolls back up with your finger (no jump back), and once it reaches
       the top the drawer follows your finger and closes when you let go.
3. [ ] Open the drawer, scroll down, press Home. Open the drawer again: it starts at the top (#/A).
4. [ ] At the top, a drag down still closes; a long-press on an icon still opens its menu.

## Hold to talk: first press, no lost words, clear states (APK after the "Hold to talk: every hold ends" commit, 2026-12-06)
1. [ ] In an app, wait until the bar is the small resting line. Press and hold on the line: it
       turns into the pill and starts listening on that first press. Tap the line instead: typing opens.
2. [ ] On home, hold the bar: the pill turns a tinted colour, says "Listening" and "Let go to send",
       and shows your words as you speak (more lines as you go).
3. [ ] Hold for about 2 minutes, talking with pauses of a few seconds. Every sentence is on screen,
       none missing around the pauses. Music playing before stays audible (feed mode does not mute).
4. [ ] Let go: at once the pill turns grey and reads "Sending…" with a line running down, then it
       sends. Do it again and tap the words before the line runs out: they open in the typing field.
5. [ ] Listening and working never look alike: Listening is tinted with a mic, Working is grey with
       a status line and a stop button.
6. [ ] While listening, tap the pill (or the mic): it stops and sends.
7. [ ] Hold, then pull down the notification shade, or press Home: listening stops, and when you come
       back the words wait with "Stopped listening" (nothing sent until you tap send).
8. [ ] Hold, say nothing, let go: "Didn't catch that". Hold, talk, slide sideways to cancel: nothing sent.
For the manager (logcat tag `HatchVoice`, never words): "mode feed" means Hatch records and feeds the
recognizer; "switching to mic mode" means the S22 Ultra's recognizer did not take Hatch's audio. At
the end: "hold over: mode feed, ... captured C ms, fed to sessions F ms, gaps G ms, N session(s),
words per session [..]". In feed mode F should be close to C plus the replays and G near 0.
"release seen: up" should appear within a moment of letting go.
## Send your home screen to another phone (APK after the "Home can be shared" commit, 2026-12-06; needs two phones with this APK)
1. [ ] Phone A: long-press empty space on home, Home settings, Share your home screen, Send to nearby
       phone. Phone B (Hatch open) appears; tap it. A says Sent.
2. [ ] Phone B asks "<A> sent you their home screen. Try it?". Tap Not now: nothing changes on B.
3. [ ] Send again, tap Try it. B shows "Switching to the new home screen…", then within a few
       seconds home looks and works like A's (and the bar looks like A's bar), with B's own icons
       where B had them.
4. [ ] B: open home's Changes: the newest card is "Use <A>'s home screen". Go back on the card before
       it: B's own home is back, layout as it was.
5. [ ] Send again, tap Use their layout too: B's icons sit where A's do (apps B does not have are
       left out). Go back brings B's layout back.
6. [ ] Share as file from A (send it to yourself in a chat), open the .hatch file on B: the same
       "Try this home screen?" question, never a locked app called Home in the grid.

## The bar and Changes look are yours (APK after the "Hatch's own look" commit, 2026-12-06)
1. [ ] On home, ask "make the bar smaller and put it on the left". The resting pill moves to the
       left and gets smaller within a second of Done. Home's Changes has a card for it; Go back on
       the card before it puts the bar back in the middle.
2. [ ] Inside any app, ask "make the bar a bit bigger". It goes to home (the app is not changed):
       the bar grows in that app and on home, and the card is in home's Changes.
3. [ ] Ask "show the Changes cards as a grid", then open home's Changes: two cards per row, each
       still with Go back. Ask "hide the pictures in the Changes cards": cards without pictures.
4. [ ] Ask "the bar should say Hey". Home's resting pill says Hey.
5. [ ] Ask "hide the bar": Hatch says it can't (the bar can get small but not disappear).

## Drawer: pull down at the top closes it (APK after the "Drawer: pull down at the top closes it" commit, 2026-12-06)
1. [ ] Open Hatch. Within a few seconds home redraws once (the default-app update). Home's Changes
       shows "Hatch updated your home screen"; your layout is as it was.
2. [ ] Open the drawer, stay at the top of the list, drag down slowly: the drawer moves with your
       finger from the first few mm. Let go past about a quarter of the screen: it closes. Let go
       after a short drag: it springs back open.
3. [ ] Scroll the drawer down a long way, then drag down: the list scrolls, the drawer stays open.
       Keep dragging down in one go until the list reaches its top: from there the drawer follows
       your finger and closes.
4. [ ] At the top, a quick flick down closes it.
5. [ ] Long-press an icon in the drawer and drag it out to home: it still works (the drawer
       closes, the icon lands on home). Tap an icon: it opens. The A-Z letters on the right still
       jump to a letter and never close the drawer.
6. [ ] Ask "make the drawer close with a shorter pull": the change touches only home (one Changes
       card on home; Go back restores it).

## Hold to talk listens until you let go (APK after the "Hold to talk listens until release" commit, 2026-12-06)
1. [ ] Hold the bar and talk for about 30 s with a few 3 s pauses ("make me a water counter ...
       pause ... with big buttons ... pause ... and a reset at midnight"). The bar keeps listening
       through every pause and shows everything said so far, newest words at the right.
2. [ ] Let go: everything you said is sent as one request, nothing from before a pause is missing.
3. [ ] During the pauses: say whether you hear a beep each time (on older recognizers Hatch restarts
       listening at each pause and mutes the media sound while you hold). If music was playing,
       it comes back at its old volume after you let go.
4. [ ] Hold for 2 minutes, talking now and then, then let go: still listening, all of it is sent.
5. [ ] Hold, say nothing, let go: "Didn't catch that". Hold, talk, slide sideways to cancel: nothing is sent.
For the manager (logcat tag `HatchVoice`): "segmented session is on" means one session for the whole
hold; "session N in this hold" lines mean the restart path. "hold over" gives the count.

## Home follows the APK, one landing page, drawer from anywhere (APK after the "Home follows the APK" commit, 2026-12-06)
1. [ ] Install over the old one and open Hatch. Within a few seconds home redraws once. Swipe up
       from the gap above the dock, from an icon, from the date at the top: the drawer opens each
       time, also with a short slow drag that stops before you lift.
2. [ ] Your home layout (pages, dock, folders, widgets) is as it was.
3. [ ] Open the Changes for home: the newest card says "Hatch updated your home screen".
       Go back on it brings the old home back.
4. [ ] Tap the Hatch icon in the drawer or on another launcher: you land on the home screen, not
       on a "Your apps" page.
## Phone data fixes: health per kind, calendar duplicates (APK after the "phone data: health grants per kind" commit, 2026-12-06)

1. [ ] Ask on home: "make me an app that shows my next 5 calendar events and today's steps"
       (or reopen Up Next after "start over" on it, see 2). Expect Hatch's ask to say only
       "...wants to use your steps. Allow?" with the row "Health Connect: Steps. It can only read
       them." Tap Always. Health Connect's screen lists only Steps (no Sleep, Exercise, Heart rate).
2. [ ] The old Up Next (allowed on build 89 with the old all-in-one grant): opens with no ask.
       Its Permissions list still shows "Health Connect". Untick it, Done, reopen: now the ask
       names only steps.
3. [ ] "Team Dashboard Review, Tue 8 Dec, 10:00" shows once.
4. [ ] Ask Up Next: "say so when there's no step data instead of 0". With nothing writing steps
       to Health Connect, expect a line like "No steps on this phone yet" and a button that opens
       Health Connect, not "0".
5. [ ] Ask a new app for steps and sleep: one ask, "your steps and sleep", then one Health
       Connect screen with those two only.

## Personal data: health, calendar, contacts, photos, notifications (APK after the "Personal data" commit, 2026-12-06)

Before: in Samsung Health, Settings, Health Connect: let Samsung Health share steps, sleep,
heart rate and exercise with Health Connect. Hatch reads from Health Connect, not Samsung Health.

1. [ ] Ask on home: "make me a habits app that shows my steps for the last 7 days and how long
       I slept last night". Open it. Expect Hatch's ask: the app's icon, "Habits wants to use
       your steps, sleep, heart rate and workouts. Allow?", a row "Health Connect" with a heart
       glyph. Tap Always. Then Health Connect's own screen: turn on all four, Allow.
       The app shows real numbers that match Samsung Health (say if they differ).
2. [ ] Close and reopen the app: no ask this time.
3. [ ] Long-press the app on home, Permissions (on an existing install home's menu gets this
       row only after Home settings, "Reset home"; Hatch's own app list (open Hatch from the
       app drawer) has it on long-press either way). Expect "What Habits can use" with
       Health Connect ticked.
       Untick, Done. Reopen the app: it asks again.
4. [ ] Ask: "show my calendar for today". Expect an ask for your calendar (read). Then ask
       "add a button that puts a 30 minute run in my calendar tomorrow at 7". Tap it: a second,
       separate ask ("your calendar to add events"). The event appears in Samsung Calendar.
5. [ ] Ask: "a birthday list from my contacts". Expect the contacts ask, then real birthdays.
6. [ ] Ask: "a mood journal where I can attach a photo". Tap attach: the ask, then the phone's
       photo picker (no storage permission screen). The photo shows in the app after reopening.
7. [ ] Ask: "show my WhatsApp messages as they come in" (Notification access must be on, the
       same switch as the dots). Expect "...wants to use notifications from WhatsApp". Send
       yourself a WhatsApp message: it shows in the app.
8. [ ] Tap No on any ask: the app shows a calm line, not a crash.

## v2 engine: no Termux (APK after v2 lands on main, about 2026-12-06 01:30 UTC)

The manager installs this one over USB and checks the engine first. Then:

1. [ ] Open Hatch on Wi-Fi. Expect "Unpacking..." with a progress bar (Claude, about 142 MB,
       downloaded from Anthropic), then Ready. No Termux screens. Note roughly how long it took.
2. [ ] Tap Sign in. The Claude page opens; sign in. Expect Hatch to say you are in. Note whether
       the browser came back to Hatch by itself. If the button does nothing for 20 s, it now says so.
3. [ ] From A2 below: steps 8 to 10 (water counter, "make the buttons bigger", Undo).

## A5: the new bar, voice, pointing, onboarding (APK from 2026-12-06 00:47 onward)

Never run on a phone yet. Nothing here is measured for smoothness: say if anything stutters.

1. [ ] In any mini-app, tap the bar, type "make the title bigger", send. Expect: your words lift
       above the bar, status lines roll, a bright dot rides the wave once per step. When the new
       version loads, a soft colour band passes down the screen and the changed part glows.
       Then a check draws itself with a double tick, and the bar shrinks to a small pill with
       Undo inside and a thin line draining over 10 s.
2. [ ] Tap Undo: the wave runs backwards, "Undoing...", then Done.
3. [ ] Hold the bar: after about 0.25 s a circle fills it and you feel a tick. Talk: a glow follows
       your voice and words appear live. Let go: it sends. Hold and say nothing: "Didn't catch
       that. Try again?". Hold and slide sideways: "Let go to cancel", and nothing is sent.
4. [ ] Pointing: hold the bar in an app, then drag up. A ring appears above your finger with a
       thread back to the bar, the screen dims except one outlined element ("this button").
       Move: the outline jumps between elements with light ticks. Say "make this green", let go:
       only that element changes and glows. Let go without speaking: Typing opens with
       "What should change here?". Drag back down onto the bar to cancel.
5. [ ] On home, ask "make me a water counter": a dot flies from the bar to a new icon with a
       turning dotted ring. The app opens out of the bar while still being made ("First look.
       Still making it..."). When done, the ring closes on home.
6. [ ] While a change runs, tap Stop: "Stopped. Your app is as it was." and nothing changed.
7. [ ] Swipe up on the bar: a timeline with a small picture per change and "Now" on the newest.
       Tap "Go back to here" on an older one: no dialog, the bar runs "Going back...", then Done.
8. [ ] On home, hold the bar without speaking: "Keep holding for home options" at 1.5 s, the safe
       menu at 3 s.
9. [ ] Home: long-press a mini-app > Change it: the app opens with its bar ready to type.
10. [ ] Feel: icon press, drag and drop, page swipes, the long-press menu, the drawer. Good or not?
11. [ ] Onboarding (only if you want to start over: Settings > Apps > Hatch > Storage > Clear data,
       which deletes your Hatch apps): Let's go, file access, engine ready, sign in,
       "Allow everything" (permissions in order with ticks), backup, set as home, then tap a
       first-app chip: the wave shrinks into the bar and it starts making the app.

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
