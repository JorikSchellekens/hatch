# Marketing drafts

Drafts only. Nothing here has been posted anywhere.

Every claim follows SPEC.md, PROGRESS.md and design/EXAMPLES.md as of 2026-12-16:
only what works today, and no toy examples (no tip splitters, water counters or
magic 8-balls).

| File | What |
|---|---|
| `x.md` | X launch thread (8 posts) and 6 standalone posts, each under 280 characters |
| `linkedin.md` | LinkedIn post |
| `hacker-news.md` | Show HN title, URL and first comment |
| `reddit.md` | r/androidapps post and a self-hosted / open source post |
| `product-hunt.md` | Name, tagline, description, first comment, gallery |
| `visuals/card.html` | Source of the promo cards |
| `visuals/square.png` | 1080 x 1080 square card |
| `../site/assets/og.png` | 1200 x 675 X / Open Graph card (also the og:image of every page) |
| `../site/blog/` | Three blog posts on Hatch, malleability, and peer-to-peer / Swapshop |

## Render the cards

Uses chrome-headless-shell from `~/.cache/puppeteer` (not /Applications Chrome).

```sh
B=~/.cache/puppeteer/chrome-headless-shell/mac_arm-158.0.8127.91/chrome-headless-shell-mac-arm64/chrome-headless-shell
F=file://$PWD/marketing/visuals/card.html
"$B" --screenshot=site/assets/og.png --window-size=1200,675 --hide-scrollbars --virtual-time-budget=2000 "$F?shape=wide"
"$B" --screenshot=marketing/visuals/square.png --window-size=1080,1080 --hide-scrollbars --virtual-time-budget=2000 "$F?shape=square"
```

## Real phone captures wanted

The site and cards currently use HTML mockups of the UI. Because Hatch asks
people to sideload an APK and replace their launcher, real captures from an
actual phone are the highest-leverage trust upgrade. Dark theme, a calm
wallpaper, clean status bar, 1080 px wide or more.

Screen recordings (each 8 to 20 s, portrait, no audio):

1. **Make a real app:** Hold the bar on home, say "Keep a budget from my bank's
   notifications", let go: listening wave, working status lines, Done, Budget
   landing on home and opening cleanly. (Hero of the site, X post 1, Product Hunt.)
2. **Rebuild the home screen:** On home, ask "Make my home text only: my eight
   apps, big words, nothing else" (or the life-stats home), watch home transform,
   then tap Undo to bring the old home back. (Shows malleability + safety in one clip.)
3. **Use from the bar:** Inside or outside Gym, say "Log a set of squats", then
   "Same again": the bar answers directly without opening the app.
4. **One-sentence rule:** Ask "When Uber says my driver is 2 minutes away, say it
   out loud so I don't miss it", then show it sitting in Automations with a single switch.
5. **Swapshop / link sharing:** Two phones or a split clip: put an app up on your
   plank in Swapshop (or send a share link), the other phone shows "Sam shared
   Chores. Add it?", tap Add it, the icon lands on their home screen.

Still screenshots:

6. Home screen at rest with real made apps (Budget, Gym, Wean Off, Swapshop)
   among normal Android apps and the idle Hatch bar.
7. A customised home screen (life stats or text-only launcher).
8. The Changes sheet with 3 or more cards and previews, showing "Go back to here".
9. A plain-English permission ask (Allow once / Always / No).
10. Swapshop with two friends' planks populated.
11. The Hatch rescue tile in Quick Settings or safe mode home with Undo.

To use them: put the recordings in `site/assets/media/` as MP4 (H.264, under
2 MB each) and swap each `.phone-wrap` scene for a `<video autoplay muted loop
playsinline>` inside the same phone frame.
