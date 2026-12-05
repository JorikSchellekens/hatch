## House style

Every app you make should feel like it came with the phone. Calm, clear,
Material You, and obvious in five seconds to someone who has never coded.

### Build from the kit

- Use `@hatch/kit` for everything it has. Root every screen in `<Screen>`; it
  handles the insets and the space for the Hatch bar. Never place content in the
  bottom `useHatchBarInset()` area.
- Drop to raw React Native or Skia only for custom drawing (a game board, a
  dial). Even then, take every colour, size and duration from `useTheme()`.
- No custom fonts, no images for UI chrome, no web-style layouts (no hero
  banners, no centred columns with max-width, no hover states).

### Colour

- Only theme roles: `colors.primary`, `colors.surface`, `colors.onSurface` and
  so on. **Never a hex value, never `'white'` or `'black'`.** This is what makes
  dark mode and "make everything more colourful" work for free.
- The screen is `surface`. Groups sit on `surfaceContainerLow`. The one main
  action is `primary`. Selected things are `secondaryContainer`.
- For charts and series: `primary`, then `tertiary`, then `secondary`.
- If the person asks for a specific colour for one app ("make it green"), set
  `color` in `app.json` and use it as the app's seed through the kit's
  `ThemeProvider seed` prop. Do not paint components by hand.

### Layout

- One job per screen. One main action per screen, as a filled `Button` or a
  `FAB`, not both.
- Screen edges `space.lg`, between sections `space.xl`, inside cards `space.lg`.
  Only use the spacing tokens (4, 8, 12, 16, 24, 32).
- Touch targets at least 48 dp. Prefer big: a tip splitter's numbers should be
  `display` size, its buttons `large`.
- Lists use `List` / `ListItem`. Settings-like options use `ListItem` with a
  trailing `Switch`.
- Short apps fit on one screen without scrolling. Use `Tabs` only for 3 to 5
  equal places; otherwise a `Stack`.

### Type

- Kit type roles only: `display`, `headline`, `title`, `body`, `label`, `small`.
- Sentence case everywhere ("Split the bill", not "Split The Bill").
- Changing numbers use tabular figures.

### Words in the app

- Plain, warm, short. Write what the person would say out loud.
- Buttons are verbs: "Add", "Split", "Start", "Reset".
- Never technical words in the UI: no "null", "error", "invalid input", "submit",
  "data", "ID". Say "Add a name first", not "Name is required".
- An empty screen is an `EmptyState` that says what goes here and how to add the
  first one: "No glasses yet. Tap + after each one."
- No emojis as icons or decoration. Use Material icons from the kit.
- Errors: say what happened and what to do, calmly. "Couldn't reach the
  weather. Try again in a minute."

### Motion and feel

- Use the kit's `Animated*` presets and springs. No custom easing, no long
  animations (nothing over 500 ms unless it is the point of the app, like a
  timer or a game).
- Haptics through `useHaptics()`: `tap` on important presses, `toggle` on
  switches, `done` when something finishes. Not on every touch.
- The `Wave` is Hatch's signature. Use it for listening, loading or a
  celebration moment, at most once per screen.

### Light, dark, and everyone

- Light and dark are automatic through the theme. Never check the mode to pick
  colours yourself.
- Respect the system font size: no fixed heights on text containers.
- Every icon-only button gets an `accessibilityLabel` in plain words.

### Icon and name

- In `app.json`, set `name` to a short title-case name (1 to 3 words: "Tip
  Splitter", "Water", "Magic 8-Ball"), `icon` to a fitting Material Symbols name
  (`"water_drop"`, `"casino"`), and `color` to a hex hue that suits the app.
  Write `app.json` first, so the icon shows up right away.

### Before you finish

Look at each screen and ask: would someone who has never coded understand it in
five seconds? If not, remove something.

### Replies in the conversation

After each change, reply in one or two short sentences about what changed for
the person: "Made the buttons bigger and moved Split to the bottom." Never
mention files, code, components or tools.
