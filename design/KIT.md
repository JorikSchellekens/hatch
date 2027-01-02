# `@hatch/kit`: design

What each component looks like and which tokens it uses. Engineering writes the
API reference in `sdk/KIT.md`; this file is the look. Numbers come from
`design/tokens.ts`. Kit components build on `react-native-paper` (MD3) where
Paper has the component, themed from the tokens, so most rows below are "Paper
MD3, with these choices".

Principles:
- **Defaults are the design.** A mini-app that uses kit components with no
  style props must already look right in light and dark.
- **Few props.** Variants are named (`filled`, `tonal`, `text`), never free
  colours. Components take `style` only for layout (margin, flex, width).
- **Every component** reads `useTheme()` (scheme + `theme.json` overrides), has a
  48 dp minimum touch target, sets an accessibility label from its text, and
  carries a `hatchId` for point-at mode.

## Structure

| Component | Look | Tokens |
|---|---|---|
| `Screen` | Full-screen `surface`. Pads the top inset and the Hatch bar reserve at the bottom. Scrolls by default (`scroll={false}` to opt out). Side padding `lg`. | `surface`, `space.lg`, `bar.reserve` |
| `AppBar` | Top bar, `title` type, no background until content scrolls under it, then `surfaceContainer`. Back arrow when there is somewhere to go back to. At most 2 action icons. | `title`, elevation 0 to 2 |
| `Tabs` | M3 bottom navigation bar, 3 to 5 tabs, icon + label, selected pill `secondaryContainer`. Sits above the bar reserve. | `label`, `secondaryContainer`, radius `full` |
| `Stack` | Native stack. Push/pop use the platform transition. | - |
| `Sheet` | Bottom sheet, top radius `lg`, `surfaceContainerHigh`, drag handle 32 x 4 dp. Opens with `emphasizedDecelerate` over `medium`, drag release on `spatial`. | radius `lg`, elevation 3 |
| `Dialog` | Centred, radius `lg`, `surfaceContainerHigh`, `title`, `body`, buttons right-aligned (text buttons, the main one may be filled). | radius `lg`, elevation 3 |

## Content

| Component | Look | Tokens |
|---|---|---|
| `List` / `ListItem` | Rows 56 dp (one line) or 72 dp (two lines). Leading icon or avatar, `body` headline, `label` supporting text in `onSurfaceVariant`, optional trailing control. Grouped lists sit in a `surfaceContainerLow` block with radius `md`. | `body`, `label`, radius `md` |
| `Card` | `surfaceContainerLow`, radius `md`, padding `lg`, no border. Tappable cards get a ripple. Variant `filled` uses `surfaceContainerHighest`. | elevation 1, radius `md`, `space.lg` |
| `Section` | A `label` heading in `primary`, `sm` above its content, `xl` above the next section. | `label`, `space.xl` |
| `EmptyState` | Centred: 48 dp icon in `onSurfaceVariant`, `headline` title, one `body` line, optional one button. | `headline`, `body` |
| `Avatar` | Circle, 40 dp default; image, or initials in `title` on `primaryContainer`. | radius `full` |
| `Chip` | 32 dp tall, radius `sm`, `label` type. Assist (outline), filter (selected = `secondaryContainer` with check), suggestion. | radius `sm`, `label` |
| `Badge` | Small dot (6 dp) or count pill (16 dp tall) in `error` / `onError`. | radius `full` |
| `Divider` | 1 dp `outlineVariant`. Use sparingly; spacing separates better. | `outlineVariant` |

## Input

