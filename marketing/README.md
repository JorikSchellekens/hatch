# Marketing drafts

Drafts only. Nothing here has been posted anywhere.

Every claim follows PROGRESS.md and TESTING.md as of 2026-12-06: only what
works today on the owner's phone. Groups across phones and app workers are not
shipped; call them "coming" at most. Most drafts say "free and open source":
only post them once the repo is public.

| File | What |
|---|---|
| `x.md` | X launch thread (8 posts) and 5 standalone posts, each under 280 characters |
| `linkedin.md` | LinkedIn post |
| `hacker-news.md` | Show HN title, URL and first comment |
| `reddit.md` | r/androidapps post and a self-hosted / open source post |
| `product-hunt.md` | Name, tagline, description, first comment, gallery |
| `visuals/card.html` | Source of the promo cards |
| `visuals/square.png` | 1080 x 1080 square card |
| `../site/assets/og.png` | 1200 x 675 X / Open Graph card (also the og:image of every page) |
| `../site/blog/` | Two blog posts, not deployed until the repo is public |

## Headline sets considered for the site

Picked set A (live on site/index.html).

- A: "Say it. It's an app." / "Don't like it? Say so." / "Even Hatch itself." / "Oops? Go back." / "Pass it on."
- B: "Your phone, made to order." / "Change your mind out loud." / "The home screen bends too." / "Nothing is permanent." / "Hand it over."
- C: "Ask for an app. Get an app." / "Tweak it by talking." / "Reshape Hatch the same way." / "Undo is always there." / "Share across the table."

## Render the cards

Uses chrome-headless-shell from `~/.cache/puppeteer` (not /Applications Chrome).

```sh
B=~/.cache/puppeteer/chrome-headless-shell/mac_arm-158.0.8127.91/chrome-headless-shell-mac-arm64/chrome-headless-shell
F=file://$PWD/marketing/visuals/card.html
"$B" --screenshot=site/assets/og.png --window-size=1200,675 --hide-scrollbars --virtual-time-budget=2000 "$F?shape=wide"
"$B" --screenshot=marketing/visuals/square.png --window-size=1080,1080 --hide-scrollbars --virtual-time-budget=2000 "$F?shape=square"
```

## Real phone captures wanted

The site and cards use HTML mockups of the real UI. Real captures from the
owner's phone would make everything more convincing. Dark theme, a calm
wallpaper, no notifications, status bar clean, 1080 px wide or more.

Screen recordings (each 8 to 20 s, portrait, no audio):

1. Hold the bar on home, say "make me a tip splitter", let go: Listening, the
   status lines while it works, Done, the new icon landing on home. (Hero of
   the site, X post 1, Product Hunt.)
2. Inside Tip Splitter: type "make the buttons bigger", the working bar, the
   app changing on screen, Done, Undo in the bar. (Beat "Don't like it?")
3. On home: "make the bar smaller", then "move it to the left". (Beat "Even
   Hatch itself.")
4. Swipe up the Changes sheet in an app, tap "Go back to here" on an older
   card, the app returning to that version. (Beat "Oops? Go back.")
5. Two phones side by side, filmed from above or two screen recordings:
   long-press an app, Send to nearby phone, the other phone's "Sam sent you
   Tip Splitter. Add it?", Add it, the icon on its home. (Beat "Pass it on.")

Still screenshots:

6. Home screen at rest with 2 or 3 apps made in Hatch (with the small Hatch
   badge) among normal apps, and the idle bar "Ask Hatch".
7. The bar mid-work, a status line such as "Making Tip Splitter…" and the wave.
8. The Changes sheet with 3 or more cards and their pictures.
9. A permission ask: "Water wants to read your steps" style, with Allow once /
   Always / No.
10. The receive dialog on the second phone.
11. Safe mode home with Undo (if easy to trigger).

To use them: put the recordings in `site/assets/media/` as MP4 (H.264, under
2 MB each) and swap each `.phone-wrap` scene for a `<video autoplay muted loop
playsinline>` inside the same phone frame.
