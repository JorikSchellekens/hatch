# Pitch, description, intro, example prompts

## One-line pitch

> An Android home screen that makes any app you ask for.

## Short description

For the README, the GitHub release page and the website.

> Hatch is a home screen for Android that you can talk to. Say "make me a tip
> splitter" and about a minute later it's on your home screen, working. Say
> "make the buttons bigger" and it changes while you watch. Reshape the home
> screen itself the same way, undo anything, and send your apps to the phone
> next to you. It runs on your own Claude subscription.

## 30-second intro ("what is this")

The full version, for a voice-over or the website. About 30 seconds read aloud.

> This is Hatch. It looks like a normal home screen, and it is one. The
> difference is the little bar at the bottom. Tell it what you need: a tip
> splitter, a water counter, a game for you and a friend. About a minute later,
> it's an app on your home screen. Don't like something? Say so, and it changes
> while you watch. Anything can be undone. Even the home screen is yours to
> reshape. Let's make your first one.

The first onboarding screen uses the short form (see `COPY.md`, `onboarding.hello`):

> **Say what you need. Get an app.**
> Hatch is your home screen, plus any app you can describe.

## Example prompts

Owner decision 2026-12-05: four chips, two of them for two phones.
Shown as tappable chips on the last onboarding screen and in the empty Hatch
bar on home. The chip text is exactly what gets sent.

| Kind | Chip |
|---|---|
| Everyday | Count my glasses of water today |
| Silly | A magic 8-ball I can shake |
| The phone next to you | Rock paper scissors with the phone next to me |
| The phone next to you | Pong across two phones, side by side |

Note for engineering: both two-phone chips need `hatch.nearby`. Until that
ships, hide them (show two chips), so the finale never fails.
