# Plants (plant-watering-reminders)

- Purpose: keep a list of plants, each with "water every N days", and show which need water.
- Data:
  - Collection `plants.list` { name, everyDays } - one record per plant (actions need it, so not useShared).
  - Collection `plants.waterings` { plantId, plant } - one record per watering; `at` is when.
- Due logic: start of day of last watering + everyDays. Never watered = needs water. Waterings read from the last 120 days (max interval 60).
- UI: list sorted most-due first, summary card on top, watering-can button per row (Toast with Undo), tap row to edit/remove, FAB to add. Edit is an in-app view with back.
- Actions: waterPlant {plant}, waterDue (waters every plant that is due), plantsDue (sentence for notifications - good for a daily reminder automation).
- No reminders built in: reminders should be a Hatch automation using plantsDue.
