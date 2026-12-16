# LinkedIn draft (not posted)

Attach `site/assets/og.png`, or a real 15-second screen recording once captured.

---

Every other phone ships finished. A billion people get the same home screen, the same app drawer, and the same settings someone else decided they are allowed to touch.

I've been building Hatch: an open-source Android launcher that rebuilds itself when you ask.

Hold the bar at the bottom and say what you want:

- "Keep a budget from my bank's notifications."
- "Put my life on my home screen: sleep, steps, money left this month, days to Lisbon."
- "When Uber says my driver is 2 minutes away, say it out loud so I don't miss it."
- "Log my workouts. 'Same again' repeats my last set."

About a minute later, it is running on your phone. Every change is kept in git under the hood so you can undo anything, and if you ever break your home screen, safe mode and a Quick Settings rescue tile put it right back.

Three design choices I care about most in it:

1. Almost everything is a default. The home screen, the app drawer, the bar's look and the built-in apps are editable too. When Hatch ships an update, it merges into your customised home screen instead of wiping your changes.
2. With friends, no server. You can share any app as a link, sync flat chores or trip costs peer-to-peer with no accounts, or put your apps up on your plank in Swapshop (a tiny private app store for your friends). Apps from other people arrive sandboxed and locked.
3. No extra subscription. It runs on your own Claude subscription on the phone itself.

It is still early, free, and Apache 2.0 open source. Because Google does not allow Play Store apps that generate and run new code, builds come straight from GitHub:

https://hatch.mempoolsurfer.com
