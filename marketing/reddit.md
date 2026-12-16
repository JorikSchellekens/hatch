# Reddit drafts (not posted)

Check each subreddit's self-promotion rules before posting. r/androidapps
asks for a "dev" flair on posts about your own app.

## r/androidapps

Title: [DEV] Hatch: an open-source Android launcher that rebuilds your home screen, apps and rules when you ask

Body:

I've been building Hatch, an open-source Android launcher with a bar at the bottom you can talk or type to.

Instead of a settings screen with 30 toggles, the home screen, app drawer, and every Hatch app are editable by asking. It runs Claude Code on the phone under your own Claude subscription (no extra subscription or API key).

Things it does today:
- **Reshape the launcher itself:** "Put my life on my home screen: sleep, steps, money left this month, days to Lisbon", "Make my home text only: my eight apps as big words", "Work apps 9 to 5, music and maps after", or "Make every app look like an old terminal".
- **Replace paid little apps privately:** a budget from your bank's notifications, a gym log where saying "same again" in the bar logs your next set without opening it, a cycle tracker that never leaves your phone, or pill reminders with a Taken button.
- **One-sentence automations:** "When Uber says my driver is 2 minutes away, say it out loud so I don't miss it", "When a meeting starts, silence my phone", "When I screenshot an event, add it to my calendar", or "When I'm near a pharmacy, remind me".
- **With friends, no server:** share any app as a link, sync flat chores or trip costs peer-to-peer with no accounts, let one-off event apps expire automatically, or trade apps with friends in Swapshop (built in).
- **Undo and rescue:** every change can be undone one step at a time. If an edit breaks your home screen, safe mode kicks in automatically, and there is a Hatch rescue tile in Quick Settings.

Permissions are asked once per app in plain words, and apps received from other people arrive sandboxed and locked down.

Honest bits: it's early and mostly daily-driven on Samsung phones so far. Needs Android 10+ and a Claude subscription. It's not on the Play Store (Google doesn't allow apps that generate and run new code), so you sideload the APK from GitHub. Free, Apache 2.0.

Download, blog notes and source: https://hatch.mempoolsurfer.com

Feedback welcome, especially what breaks on other phones.

## r/selfhosted-style audiences (r/selfhosted, r/opensource, r/fossdroid)

Title: Hatch: an open-source Android launcher where your apps, git history and group sync live on your phone (no server)

Body:

Hatch is an Apache 2.0 Android launcher that rebuilds itself when you ask. You describe an app, a phone rule, or a new layout for your home screen, and an on-phone engine running Claude Code writes TypeScript, bundles it with esbuild, and loads it into the launcher at run time.

Why it might interest this crowd:
- **Local-first by design.** Every app is a folder of files on your phone with its own git history. Your budget, cycle notes, habits and workouts stay on your device, not in a SaaS database.
- **No Hatch server.** The engine runs on the phone itself using your own Claude subscription. Requests and app code go straight to Claude; nothing goes through a Hatch backend because there isn't one.
- **Peer-to-peer group apps and Swapshop.** Share an app as a link fetched straight from your phone, sync flat chores or trip splits over Holepunch/Autobase with no accounts, or run a private friends' app store in Swapshop. (Trade-off: no server means groups sync when members are online.)
- **Updates merge cleanly.** Hatch's own home screen and built-in apps are editable too; when Hatch updates, git merges the update into your customised home screen instead of wiping it.
- **Strict permissions and sandboxing.** Phone data (Health Connect, calendar, notifications, clipboard, photos) is gated natively per app. Apps from other people run in an isolated runtime, locked by default, and can never touch the shell.
- **Verifiable builds.** Builds come from GitHub Actions; the download page displays the SHA-256.

Honest limits: still early (daily-driven on Samsung phones so far), needs Android 10+ and a Claude subscription, and not on F-Droid yet.

Source: https://github.com/JorikSchellekens/hatch
Site: https://hatch.mempoolsurfer.com
