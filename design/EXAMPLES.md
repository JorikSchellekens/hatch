# Examples worth showing

Owner, 2026-12-08: "The examples on the website are not that inspiring. It just seems like
toy bullshit. The same with the standard apps that get shipped with the phone." This file
decides which examples Hatch shows (site, tour, empty bar) and why. Copy in the product and
on the site takes its examples from here.

## The test an example must pass

A good example is one of these, and says which:
- **Money:** it replaces something people pay for every month, or an app full of ads and
  upsells, for the price of one sentence.
- **Personal:** no store app does it, because it is about one person's life (their bank's
  notifications, their pills, their commute, their home screen).
- **Only on your phone:** it works because Hatch lives on the phone, with the phone's data
  (steps, sleep, calendar, notifications from other apps) and runs in the background.
- **Social with no server:** friends use it together, with no account and no company in
  the middle.

Fails the test: tip calculators, magic 8-balls, packing lists, "make the buttons bigger",
"make the bar smaller", Bluetooth scanners, UDP ping. They prove the plumbing, not the point.
A change example must change something people would notice from across the room: the whole
home screen, how it works, every app's look.

We do not name commercial products in shipped copy ("instead of a budgeting subscription",
not the product's name). Uber stays in the rules example because the rule matches the
Uber app's notification; that is what the rule really does.

Status: **today** = the pieces exist in this build (APIs, grants and rule kinds below);
**partly** = works with a stated limit; **coming** = needs something Hatch does not have.

## What Hatch can read and do today (checked in the code, 2026-12-08)

- Health Connect, read only: steps, sleep, heart rate, exercise (`hatch.health`, per kind).
- Calendar read and write (`hatch.calendar`), contacts read, photo picker.
- Notifications from one other app at a time (`hatch.notifications`, per package grant), and
  rule events on any app's notification with a number match ("2 min away").
- Rules (SPEC 6.9): time, sun, places (geofences), Wi-Fi, Bluetooth, charging, battery,
  screen on/off/unlock, headphones, calendar, notifications, data added; states incl.
  "count or sum of a collection since hour/today/24h/week/7d". Steps: notify with buttons,
  run an app's action, write a record, speak, play music, DND, ringer, volume, torch,
  timer, alarm, background Claude (3 a day).
- Home is a mini-app: Claude can rewrite all of it. `theme.json` restyles every app;
  `ui.json` moves, resizes and relabels the bar (not hide it).
- Groups (SPEC 6.10): shared data between friends' phones over Holepunch, invite links, no
  server. Syncs while someone is online.
- Internet from apps (`hatch.net.http`), location (expo-location), camera.

**Not there:** screen time per app (no UsageStats access), sending an SMS or message by
itself (a rule can only offer a notification to tap), reading bank accounts directly (only
the bank app's notifications), an always-on sync box for groups, a weather source built
into Hatch (an app can fetch a free forecast itself).

## 1. Instead of paying for it

| Say | Get | Why it matters | Status |
|---|---|---|---|
| "Keep a budget from my bank's notifications." | Every "You spent £12.40 at..." notification becomes a line in Budget; it shows what is left this month. | A budgeting subscription, without giving a company your bank login. | today (needs notification access and the bank app's notifications on) |
| "A habit tracker: meditate, read, no phone after 11. Streaks on my home screen." | Habits with streaks; ticking one off from the bar ("done reading"); a row on home. | Habit apps charge yearly and nag you to upgrade. | today |
| "Log my workouts. 'Same again' repeats my last set." | A gym log you use from the bar without opening it, with your history and a chart. | Workout log subscriptions; this one fits how you train. | today |
| "Track my cycle. Nothing leaves this phone." | A period and cycle tracker whose data is a file on your phone, not a server. | The thing people most want kept private, and usually pay to have stored elsewhere. | today |
| "My pills: remind me at 8, with a Taken button, and tell me when I'm running low." | A reminder you can answer from the notification, a count of what is left. | Medication apps with ads, for something that matters. | today |
| "Flashcards for my Spanish trip, 10 a day, the ones I miss come back." | A spaced-repetition deck Claude writes for you, topped up when you ask. | Language app subscriptions and streak guilt. | today |

## 2. Rebuild Hatch itself (big, not a button)

| Say | Get | Status |
|---|---|---|
| "Put my life on my home screen: sleep, steps, money left this month, days to Lisbon." | Home becomes a dashboard of your numbers, the apps a swipe away. | today (sleep and steps need a Health Connect source like the phone's health app; money from Budget; days from the calendar) |
| "Make my home text only: my eight apps as big words, nothing else." | A minimal list launcher, no icons, no grid. | today |
| "Make home my day: what's next in my calendar, the weather, then my apps." | A timeline home. | today (weather fetched by home from a free forecast service) |
| "Different apps by time of day: work apps 9 to 5, music and maps after." | A home that rearranges itself. | today (time of day; by place needs home to use a place rule) |
| "Make every app look like an old terminal: black, green, monospace." | Every app restyles at once (`theme.json`). | today |
| "How many times did I unlock my phone today? Put it on home." | An unlock counter (a rule on unlock writes a record). | today. Screen time per app: coming (no usage access yet) |

## 3. Rules that matter

| Say | What happens | Status |
|---|---|---|
| "When Uber says my driver is 2 minutes away, play my get-up song. Loud." | Notification match "2 min" -> play in your music app at 80%. | today (the owner's own) |
| "If I spend more than £150 this week, tell me." | Budget's record added -> weekly sum over 150 -> a nudge. | today (week, not calendar month: rule states go back hour/today/week) |
| "After 11 pm, if my battery is under 30%, remind me to charge." | Battery falls below 30 while 23:00-07:00 -> a notification. | today |
| "When a meeting starts, silence my phone. Back on after." | Calendar start -> DND on; end -> off. | today |
| "When my car's Bluetooth disconnects, remember where I parked." | Bluetooth disconnect -> an action saves the location. | partly: needs a check that location works from a background action |
| "When I leave work, text Sam I'm on my way." | A notification "Tell Sam you're on your way", one tap opens Messages. | partly: sending by itself is coming |

## 4. With friends, no server

| Say | Get | Status |
|---|---|---|
| "A chores rota for our flat, rotating weekly." | Everyone's phone shows whose turn it is; ticking off syncs. | today (examples/chores) |
| "Split costs on our Lisbon trip." | Who paid what and who owes whom, on everyone's phone. | today (examples/trip-split) |
| "A shared shopping list for the house." | One list, everyone adds, ticks sync. | today (examples/shopping-list) |
| "Who's in for 5-a-side on Thursday? Ten spots." | A roster friends join from a link. | today (like examples/meetup-poll) |
| "A book club: this month's book, where everyone is up to, a vote for the next." | A small private club app. | today |

All of these sync when members are online (no server keeps a copy); copy says so plainly.

## The picks (site, tour, empty bar)

Biased to "today", and to range: money, personal, only-on-the-phone, social, and Hatch itself.

1. **Life stats home** (rebuild Hatch): the strongest picture of "change anything". Site
   before/after.
2. **Text-only home** (rebuild Hatch): the other launcher, by asking. Site, animated.
3. **Budget from the bank's notifications** (money, only on the phone). Site hero; tour.
4. **Habits with streaks on home** (money). Tour first-app idea; site.
5. **Workouts, "same again" from the bar** (money, actions). Site actions scene; tour.
6. **Cycle tracker, nothing leaves the phone** (personal, private). Site.
7. **Pills with a Taken button** (personal, rules). Site.
8. **Uber 2 minutes away -> get-up song** (rules, the owner's own). Site and tour.
9. **Spent over £150 this week -> nudge** (rules + money). Site and tour.
10. **Meeting starts -> silence** (rules). Site.
11. **Chores rota / trip costs / 5-a-side** (social, no server). Site.
12. **Every app as an old terminal** (look of everything). Site chip.

Not picked though true: unlock counter (good, but small), Spanish flashcards (good, crowded
category), parking spot and "text Sam" (only partly work today).

## Shipped apps (apps-default and the examples in `bun run bundle:defaults`)

| App | Verdict | Why |
|---|---|---|
| home | keep | It is Hatch. |
| automations | keep | The place to see and switch every rule. |
| hello | cut (done) | A worklet probe from step A1. Nobody wants it on their phone. |
| tip-splitter | cut (done) | The toy the owner named. |
| udp-ping | cut (done) | A networking test. |
| ble-scanner | cut (done) | A developer tool. |
| torrent | cut (done) | A worker demo; not something to put on a stranger's phone. |
| nearby-chat | cut (done) | Nearby sharing is being replaced by links; chat with friends is group-chat. |
| trip-split | keep | Real, social, no server. |
| group-chat | keep | Real, social, no server. |
| chores, shopping-list | ship (done) | Already built as examples; the two most common shared things in a home. |

Proposed, not built here (large new default apps):

| Proposal | Effort |
|---|---|
| **Budget** default app: reads one bank app's notifications (picked on first open), parses amounts, month left, weekly nudge rule. The best single demo of "instead of paying". | M: notification parsing per bank is the hard part; 1 to 2 days with phone tests. |
| **Habits** default app with a home panel and "done X" bar action. | S: half a day. |
| **A "Today" home variant** offered in home Settings ("Try a different home"): life stats and the day timeline, as a ready-made home people can switch to and back. Shows "change Hatch itself" before anyone types. | M: 1 day; needs Health Connect and calendar grants asked from home. |
| **Screen time** for the life stats home: UsageStats access in the shell. | M: native, a new APK, a new grant. |
| **A "send a text" rule step**: SMS via `SmsManager` with its own grant, for "text Sam when I leave work". | M: native, a sensitive permission (Play rules do not apply: not on the store). |
