# Plants

## Product
1. **Who and when:** one person at home, watering can in hand or passing the windowsill, wondering "who's thirsty today?".
2. **The one main job:** show which plants need water now, and log a watering in one tap.
3. **At a glance:** Hero says what needs water today (tertiary tone, "Watered them all" button), or when nothing is due, which plant is next and when. Then Plants / This week stats, then "Thirsty" and "Coming up" lists.
4. **First run:** EmptyState (sprout) "Never guess when to water" with "Add your first plant". No sample plants.

## Decisions
- Each plant: name, how often (days), optional spot, icon. Icon and rhythm are guessed from the name (cactus 14 d, fern 3 d, basil 2 d, else 7) until they set them.
- Adding asks "Last watered: Today / Yesterday / Not sure" (Not sure = due today), stored as `start`.
- Due = start of day of last watering + every days. Late plants say "2 days late".
- Thirsty rows have a tonal watering-can button; tapping a row opens the plant sheet (status hero, last 5 waterings as chips, edit fields, Remove).
- Watering shows a toast with Undo.
- Colour #3F8F4E (green), Material icon potted_plant, glyph = pot with two leaves and a lighter drop.

## Data
- `useShared('plants')`: Plant[] `{id, name, icon, every, spot, start}`.
- Collection `plants.waterings` (owned by this app): one record per watering, fields `{plant: <plant id>, name}`.
- `hatch.store 'plantsMirror'`: copy of plants so actions (no screen) can read them.

## Actions
- `waterPlant {plant}`: fuzzy name match (also matches spot), logs a watering, undo removes it.
- `waterDue`: waters every plant due today or late.
- `plantsDue`: "Fern and Basil need water today." or "All watered. Next is ..." (good for a morning nudge automation).
