# Hacker News draft (not posted)

## Title

Show HN: Hatch, an Android home screen that makes the apps you ask for

## URL

https://github.com/JorikSchellekens/hatch

## First comment

Hi HN. Hatch is an Android launcher with a bar at the bottom. You type or hold to talk, say "count my glasses of water today", and Claude Code, running on the phone under your own Claude subscription, writes a small React Native app. Hatch loads it at run time and puts it on your home screen. Ask again and it changes.

How it works:

- The APK is a fixed shell: Kotlin modules (launcher, permission checks, phone data, voice) plus a React Native host with a small UI kit. Native code never changes at run time.
- Each app is a folder of TS/TSX. An on-phone engine (hatchd) runs Claude Code, bundles with esbuild and keeps a git history per app. The shell evaluates the bundle into a shared React instance; apps from other people each get their own instance.
- Git is invisible: it powers Changes (a card per change with a screenshot), Go back, and removing one change.
- The home screen is itself one of these apps, so "make the bar smaller" or "make the drawer close faster" is a normal change with Undo. Only permissions, security, the engine and undo are fixed.
- Permissions are per app and per kind, checked natively. Received apps are locked by default, and the shell can never be allowed for them.

Honest limits: it's early and has run on one phone (Samsung S22 Ultra). It is not on the Play Store, because Play doesn't allow apps that download and run new code; builds come from GitHub Actions. Known gaps, including in the sandbox for received apps, are listed in PROGRESS.md.

Licence is Apache 2.0. Happy to answer questions about running Claude Code on Android, loading JS bundles into a running RN instance, or the launcher side.