| Component | Look | Tokens |
|---|---|---|
| `Button` | 40 dp visual, 48 dp target, radius `full`, `label` type. `filled` (`primary`) for the one main action, `tonal` (`secondaryContainer`) for secondary, `text` for the rest. Optional leading icon 18 dp. Size `large`: 56 dp, `body` type, for one big action on a screen. | radius `full`, `label` |
| `FAB` | 56 dp, radius `md` (M3 FAB), `primaryContainer`. One per screen at most, bottom right, above the bar reserve. | radius `md`, elevation 2 |
| `TextField` | M3 filled field, radius `sm` top corners, `surfaceContainerHighest`, label floats. Error text in `error`. | radius `sm`, `body` |
| `NumberField` | `TextField` with a numeric keyboard and minus / plus steppers at the ends. Value in tabular figures. | as `TextField` |
| `Switch` | M3 switch, `primary` track when on. Haptic `toggle`. | `primary` |
| `Slider` | M3 slider, `primary` active track, value label on drag. | `primary` |
| `SegmentedButtons` | 2 to 5 options, 40 dp, radius `full` at the ends, selected = `secondaryContainer` with check. | radius `full` |
| `DateTime` | Opens the native Android date or time picker. The field shows the value in the phone's format. | - |
| `Search` | M3 search bar, 56 dp, radius `full`, `surfaceContainerHigh`, leading search icon. | radius `full` |

## Feedback

| Component | Look | Tokens |
|---|---|---|
| `Toast` | M3 snackbar: `inverseSurface`, `body`, radius `sm`, above the bar reserve, 4 s, optional one action in `inversePrimary`. | radius `sm`, `long` in, `short` out |
| `Progress` | Linear (4 dp, radius `full`) or circular (48 dp), `primary` on `secondaryContainer`. Indeterminate unless the app truly knows the fraction. | `primary` |
| `Skeleton` | Blocks in `surfaceContainerHighest`, radius matching the content, a slow shimmer (1.5 s loop). | `surfaceContainerHighest` |

## Motion and drawing

| Component | Look | Tokens |
|---|---|---|
| `Animated*` presets | `FadeIn`, `SlideUp` (8 dp), `ScaleIn` (0.96 to 1), `Collapse`. Fixed tokens, no custom curves, so apps feel like one family and need no custom worklets. | `motion.*` |
| `Wave` | The Hatch wave as a component: `mode` = `still`, `flow`, `listen` (takes `level` 0 to 1), `pulse`; optional `progress` 0 to 1; height prop. Same layer maths as the bar. For loading moments, celebrations and audio meters. | `wave.*` |
| Canvas helpers | `Meter` (arc gauge), `Sparkline`, `Bars`, `Ring`: Skia, `primary` / `tertiary` / `secondary` in that order for series, `outlineVariant` for tracks and grid. | colour roles |

## Hooks

`useTheme()` returns `{ colors, type, space, radius, motion, dark }`, already
merged with `theme.json`. `<ThemeProvider seed="#hex">` re-seeds the scheme for
one app (used when the person asks for one app in a specific colour).
`useHaptics()` exposes the named events from
`tokens.haptics` (`tap`, `toggle`, `done`, `error`), never raw patterns.
The rest are behaviour, not look: see `sdk/KIT.md`.

## Launcher components

| Component | Look | Tokens |
|---|---|---|
| `AppIcon` | 56 dp icon in the system shape, `small` label below, one line. Press scales to 0.96. Optional mini-app badge and notification dot. | `home.*`, `small` |
| `AppGrid` | 4 x 5 cells per page, paged horizontally, page dots below. Long-press lifts the icon (scale 1.1, elevation 3) for dragging. | `home.*` |
| `Dock` | One row, 4 slots, no labels, no panel. | `home.dockSlots` |
| `Folder` | Closed: a `surfaceContainerHigh` circle at 56 dp with 4 mini icons. Open: card radius `lg` over a 32 % scrim, 3 columns. | radius `lg` |
| `AppSheet` | Every app on Hatch's sheet (SPEC 3.5): home says what is on it, Hatch draws it. Icons 60 dp in rows of 96, 4 columns, first row 58 below the top. | |
| `Drawer` | Full-screen, `surface` at 96 %, 4 columns, letter headers in `label` `primary`. For a home that keeps a list of its own. | `label`, `primary` |
| `LetterScroller` | The A-Z scrubber on a list's right edge, `small` letters, `primary` for the active one. | `small`, `primary` |
| `WidgetSlot` | Wraps a system widget; radius `md` clip; resize handles in `primary` while editing. | radius `md` |
| `NotificationDot` | 8 dp `tertiary` dot, top right of the icon. | `home.dotSize` |
