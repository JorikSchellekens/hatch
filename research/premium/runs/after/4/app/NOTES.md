# Weekend (id what-s)

## Product
1. Who and when: the person on a Thursday evening or Saturday morning, phone in hand, wondering what is on this weekend.
2. One main job: show Saturday and Sunday from their real calendar, clearly, at once.
3. At a glance: Hero with "N plans" (or "Wide open") plus a friendly sentence per day ("Saturday is free until 2 pm. Sunday is free."), then the two days listed straight away (no stat cards: they repeated the hero).
4. First run: loading line while the calendar is read; if calendar access is refused, an inviting EmptyState with Try again; an empty weekend shows "Wide open" and a sunny "Nothing planned" card per day, never a zero.

## Decisions
- Reads hatch.calendar.events for Sat 00:00 to Mon 00:00. On Sat/Sun "this weekend" is the current one (Saturday gets "yesterday" on Sunday); Mon-Fri it is the coming one.
- SegmentedButtons: This weekend / Next weekend (plain useState, not saved).
- Per day: all-day events first ("All day"), then timed events with start time trailing (primary, tabular-nums), "Until <end>" and location as supporting.
- Event icons guessed from the title by keyword (dinner, birthday, run, flight...), English and Dutch.
- Tap an event: opens it in the phone's calendar app (VIEW intent on content://com.android.calendar/events/<id>).
- Refreshes on app focus and with the AppBar refresh button.
- Times follow the phone's 12/24h setting via expo-localization.
- Colour #E2683C (warm sunny orange), glyph: calendar with a big sun disc.

## Actions
- weekendPlans ("what's on this weekend"): returns the weekend sentence, used for automations like a Friday heads-up.

## Data
- No stored data; everything is read from the calendar live.
- Day sentence fallback names the first plan: "Saturday: Brunch at 11 am, then 1 more."
