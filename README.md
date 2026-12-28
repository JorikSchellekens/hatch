# Hatch

An Android home screen that makes the small apps you ask for.

Hatch looks like a normal home screen, and it is one: your apps, the drawer,
widgets, a wallpaper. The difference is the bar at the bottom. Type in it, or
hold it and talk. Say "count my glasses of water today" and Claude makes the app
on your phone, and it lands on your home screen. Say "make the buttons bigger"
and it changes. Reshape the home screen itself the same way, undo anything, and
send your apps to the phone next to you. It runs on your own Claude
subscription.

![Hatch](site/assets/og.png)

Website: https://hatch.mempoolsurfer.com

## Status

Early. As of 6 December 2026 everything below works on one Samsung S22 Ultra.
Expect rough edges. What is done, what is next and the known issues are in
[PROGRESS.md](PROGRESS.md).

## Install

Download the newest build from https://hatch.mempoolsurfer.com/download/ (or
the [`latest` release](https://github.com/JorikSchellekens/hatch/releases/tag/latest)
here). On the phone: open the file, allow your browser to install unknown apps
if Android asks, and tap Install. Setup asks you to sign in to Claude.

- Android 10 or newer.
- A Claude subscription. Hatch uses yours; there is nothing else to pay for.
- To update, install the newest build over the old one. Your apps stay.

Hatch is not on the Play Store: its core is downloading and running new code,
which the Play Store does not allow.

## What it does today

- **Launcher:** the home screen and the app drawer.
- **Ask in the bar:** typed or held to talk. The app appears on your home screen.
- **Change by asking:** every change is a card in Changes with a picture and a
  short line. Go back to any earlier version, or remove one change.
- **Change an Android app (experimental):** hold an installed app's icon, tap
  **Edit a copy**, and describe the change. Hatch decodes the app on your
  phone, Claude makes the edits, and Hatch builds a personal copy signed with
  a key only your phone has. The copy takes the app's place in the drawer,
  on home and in search, with a Hatch dot; **Back to the original** undoes
  it. With the **Hatch bubble** on (Home settings), a small bubble sits over
  any app Hatch may change: tap it and say what should change. Hatch shows any new permission or component before it builds,
  and refuses banking and payment apps and apps that check for copies.
  You can also say "Edit Notes to add folders" in the Hatch bar.
- **The home screen is an app too:** reshape it, and Hatch's own bar, by asking.
- **Actions:** "add a glass" from the bar, without opening the app, with Undo.
- **Automations:** "every day at 9, tell me how many glasses I've had".
- **Overnight:** while charging, Hatch may make one small improvement to an app
  you use. It is a card in Changes, and can be turned off per app.
- **Sharing:** send an app, or your whole home screen, as a link (fetched straight from your phone) or as a file.

## How it works

```
Hatch.apk (fixed shell, Kotlin + React Native)
  launcher, Hatch bar, @hatch/kit, permission checks, safe mode
  loads each app's JS bundle at run time
        |  ws://127.0.0.1
Hatch engine (hatchd, on the phone)
  Claude Code (your subscription), esbuild, git history per app
```

- Native code is fixed. Everything you can change is JavaScript: each app is a
  folder of TS/TSX that the engine bundles, and the shell loads without a reinstall.
- Each app has its own conversation with Claude and its own git history. That
  history powers Undo and Changes; you never see git.
- Almost everything is a default you can change by asking, including the home
  screen, drawer and the bar's look. The fixed core is the permission system,
  security, the engine and its sign-in, and update/undo. See SPEC.md section 0,
  "The malleability rule".

The full design is in [SPEC.md](SPEC.md). Product copy and voice are in
[design/](design/).

## Privacy and safety

- **Permissions, per app and per kind.** Steps, sleep, calendar, contacts,
  photos and notifications are asked for once per app: Allow once, Always or
  No. Take it back from the app's long-press menu, Permissions.
- **Apps from other people arrive locked.** Each runs in its own React
  instance, and the native permission check is keyed to that instance. Shell,
  files outside its folder, Bluetooth, Nearby, raw sockets, location, camera,
  mic, contacts and calendar stay blocked until you allow them. The shell can
  never be allowed for a received app.
- **A received home screen never switches silently.** You choose Try it, and
  its old permission answers are cleared.
- **Undo everything.** Every change is a commit you can go back to. If a change
  breaks the home screen, Hatch falls back to a safe home with Undo; holding
  the bar for 3 seconds opens it too.
- **What leaves the phone:** your requests and your apps' code go to Claude
  through your own Claude Code sign-in. What Hatch learns from how you use an
  app stays on the phone; only a short summary goes to Claude, and only when
  that app is being improved.

Known gaps are listed in PROGRESS.md under "Known issues" (for example, some
Expo libraries are gated for received apps in JavaScript, not natively). Your
own apps share one runtime and are trusted. See [SECURITY.md](SECURITY.md).

## Build from source

You need [bun](https://bun.sh) 1.3, JDK 17 and the Android SDK.

```sh
bun install --frozen-lockfile
bun run check                 # tests and checks, no device needed
bun run bundle:defaults       # bundle the built-in apps
bash scripts/engine/fetch-bins.sh   # engine binaries (pinned release asset)
cd app && bunx expo prebuild --platform android --clean --no-install
cd android && ./gradlew assembleRelease
```

CI does the same on every push to `main` (`.github/workflows/build.yml`) and
publishes `hatch.apk` to the rolling `latest` release.

Repo layout: `app/` (shell, bar, loader, onboarding), `modules/` (Kotlin:
launcher, runtime, grants, engine, voice, phone data), `packages/kit`
(`@hatch/kit`), `hatchd/` (the engine), `apps-default/` (home and the
built-in apps), `examples/`, `sdk/` (types and the instructions Claude gets for
each app), `design/`, `site/` (the website).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Apache License 2.0, see [LICENSE](LICENSE). The engine binaries fetched by
`scripts/engine/fetch-bins.sh` (git, bash, bun, esbuild and their libraries)
keep their own licences; their sources are listed in that release's
`SOURCES.txt`. Claude Code is not part of this repo: the engine downloads it
from Anthropic on the phone.
