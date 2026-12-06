# Habits

## Product
1. **Who and when:** one person, a few times a day (morning, after reading, at bedtime), phone in hand, ticking off small daily habits.
2. **The one main job:** tick today's habits off in one tap.
3. **At a glance:** today's progress (done/total) big in the Hero, with the last 7 days as a bar chart under it; then full-day streak and this week's %.
4. **First run:** the three habits they named (Stretching, Reading, No phone after 10pm) are ready to tick; Hero says "3 habits - Tap one when it's done"; chart and stats appear after the first tick. With every habit removed: EmptyState (sprout) with "Add a habit".

## Decisions
- Habits grouped by time of day: Morning / Through the day / Evening. Each row shows its own streak ("4 days in a row").
- Tap a row to tick / untick today. Pencil in the app bar = edit mode: tapping a row opens the sheet (rename, when, icon, remove).
- Bottom sheet (RN Modal, fade, dimmed scrim behind) for add/edit; icon is guessed from the name until they pick one.
- Removing a habit keeps its past check-ins.
- "Full days" streak = days in a row with every current habit done (today counts once finished).
- "This week" % = ticks / (habits x days tracked, max 7).
- Colour #4F6BED (indigo), Material icon task_alt, glyph = check over three day squares (last one lighter).

## Data
- `useShared('habits')`: Habit[] `{id, name, icon, when: 'morning'|'day'|'evening'}`. Default ids: stretching, reading, no-phone.
- Collection `habits.checkins` (owned by this app): one record per habit per day done, fields `{habit: <habit id>, name}`.
- `hatch.store 'habitsMirror'`: copy of the habits list so actions (no screen) can read it.

## Actions
- `checkHabit {habit}`: fuzzy-matches the spoken name ("did my reading"), adds today's check-in, undo removes it.
- `habitsToday`: "2 of 3 done. Left: stretching." (good for automations / evening nudges).
