# Hacker News draft (not posted)

## Title

Show HN: Hatch – Open-source Android launcher that rebuilds itself when you ask

## URL

https://github.com/JorikSchellekens/hatch

## First comment

Hi HN. I built Hatch because every phone ships finished: if you want a different home screen, a personal budget from your bank's notifications, or a rule that speaks out loud when your Uber is 2 minutes away, you either settle for a store app with an account wall or spend a weekend wiring it up yourself.

Hatch is an Android launcher with a bar at the bottom. You type or hold to talk, and an on-phone engine running Claude Code (under your own Claude subscription, no API key or Hatch billing) writes or edits a React Native app, bundles it, and hot-loads it into the launcher.

A few architectural details that might be interesting here:

- Fixed native shell, editable JS everywhere else. The APK is Kotlin modules (launcher, native permission gates, phone data, rules engine, voice, rescue tile) plus a React Native host and UI kit. Native code never changes at run time; every app is a folder of TS/TSX bundled with esbuild.
- Almost everything is a default, including Hatch itself. The home screen, app drawer, Automations and Swapshop are all editable apps. Asking for a text-only launcher, a life-stats home screen (Health Connect, calendar, budget), or restyling every app at once (`theme.json`) uses the same edit loop.
- Merging updates into a user-edited home screen. Each app has its own git repo on the phone (invisible in the UI, powering Changes and Undo). When Hatch ships an update to a built-in app you customised, it merges your changes with ours and runs a Claude fix pass on conflicts; if anything fails to build, your version stays intact.
- Phone rules in one sentence. Triggers include notifications from specific apps (with number matching), calendar events, new screenshots/photos (with a read-only Claude answer step), battery/charging, Wi-Fi, Bluetooth, and nearby OpenStreetMap place kinds (pharmacy, cafe, station). Apps can also set an expiry time to clean themselves up after a trip or event.
- Peer-to-peer with no server. Share any app (or your whole home screen) as a link fetched P2P from your phone. Group apps (flat chores, trip splits, shopping lists, party chats) sync over Holepunch/Autobase with no accounts and no server. Swapshop ships built in as a private friends' app store (one shop per group, one plank per person).
- Sandboxing and escape hatches. Permissions are per app and per kind, checked natively. Received apps run in their own isolated React instance with hardware/data grants off by default, and can never access the shell. If an edit breaks home twice in 30 seconds, Hatch drops into safe mode; holding the bar for 3 seconds or tapping the Android Quick Settings rescue tile also opens the compiled-in rescue screen.

Honest limits: it is early and has mostly been daily-driven on Samsung phones so far. It is not on the Play Store because Google does not allow store apps that generate and run new code; builds come from GitHub Actions with SHA-256 published on the download page. Known gaps (including in the received-app sandbox) are documented in PROGRESS.md.

Licence is Apache 2.0. Website with examples and notes: https://hatch.mempoolsurfer.com

Happy to answer questions about running Claude Code on Android, merging updates into user-forked UIs, Holepunch sync on mobile, or the launcher side.
