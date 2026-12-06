# Intervals (workout-timer)

## Product
1. **Who and when:** the person mid-workout at home or the gym, phone propped up a metre away, hands busy and breathing hard.
2. **The one main job:** run an interval timer (work / rest / rounds) they can read from across the room and follow by voice.
3. **At a glance:** the workout ready to go: total time big, "8 rounds of 40 s on, 20 s off", a work/rest pattern bar, and a Start button.
4. **First run:** 40 s on / 20 s off x 8 is preloaded so Start works right away; "This week" shows an inviting empty state until the first workout.

## How it works
- Setup screen: Hero (total time + pattern bar), Work / Rest / Rounds steppers (5 s steps, rest can be None), quick-pick chips (40/20x8, Tabata 20/10, 45/15x10, 30/30x10, 60/30x6), This week (stat cards + minutes-per-day bar chart), Voice cues switch. FAB "Start".
- Running screen: full panel tinted by phase (work = primaryContainer, rest = tertiaryContainer, get ready = surfaceContainerHigh, crossfaded), big countdown in a Ring, round dots, "Next: ..." and time to go. Skip (tonal) and Pause/Resume (filled). X asks "End this workout?"; finished rounds are kept.
- 5 s "Get ready" before round 1. No rest after the last round.
- Cues: haptic + voice (expo-speech) on each phase ("Round 3. Go", "Rest", "Last round. Go", "Done. Nice work.") and 3-2-1 before each change. Screen kept awake while running.
- Timer is wall-clock based (startedAt / pausedAt), saved in useStore so a workout survives closing and reopening the app.
- Done screen: Hero with time + Wave, "Go again" / "Done".

## Data keys
- `useShared('plan')`: { work, rest, rounds } in seconds. `useShared('voice')`: boolean.
- `useStore('run')`: the running workout on this phone, or null.
- Collection `workouts.sessions` (owned here): { kind: 'intervals', rounds, plannedRounds, workSec, restSec, seconds, finished }. One record per workout with at least 1 round done.

## Actions
- `logWorkout` (rounds?): logs a workout with the last-used intervals; returns "N workouts this week", with undo.
- `workoutsThisWeek`: "3 workouts this week, 24 minutes in total."
- No "start the timer" action: the timer needs the screen.

## Design review
- Stepper rows use quiet onSurfaceVariant icons (dark avatars competed with the hero). Pattern bar: work tall primary, rest short tertiary. Chip labels like "40/20 × 8".
