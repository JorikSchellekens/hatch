# Habits

Daily habit checklist. Person asked for habits like reading, stretching, no phone after 10pm.

## How it works
- Today screen: big "X of Y" done today + progress bar, list of habits. Tap a row to tick/untick for today.
- Each row shows streak ("3 days in a row").
- Pencil in the top bar = edit mode: remove habits (with confirm; history kept) and add new ones.
- Icons picked from habit name keywords (`iconFor`).

## Data
- Habit list: `useShared('habits')` -> `[{id, name}]`. Defaults: Reading, Stretching, No phone after 10pm.
- Mirror of the list in `hatch.store('habitList')` so bar actions can find habits by name.
- Check-ins: collection `habits.checkins`, one record per habit per day: `{habitId, habit}` (habit = name at the time).

## Actions
- `checkHabit` (param `habit`, fuzzy name match): "did reading", "done stretching", "mark X done". Undo removes it.
- `habitsToday`: "2 of 3 done. Left: Reading" - good for evening automations.
