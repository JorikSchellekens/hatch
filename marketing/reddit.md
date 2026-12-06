# Reddit drafts (not posted)

Check each subreddit's self-promotion rules before posting. r/androidapps
asks for a "dev" flair on posts about your own app.

## r/androidapps

Title: [DEV] Hatch: an open source home screen that makes small apps when you ask

Body:

I made Hatch, an Android launcher with one extra thing: a bar at the bottom you can talk to.

Say "count my glasses of water today" and a small app shows up on your home screen. It's made on the phone by Claude, using your own Claude subscription. Say "make the buttons bigger" and it changes. Every change can be undone.

What works today:
- Normal launcher: home screen, app drawer, widgets
- Make and change apps by typing or holding to talk
- Changes: a card per change, go back to any version
- Reshape the home screen itself the same way
- "Add a glass" from the bar without opening the app
- Send an app to a nearby phone; apps from others arrive locked

Honest bits: it's early and has been used on one Samsung S22 Ultra. Needs Android 10+ and a Claude subscription. It's not on the Play Store (Play doesn't allow apps that download and run new code), so you install the APK from GitHub. Free, Apache 2.0.

Download and source: https://hatch.mempoolsurfer.com

Feedback welcome, especially what breaks.

## r/selfhosted-style audiences (r/selfhosted, r/opensource, r/fossdroid)

Title: Hatch: an Android launcher where the apps are made on your phone, kept in git on your phone

Body:

Hatch is an open source (Apache 2.0) Android home screen. You describe a small app, and Claude Code running on the phone writes it. The app lives as a folder of TypeScript on your own storage, with its own git history, and the launcher loads it at run time.

Why it might interest this crowd:
- Your apps are files on your phone, not a cloud account. Every change is a commit you can go back to.
- The engine (Claude Code, esbuild, git) runs on the phone itself. Your requests and your apps' code go to Claude under your own subscription; nothing goes to a Hatch server, because there isn't one.
- Phone data (steps, calendar, contacts, photos, notifications) is asked for per app and per kind, with Allow once / Always / No.
- Apps from other people arrive sandboxed in their own runtime, locked until you allow things.
- Builds come from GitHub Actions; the download page shows the SHA-256.

It's early (tested on one Samsung S22 Ultra) and needs a Claude subscription. Not on F-Droid yet.

https://github.com/JorikSchellekens/hatch
