# Asking feels instant

Asking for a change should feel like touching a thing, not like ordering one. What stands in the
way, measured, and what we do about it. Phone: a Galaxy S22 Ultra, journal of 2026-12-18, 24 turns.
Mac: `hatchd/test/turn-time.mjs`, the real hatchd and the real CLI against a stand-in for Claude that
answers at a fixed pace (first word after 1.5 s, 15 ms a token). It measures Hatch's own work and how
often Claude is asked, not how good or quick a model is.

## The budget

| Phase | Phone, median (p90) | Target on the phone | How |
|---|---|---|---|
| CLI start (cold turns only) | 2052 (2400) ms | 0 when the bar was touched | warm session at first touch (was there) |
| Snapshot of the files (prepare) | 1954 (2404) | under 300 | fewer git runs, side by side |
| Claude | 9260 (39654) | one answer, not three | files and rules given up front, edits in one message |
| Checks | 3595 (5213) | hidden behind the reply | checker up before the edits, checks while Claude still writes |
| New build on screen (reload) | 1348 (1996) | the same | - |
| History (commit) | 1118 (1399) | under 400 | one commit command, housekeeping a minute later |
| Total | 15961 (73336) | a small change on screen in 5 s | |
| A knob | was a whole turn | under 1 s | no Claude at all |

The targets are goals, not measurements. On the Mac, a small change, on screen / done (ms):

| | Before | Now | Claude asked | git run |
|---|---|---|---|---|
| Claude not started | 13041 / 13348 | 9190 / 9331 | 4, now 2 | 21, now 15 |
| Bar touched first | 10394 / 10548 | 4327 / 5368 | 4, now 2 | 16, now 10 |
| Same conversation | 8502 / 8723 | 3995 / 5224 | 3, now 2 | 14, now 8 |

n=5 each, medians, on a Mac busy with other work. The checks race the reply: in a later run, with the machine
busier still, they lost, and the change came with Done after 6.2 s. A phone's checks are slower too, so this is the
first thing to look at there. "Now" holds if Claude does what the prompt asks (all edits in its first message).
How often a real model does is not measured: `hatchd/test/model-time.mjs`.

## Two ways in

**1. Knobs: no Claude.** An app names the values a person may turn in `knobs.json`: a number, a
switch, a choice, a colour, a text, each with limits and the plain names for it. The bar and Claude turn
the same ones. "Hide the names under the icons" is then a change of one value: written, built, checked
by the smoke check, shown, and one line in Changes with Undo. Home and the shared look have theirs;
Claude makes them for an app as it goes (sdk/miniapp-CLAUDE.md "Knobs"). Voice and typing are the same words here.

It never guesses. Every word has to be accounted for and exactly one knob has to fit; a new text has to be in
quotes; pointing at something, two wishes in one sentence, or a value the app cannot show go to Claude,
with the words as they were said. Apps from someone else have no knobs.

**2. Claude, with less waiting.** It gets the rules, the app's files (up to 60 KB) and the notes with the
request, so it can edit at once. It says its SUMMARY line just before its last edits: when that message is
over, all checks run and the change is on screen while the reply is still being written. Not called Done until
the turn is. More edits after all: checked and shown again. Stop, or a failure: it goes back.

**New apps.** The first screen comes first in the order of work: small, but really working. It opens as soon
as it builds and passes the types and the UI-thread rule, and fills in after each step. The same for an app
asked for on home, which used to appear only at the end.

## Not done, and why

- **A list of phrases in Hatch** ("darker", "bigger"): it grows for ever and knows no app but ours.
- **Guessing, then letting Claude correct it:** something wrong in public is worse than a wait.
- **Asking Claude before the snapshot of the files:** a second saved, and Undo no longer sure.
- **Stopping Claude after its edits:** saves the reply, but the conversation then has a hole in it.
- **Showing each edit of a change to an app that was there:** between two edits it is half a change.
- **Knobs for home's columns and rows:** fewer of them would leave icons with no place.
- **Giving Claude the files of an app from someone else:** it reads them itself, behind the same walls as before.
- **Splitting the rules file by topic:** saves little once it is cached, and costs a reading round when it is wrong.
- **A quicker model for small changes:** not without numbers. The experiment is ready (model-time.mjs), not run.

## Only a phone can tell

Everything in the target column; the memory of the type checker, now up during a turn and closed after it; whether
the long first argument to the CLI starts there; how a change that comes in before Done feels.
