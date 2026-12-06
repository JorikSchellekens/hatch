# Workout Timer

- Interval timer: work / rest / rounds (asked for 40s on, 20s off, 8 rounds; that is the default).
- Setup screen: total time, preset chips, number fields, voice switch, week count, big Start.
- Running screen: 5 s "Get ready", ring countdown (work = primary, rest = tertiary), round dots, Pause/Stop.
- Time-based (Date.now), keeps screen awake while running. Haptics on phase change and last 3 s.
- Voice cues via expo-speech ("Go", "Rest", "Last round", countdown during rest), switchable.
- Data: settings in useShared `settings` {work, rest, rounds, voice}.
- Finished workouts go to collection `workouts.sessions` {kind, workSec, restSec, rounds, durationSec}.
- Actions: `workoutsThisWeek` (count last 7 days), `logWorkout` {minutes} (manual log, undo).
