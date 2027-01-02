// Types for @hatch/kit, the component kit compiled into Hatch (SPEC 6.3).
// Must match packages/kit/src exactly: `bun run check` compares the exported
// names, and the default apps are typechecked against this file.
// Icon names are Material Community Icons (as in react-native-paper).

declare module '@hatch/kit' {
  import type * as React from 'react';
  import type { StyleProp, TextProps as RNTextProps, TextStyle, ViewProps, ViewStyle } from 'react-native';

  // ---- theme ------------------------------------------------------------

  export type ColorRole =
    | 'primary' | 'onPrimary' | 'primaryContainer' | 'onPrimaryContainer'
    | 'secondary' | 'onSecondary' | 'secondaryContainer' | 'onSecondaryContainer'
    | 'tertiary' | 'onTertiary' | 'tertiaryContainer' | 'onTertiaryContainer'
    | 'error' | 'onError' | 'errorContainer' | 'onErrorContainer'
    | 'surface' | 'onSurface' | 'onSurfaceVariant'
    | 'surfaceContainerLowest' | 'surfaceContainerLow' | 'surfaceContainer'
    | 'surfaceContainerHigh' | 'surfaceContainerHighest'
    | 'outline' | 'outlineVariant' | 'scrim' | 'inverseSurface' | 'inverseOnSurface' | 'inversePrimary'
    | 'attention' | 'onAttention' | 'attentionContainer' | 'onAttentionContainer';

  export type Colors = Record<ColorRole, string> & { inversePrimary: string; surfaceVariant: string };

  type TypeStyle = { fontSize: number; lineHeight: number; fontWeight: string; letterSpacing: number };
  export type TextVariant = 'hero' | 'display' | 'headline' | 'title' | 'body' | 'label' | 'small';

  export type Theme = {
    colors: Colors;
    /** Already scaled by theme.json textScale and fontFamily. */
    type: Record<TextVariant, TypeStyle & { fontFamily?: string }>;
    /** xs 4, sm 8, md 12, lg 16, xl 24, xxl 32 (times theme.json density) */
    space: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
    /** sm 8, md 16, lg 28 (times theme.json roundness), full 999 */
    radius: { sm: number; md: number; lg: number; full: number };
    motion: {
      duration: { short: number; medium: number; long: number };
      /** Android's own keyboard timing; useKeyboardRide uses it. */
      keyboard: { duration: number; show: readonly [number, number, number, number]; hide: readonly [number, number, number, number] };
      easing: Record<'standard' | 'standardDecelerate' | 'standardAccelerate' | 'emphasized' | 'emphasizedDecelerate' | 'emphasizedAccelerate', readonly [number, number, number, number]>;
      /** spatial: after a flick or for something arriving; settle: after a tap, no bounce; spatialFast: presses; effects: opacity, colour. */
      spring: Record<'spatial' | 'spatialFast' | 'effects' | 'settle', { mass: number; stiffness: number; damping: number }>;
      press: { icon: number; control: number };
    };
    dark: boolean;
  };

  export type ThemeOverrides = {
    mode?: 'auto' | 'light' | 'dark';
    seed?: string;
    colorfulness?: 'calm' | 'default' | 'vivid' | 'wild';
    roundness?: number;
    density?: 'compact' | 'default' | 'roomy';
    textScale?: number;
    fontFamily?: string;
  };

  /** Every design token (design/tokens.ts). Prefer useTheme(). */
  export const tokens: Readonly<Record<string, any>> & { seed: string; touch: { min: number } };
  export type Tokens = typeof tokens;

  /**
   * `seed` (hex) re-colours everything inside it, e.g. one app in its own
   * colour. Everything else (mode, roundness, density, text size, font) comes
   * from /sdcard/Hatch/theme.json, shared by every app and applied live.
   */
  export function ThemeProvider(props: { children: React.ReactNode; seed?: string }): React.JSX.Element;
  /** Colours and tokens, with theme.json applied. Never hard-code colours or sizes. */
  export function useTheme(): Theme;
  /** The current theme.json overrides (read-only; to change the look for every app, edit ../../theme.json). */
  export function useThemeOverrides(): ThemeOverrides;
  export function buildColors(seed: string, dark: boolean, colorfulness?: ThemeOverrides['colorfulness']): Colors;
  export function buildTheme(seed: string, dark: boolean, overrides?: ThemeOverrides): { theme: Theme; paper: unknown };
  /** The amber "needs you" colours, harmonized to `primary`. */
  export function attentionColors(primary: string, dark: boolean): Pick<Colors, 'attention' | 'onAttention' | 'attentionContainer' | 'onAttentionContainer'>;
  /** theme.json values that are allowed, clamped; the rest dropped. */
  export function validOverrides(input: unknown): ThemeOverrides;
  /** Tone 0..100 of the hue in `hex`. */
  export function toneOf(hex: string, tone: number): string;
  export function wallpaperSeed(): string;

  type Layout = { style?: StyleProp<ViewStyle> };
  type TextColor = 'onSurface' | 'onSurfaceVariant' | 'primary' | 'error';

  // ---- structure ----------------------------------------------------------

  /** Root of every screen: background, side padding, scrolling, Hatch bar space. */
  /** `top`: also pad the status bar, for a screen with no AppBar above it. */
  /** `footer`: actions pinned at the bottom, above the Hatch bar; in a group the person can only look at, a line that says so takes its place. A `FAB` anywhere inside floats above the bar and the content ends above it. */
  export function Screen(props: { children?: React.ReactNode; scroll?: boolean; padded?: boolean; top?: boolean; footer?: React.ReactNode } & Layout): React.JSX.Element;
  /** Top bar. At most 2 actions. */
  export function AppBar(props: { title: string; onBack?: () => void; actions?: { icon: string; onPress: () => void; label: string }[] }): React.JSX.Element;
  /** Bottom space the Hatch bar needs (navigation inset + 64 dp; the inset only with "bar": "hidden"). */
  export function useHatchBarInset(): number;
  /**
   * The keyboard in this window: [its height in dp from the bottom edge (0: none), an invisible
   * element to render in the same window (inside a Modal, inside it)]. `where` names you in the log.
   */
  export function useKeyboardInset(where: string, onHide?: () => void): [number, React.ReactNode];
  /** Goes to `rest` in step with the keyboard (dp from the bottom, worked out from useKeyboardInset) whenever it changes: `translateY: -ride.value`. */
  export function useKeyboardRide(rest: number): import('react-native-reanimated').SharedValue<number>;
  /** While `on`, the Hatch bar's idle pill fades away (your own search is showing); back when off or unmounted. */
  export function useHatchBarAside(on: boolean): void;

  // ---- content ------------------------------------------------------------

  export function Text(props: RNTextProps & { variant?: TextVariant; color?: TextColor }): React.JSX.Element;
  export function Card(props: { children?: React.ReactNode; onPress?: () => void; variant?: 'default' | 'filled' } & Layout): React.JSX.Element;
  export function List(props: { children?: React.ReactNode } & Layout): React.JSX.Element;
  export function ListItem(props: { title: string; supporting?: string; /** Lines `supporting` may take (2). Give an explanation room for all of it. */ lines?: number; icon?: string; trailing?: React.ReactNode; onPress?: () => void }): React.JSX.Element;
  export function Section(props: { title?: string; children?: React.ReactNode } & Layout): React.JSX.Element;
  /** With an icon: drawn as a small illustration (tinted disc, accent dots); `plain` for the bare icon. */
  /** With `icon`: a ghost of the content to come with the icon on a tile. `art`: your own drawing instead (a faded preview of the real screen). */
  export function EmptyState(props: { icon?: string; title: string; body?: string; action?: { label: string; onPress: () => void }; plain?: boolean; art?: React.ReactNode }): React.JSX.Element;
  export function Avatar(props: { label?: string; icon?: string; size?: number }): React.JSX.Element;
  export function Badge(props: { value?: number | string; visible?: boolean }): React.JSX.Element;
  export function Divider(props: Layout): React.JSX.Element;
  export function Icon(props: { name: string; size?: number; color?: TextColor }): React.JSX.Element;

  // ---- input --------------------------------------------------------------

  export function Button(props: {
    title: string;
    onPress?: () => void;
    variant?: 'filled' | 'tonal' | 'text';
    icon?: string;
    size?: 'normal' | 'large';
    disabled?: boolean;
  } & Layout): React.JSX.Element;
  /** The one floating main action, bottom right, kept clear of the Hatch bar. Slides away while the person scrolls down and while a kit Dialog is open. */
  export function FAB(props: { icon: string; label?: string; onPress: () => void; accessibilityLabel?: string }): React.JSX.Element;
  export function IconButton(props: { icon: string; onPress: () => void; accessibilityLabel: string; variant?: 'standard' | 'tonal' | 'filled' }): React.JSX.Element;
  export function TextField(props: {
    label: string;
    value: string;
    onChangeText: (s: string) => void;
    error?: string;
    multiline?: boolean;
    placeholder?: string;
    keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'email-address' | 'phone-pad';
  } & Layout): React.JSX.Element;
  /** Numbers with minus / plus steppers. `value` is null when the field is empty. */
  export function NumberField(props: {
    label: string;
    value: number | null;
    onChange: (n: number | null) => void;
    step?: number;
    min?: number;
    max?: number;
    decimals?: number;
  } & Layout): React.JSX.Element;
  export function Switch(props: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }): React.JSX.Element;
  /** Thick track in primary, pill handle, a haptic tick per `step`. */
  export function Slider(props: { value: number; onValueChange: (v: number) => void; min?: number; max?: number; step?: number } & Layout): React.JSX.Element;
  export function SegmentedButtons<T extends string>(props: {
    value: T;
    onValueChange: (v: T) => void;
    options: { value: T; label: string; icon?: string }[];
  } & Layout): React.JSX.Element;
  export function Chip(props: { label: string; selected?: boolean; icon?: string; onPress?: () => void } & Layout): React.JSX.Element;

  // ---- feedback -----------------------------------------------------------

  /** `value` 0..1 for a bar; omit it for a spinner. */
  export function Progress(props: { value?: number } & Layout): React.JSX.Element;
  /** Works inside react-native's Modal too, in front of it, and so does Toast. */
  export function Dialog(props: {
    visible: boolean;
    title: string;
    body?: string;
    confirm: { label: string; onPress: () => void };
    cancel?: { label: string; onPress: () => void };
    /** A second, quieter choice beside confirm. */
    alt?: { label: string; onPress: () => void };
    onDismiss: () => void;
  }): React.JSX.Element;
  /** Show by setting `message`; clear it in onDismiss. */
  export function Toast(props: {
    message: string | null;
    onDismiss: () => void;
    action?: { label: string; onPress: () => void };
    duration?: number;
  }): React.JSX.Element;
  /** Haptics by meaning. Apps use tap, toggle, done and error; the rest are the Hatch bar's own. */
  export type HapticName =
    | 'tap' | 'toggle' | 'done' | 'error' | 'expand' | 'talkStart' | 'talkSend' | 'needsYou'
    | 'pointEnter' | 'pointTarget' | 'undo' | 'safeMode' | 'born'
    | 'hold' | 'drop' | 'tick';
  export function useHaptics(): Record<HapticName, () => void>;
  export function playHaptic(name: HapticName): void;

  // ---- premium building blocks (miniapp-CLAUDE.md "@hatch/kit" and "Design") --

  /** Container colours: primary, secondary, tertiary, or neutral (surface greys). */
  export type Tone = 'primary' | 'secondary' | 'tertiary' | 'neutral';
  /** Top of a screen with one thing that matters most: tinted panel, small label, big value, caption, children below (a Ring, a chart, a button). */
  export function Hero(props: { label?: string; value?: string | number; unit?: string; caption?: string; icon?: string; tone?: Tone; children?: React.ReactNode } & Layout): React.JSX.Element;
  /** One number with its label ("12 days, Streak"); 2 or 3 side by side in a Grid. tone defaults to neutral. */
  export function StatCard(props: { label: string; value: string | number; unit?: string; icon?: string; caption?: string; tone?: Tone; onPress?: () => void } & Layout): React.JSX.Element;
  /** Children in equal columns (default 2), with the theme gap. */
  export function Grid(props: { columns?: number; gap?: number; children?: React.ReactNode } & Layout): React.JSX.Element;
  /** A gallery or picker tile: a picture (`image` uri) or a tinted panel with an icon, title under it. aspect = width / height, default 1. */
  export function Tile(props: { title?: string; subtitle?: string; image?: string; icon?: string; tone?: Tone; selected?: boolean; aspect?: number; onPress?: () => void; onLongPress?: () => void } & Layout): React.JSX.Element;
  /** Rounded bars over time; `highlight` (default the last) in primary with its value above, optional dashed `goal` line. */
  export function BarChart(props: { data: { label: string; value: number }[]; height?: number; highlight?: number; goal?: number; format?: (v: number) => string } & Layout): React.JSX.Element;
  /** A small trend line with a soft fill. */
  export function Sparkline(props: { data: number[]; height?: number; color?: 'primary' | 'tertiary' | 'secondary' } & Layout): React.JSX.Element;
  /** Progress ring for 0..1 with anything in the middle (a count, time left). */
  export function Ring(props: { value: number; size?: number; thickness?: number; color?: 'primary' | 'tertiary' | 'secondary'; children?: React.ReactNode } & Layout): React.JSX.Element;
  /** Makes anything a tactile control: sinks on press with a spring and plays a haptic (`tap` by default, false for none). */
  export function Press(props: { onPress?: () => void; onLongPress?: () => void; haptic?: HapticName | false; disabled?: boolean; hitSlop?: number; accessibilityLabel?: string; children?: React.ReactNode } & Layout): React.JSX.Element;
  /** Fades and lifts children in on first show; pass `index` in lists (only the first 3 stagger). */
  export function Appear(props: { index?: number; children?: React.ReactNode } & Layout): React.JSX.Element;

  // ---- motion -------------------------------------------------------------

  export type WaveProps = {
    width: number;
    height: number;
    /** Amplitude in dp (default 5). */
    amplitude?: number;
    /** Increase by one to make the wave quicken briefly. */
    kick?: number;
    /** Breathe gently (default true). */
    breathe?: boolean;
    /** Multiplies the layers' opacity (0.45 when text sits on it). */
    alpha?: number;
    style?: StyleProp<ViewStyle>;
  };
  /** The Hatch wave: three layered sine strokes in the theme colours. */
  export function Wave(props: WaveProps): React.JSX.Element;
  /** The Hatch mark: three short still waves (the idle bar's mark). Static, cheap. */
  export function WaveMark(props: { width: number; height: number; /** Every stroke in one colour. */ color?: string; style?: StyleProp<ViewStyle> }): React.JSX.Element;

  // ---- data (SPEC 6.6): records in the personal scope or a group ----------
  // Personal scope: this app's records, synced to the owner's other devices.
  // A group: records shared with its members (one app can have many groups).
  // Every record merges on its own: last writer wins per record, so keep
  // records small (one message, one item, one vote) instead of one big list.

  type Db = import('hatch').Db;
  type DataRecord<T = Record<string, unknown>> = import('hatch').DataRecord<T>;
  type PageOpts = import('hatch').PageOpts;
  type Totals = import('hatch').Totals;
  type TotalsOpts = import('hatch').TotalsOpts;
  type GroupInfo = import('hatch').GroupInfo;
  type HatchGroups = import('hatch').HatchGroups;
  type OpenTarget = import('hatch').OpenTarget;

  /** Where a hook reads: the personal scope (default) or a group. `group: null` (none picked yet) stays empty. */
  export type ScopeOpts = { group?: string | null; app?: string };

  /** This app's data: useData() is the personal scope, useData(groupId) a group. add / put / update / del / get / page / totals / files. */
  export function useData(scope?: string | { app: string } | null): Db;
  export type ListState<T> = { items: DataRecord<T>[]; ready: boolean; error: string | null; hasMore: boolean };
  /**
   * A live, cached page of a collection: newest first by default, `limit` at a
   * time (50). loadMore() adds the next page. Your writes show at once; other
   * devices' writes arrive by themselves. Never loads a whole collection.
   */
  export function useList<T = Record<string, unknown>>(collection: string, opts?: PageOpts & ScopeOpts): ListState<T> & { loadMore(): Promise<void>; refresh(): Promise<void> };
  /** One record, live. `record` is null while loading and when there is none (`ready` tells which). */
  export function useRecord<T = Record<string, unknown>>(collection: string, id: string | null, opts?: ScopeOpts): { record: DataRecord<T> | null; ready: boolean };
  /** Count and sums of a collection's number fields: a stored total, or a time window (`since`). */
  export function useTotals(collection: string, opts?: TotalsOpts & ScopeOpts): Totals & { ready: boolean };
  /** This app's groups, live (last: those with `removed`, to read only), plus create / invite / join / leave / remove / rename / members. */
  export function useGroups(): HatchGroups & { groups: GroupInfo[]; ready: boolean; error: string | null };
  /** One group, live, with a status line ("3 here now"). */
  export function useGroup(groupId: string | null): { info: GroupInfo | null; status: string };
  /** What Hatch opened this app for (an invite joined, a notification tap, a share), or null. */
  export function useOpenTarget(): OpenTarget | null;
  /** A time-ordered record id (16 characters). */
  export function newId(now?: number): string;
  /** An app's data outside components (actions, workers of the screen). */
  export function data(appId: string, scope?: string | { app: string } | null): Db;
  export function groups(appId: string): HatchGroups;

  // ---- rules (SPEC 6.9): hatch.automations as hooks ----
  type RuleTrigger = import('hatch').RuleTrigger;
  type RuleInfo = import('hatch').RuleInfo;
  /** Calls `fn` on a live trigger while the component is shown: useTrigger({ type: 'charging', on: true }, () => ...). */
  export function useTrigger(trigger: RuleTrigger, fn: (event: Record<string, string>) => void): void;
  /** This app's rules (or every app's with `all`, which asks once), fresh after each run. */
  export function useRules(opts?: { all?: boolean }): { rules: RuleInfo[]; ready: boolean; error: string | null; reload(): void };

  // ---- what only the owner can switch on: never render nothing ----
  /** Android settings a card or rule can need (as hatch.automations.needs()). */
  export type AccessKind = import('hatch').RuleNeed;
  /**
   * Shows `children` when the phone allows `kind`; otherwise one calm row,
   * "Allow notification access to show WhatsApp messages here", with Allow
   * (opens the Android switch; the row goes once it is on). Wrap any card that
   * reads another app's notifications, usage, location or the calendar.
   */
  export function NeedsAccess(props: { kind: AccessKind; what?: string; children?: React.ReactNode; compact?: boolean }): React.JSX.Element;
  /** Whether the phone allows `kind` now (checked again when Hatch comes back), and a way to ask. */
  export function useAccess(kind: AccessKind): { allowed: boolean; allow(): void };
  /** The row's line: "Allow usage access to show your screen time here". */
  export function accessLine(kind: AccessKind, what?: string): string;

  // ---- groups: drawing invites ----
  /** The status line for a group ("3 here now"). */
  export function groupStatus(info: GroupInfo | null, now?: number): string;
  /** An invite link as a QR code (from groups.invite()). */
  export function InviteQr(props: { qr: { path: string; size: number }; size?: number; color?: string; background?: string }): React.JSX.Element;
  /** The link as a QR code path (InviteQr draws it). */
  export function qrPath(text: string): { path: string; size: number };
  /**
   * "Add someone" and who is here: a link or a code with what the new person can do, everyone and
   * what each can do, and for who made the group changing or removing them. For someone who can
   * only look it says "Who's here". Every app with a group needs it, on the group's screen.
   */
  export function InviteButton(props: { groupId: string | null; variant?: 'filled' | 'tonal' | 'text'; title?: string }): React.JSX.Element;
  /** A name field and Start: makes a group of this app. */
  export function GroupStart(props: { title?: string; body?: string; placeholder?: string; onStarted?: (g: GroupInfo) => void }): React.JSX.Element;
  /**
   * This app's groups as a whole screen (`name` on its app bar): a list to pick
   * from and Start another (`title`, `body`, `placeholder` for the first one).
   * With one open, `children(group, back)` draws the screen (with
   * <AppBar onBack={back} />). Opens the group an invite or a notification named.
   * Android Back from a group goes back to the list.
   */
  export function GroupSwitch(props: { name: string; title: string; body?: string; placeholder?: string; children: (group: GroupInfo, back: () => void) => React.ReactNode }): React.JSX.Element;
  /**
   * Android Back (gesture or button) runs `onBack` instead of leaving the app:
   * for a screen inside the app (a detail, an editor) put the same function as
   * its <AppBar onBack>. Pass null when there is nothing to go back to. Only the
   * app in front gets it, and an open kit dialog closes first.
   */
  export function useBack(onBack: (() => void) | null | undefined): void;

  // Host plumbing (used by Hatch itself; mini-apps rarely need these).
  export function HatchAppProvider(props: { appId: string; children: React.ReactNode }): React.JSX.Element;
  export function HatchBarProvider(props: { hidden: boolean; room?: number; children: React.ReactNode }): React.JSX.Element;
  export function useAppId(): string;
  /** Hatch's settings: the owner's devices that share their personal records (Hatch's own screens only). */
  export function DevicesSection(): React.JSX.Element;
  /** Hatch's own home settings: the server that helps groups and shared apps, links waiting for an answer, a connection report. */
  export function ConnectionSection(): React.JSX.Element;
  /** Hatch's settings: backup and restore (Hatch's own screens only). */
  export function BackupSection(): React.JSX.Element | null;
  /** "Restore from a backup" and everything behind it (Hatch's own screens only). Nothing where it cannot work. `first`: the first screen. */
  export function RestoreButton(props: { title?: string; first?: boolean }): React.JSX.Element | null;
  export function toBase64(u: Uint8Array): string;
  export function fromBase64(s: string): Uint8Array;

  // ---- launcher components (KIT.md "Launcher components") ---------------
  // Used by the home app; any app may use them. Rect and Point are dp,
  // window coordinates.

  export type Point = { x: number; y: number };
  type Rect = { x: number; y: number; width: number; height: number };

  /** Anything that sits in a grid cell, the dock, a folder or the drawer. */
  export type LauncherItem =
    | { type: 'app'; key: string; package: string; activity?: string; user?: number; label: string; suspended?: boolean; work?: boolean; /** An app copy changed with Hatch: shows the Hatch dot. */ edited?: boolean; /** An app copy: the original it stands in for (its ring and status follow the original). */ copyOf?: string }
    | { type: 'mini'; key: string; id: string; label: string; color?: string | null; ready?: boolean; /** Changes when the generated icon would (app.json, icon.svg, ui.json icons). */ iconStamp?: string }
    | { type: 'shortcut'; key: string; package: string; shortcutId: string; user?: number; label: string; icon?: string | null };

  export type IconLook = {
    /** dp, default 56. */
    size?: number;
    /** Android app icon shape: "system", "circle", "squircle", "rounded", "square", "teardrop", "corners:tl,tr,br,bl". */
    shape?: string;
    /** Themed (monochrome) icons in primaryContainer colours. */
    themed?: boolean;
    /** Icon pack package. */
    pack?: string | null;
  };

  /** Touch callbacks for AppGrid, Dock, Folder and Drawer items. Long-press then move = drag. */
  export type ItemHandlers<T> = {
    onPress?: (item: T, rect: Rect) => void;
    onLongPress?: (item: T, rect: Rect) => void;
    onDragStart?: (item: T, at: Point, rect: Rect) => void;
    onDragMove?: (item: T, at: Point) => void;
    onDragEnd?: (item: T, at: Point) => void;
    onDragCancel?: (item: T) => void;
    /** Vertical swipe that started on an item (swipe up opens the drawer). */
    onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void;
  };

  export type AppIconProps = {
    item: LauncherItem;
    look?: IconLook;
    label?: boolean;
    /** Default: useWallpaperInk(). */
    labelColor?: string;
    /** Lines the name may take (default 1). */
    labelLines?: 1 | 2;
    /** dp between icon and name, and the name's width. */
    labelGap?: number;
    labelWidth?: number;
    dot?: number;
    showDotCount?: boolean;
    badge?: boolean;
    pressed?: boolean;
    lifted?: boolean;
    /** Home waits for this icon's image before its first frame (default true; turn off for hidden lists). */
    holdsFirstFrame?: boolean;
    onPress?: (rect: Rect) => void;
    onLongPress?: (rect: Rect) => void;
    style?: ViewStyle;
  };
  /** 56 dp icon in the system shape, one-line label, dot, mini-app badge. */
  export function AppIcon(props: AppIconProps): React.JSX.Element;
  /** Ink for text and marks drawn straight on the wallpaper: white, or dark on a pale wallpaper. Live. */
  export function useWallpaperInk(part?: Rect): { dark: boolean; color: string; text: import('react-native').TextStyle };

  // ---- "being made" (driven by the Hatch bar; AppIcon draws it) --------
  export type MakingState = 'making' | 'ready' | null;
  export type IconRect = { x: number; y: number; width: number; height: number };
  /** 'making': a ring of turning dots around the mini-app's icon; 'ready': it closes and fades. */
  export function setMaking(id: string, state: MakingState): void;
  export function getMaking(id: string): MakingState;
  export function useMaking(id: string | null | undefined): MakingState;
  /** The icon grows out of the bar's landed drop. */
  export function markBorn(id: string): void;
  export function useBorn(id: string | null | undefined): number;
  /** Where a mini-app's icon sits on screen (window coordinates), while shown. */
  export function registerIconRect(id: string, rect: IconRect | null): void;
  export function iconRect(id: string): IconRect | null;
  export function onIconRect(id: string, fn: (rect: IconRect | null) => void): () => void;

  // ---- working away: an app being changed, ready, or needing you ---------
  // Hatch keeps this (it survives restarts) and AppIcon draws it from
  // home/ui.json "status". Home code may draw its own from these hooks.
  export type AppStatusState = 'working' | 'ready' | 'needs';
  export type AppStatusItem = {
    appId: string;
    name: string;
    state: AppStatusState;
    /** A new app being made. */
    isNew: boolean;
    /** For needs: what happened. */
    why: 'failed' | 'interrupted' | 'signin' | 'limit' | null;
    /** A new app that never worked: there is no icon for it. */
    removed: boolean;
    /** What the person asked for. */
    text: string;
    t: number;
    /** Work nobody asked for (the after-update fix): quiet, never in the bar's line. */
    unasked?: boolean;
    /** An Android app's first copy failed: no copy to open, so its line offers Try again. */
    retry?: boolean;
  };
  export type AppStatusLook = { working: 'ring' | 'none'; ready: 'dot' | 'ring' | 'none'; bar: boolean; notify: boolean };
  export const APP_STATUS_LOOK: AppStatusLook;
  /** Host only (the Hatch bar keeps it up to date). */
  export function setAppStatus(items: AppStatusItem[], look?: AppStatusLook): void;
  /** Host only: called when an icon opens an app with a ready or needs mark. */
  export function setStatusOpened(fn: ((id: string) => void) | null): void;
  /** An icon opened the app behind this status id (launchItem does it): its ready or needs mark goes. */
  export function statusOpened(id: string | null): void;
  /** One app's state (working, ready until opened or 12 hours, needs you until opened), or null. */
  export function useAppStatus(id: string | null | undefined): AppStatusItem | null;
  export function useAppStatuses(): { items: AppStatusItem[]; look: AppStatusLook };
  export function getAppStatus(id: string): AppStatusItem | null;
  /** The most pressing app (needs you, ready, working; newest first; unasked work skipped) and how many others. */
  export function statusSummary(
    items: AppStatusItem[],
    skip?: (e: AppStatusItem) => boolean
  ): { top: AppStatusItem; others: number; working: number } | null;
  /** The status id an icon shows: a mini-app's id, or "android:<original package>" for an Android app (its copy too). */
  export function statusIdOf(item: { type: string; id?: string; package?: string; copyOf?: string }): string | null;
  /** Asks every icon on screen to measure itself again (after scrolling). */
  export function requestRemeasure(): void;

  /** A cell's touch owner: tap, long-press, drag and swipe. */
  export function ItemCell<T>(props: {
    item: T;
    handlers: ItemHandlers<T>;
    children: (state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
    style?: ViewStyle | ViewStyle[];
    onLifted?: (lifted: boolean) => void;
  }): React.JSX.Element;

  export type GridEntry = { key: string; x: number; y: number; w?: number; h?: number };
  export type AppGridHandle = {
    goTo(page: number, animated?: boolean): void;
    /** Cell under a window point, or null outside the grid. */
    cellAt(at: Point): { page: number; x: number; y: number } | null;
    /** The middle of a cell on the screen. */
    middleOf(cell: { x: number; y: number }): Point;
    page(): number;
  };
  export type AppGridProps<T extends GridEntry> = {
    pages: T[][];
    columns?: number;
    rows?: number;
    renderItem: (item: T, cell: { width: number; height: number }, state: { pressed: boolean; lifted: boolean; into?: boolean }) => React.ReactNode;
    handlers?: ItemHandlers<T>;
    header?: React.ReactNode;
    headerHeight?: number;
    scrollEnabled?: boolean;
    onPageChange?: (page: number) => void;
    /** 0..1 across pages: pass to hatch.launcher.wallpaper.setOffsets. */
    onScrollProgress?: (x: number, pages: number) => void;
    onEmptyLongPress?: (at: Point) => void;
    onEmptyDoubleTap?: () => void;
    onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void;
    draggingKey?: string | null;
    /** The icon another one is held over. */
    intoKey?: string | null;
    /** dp free at both sides, and the height of a row: rows then stand at the bottom, near the thumb. */
    side?: number;
    rowHeight?: number;
    showDots?: boolean;
    style?: ViewStyle;
  };
  /** Pages of a columns x rows grid with page dots. */
  export function AppGrid<T extends GridEntry>(props: AppGridProps<T> & { ref?: React.Ref<AppGridHandle> }): React.ReactElement;

  /** One row of favourites, no labels. */
  export function Dock<T extends { key: string }>(props: {
    items: T[];
    slots?: number;
    renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
    handlers?: ItemHandlers<T>;
    background?: boolean;
    style?: ViewStyle;
    onLayoutRect?: (r: Rect) => void;
  }): React.JSX.Element;

  /** Closed folder: a circle with up to 4 previews. */
  export function FolderIcon(props: { items: LauncherItem[]; name: string; look?: IconLook; label?: boolean; labelLines?: 1 | 2; labelGap?: number; labelWidth?: number; /** See-through, as the glass it opens into. */ clear?: boolean; dot?: number; pressed?: boolean }): React.JSX.Element;
  /** Open folder card, grows from `from`. */
  export function Folder<T extends LauncherItem>(props: {
    open: boolean;
    name: string;
    items: T[];
    from?: Rect | null;
    onClose: () => void;
    onRename?: (name: string) => void;
    renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
    handlers?: ItemHandlers<T>;
    columns?: number;
  }): React.JSX.Element;

  export type DrawerProps<T extends LauncherItem> = {
    items: T[];
    query?: string;
    columns?: number;
    renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
    handlers?: ItemHandlers<T>;
    footer?: React.ReactNode;
    header?: React.ReactNode;
    emptyText?: string;
    bottomInset?: number;
    onPullDown?: (phase: 'move' | 'end', dy: number, vy: number) => void;
  };
  /** A-Z app list with letter headers and a fast scroller. Filters by `query`. */
  export function Drawer<T extends LauncherItem>(props: DrawerProps<T>): React.JSX.Element;
  /** The A-Z letter scrubber for a list's right edge: calls onLetter as the finger moves over it. */
  /** A-Z strip over the right edge of a long list (24 dp wide, drawn after the list). `top`: dp to keep clear above. */
  export function LetterScroller(props: { letters: string[]; onLetter: (letter: string) => void; top?: number; bottomInset: number }): React.JSX.Element;
  /** Name contains, initials, or letters in order. */
  export function matchesQuery(label: string, query: string): boolean;
  /**
   * Vertical swipes from anywhere inside a View: spread the result on it. Gaps,
   * the dock, buttons and icons not in a long-press all count. dy is dp from
   * the start (negative = up), vy dp/s over the last 80 ms.
   */
  export function useSwipeArea(onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void): ViewProps;
  export type AppSheetWish = { verb: string; title: string; detail: string };
  export type AppSheetProps<T extends LauncherItem = LauncherItem> = {
    /** Every app, in the order of the list. */
    items: readonly T[];
    /** Icons in a row, default 4. */
    columns?: number;
    /** dp, for the height of a row. Draw the same size in `renderItem`. */
    iconSize?: number;
    /** One app: its icon and name. Keep the function the same between renders (useCallback). */
    renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
    handlers: ItemHandlers<T>;
    /** What the letters along the right edge go by; default the first letter. Null: no letters. */
    letterOf?: ((item: T) => string) | null;
    /** Keys that stand ready above the keyboard before typing, after the most used ones. */
    suggested?: readonly string[];
    /** What "Yours" leaves in the list; default the apps made with Hatch. */
    yours?: (item: T) => boolean;
    /** Words this home gives a meaning of its own: what the button and its row say. Null: Hatch decides. */
    wish?: (text: string) => AppSheetWish | null;
    /** Whether it stands on home, and putting it there: with both, a thing's own page offers "Add to home". */
    isOnHome?: (item: T) => boolean;
    onAddToHome?: (item: T) => void;
    /** A swipe down on home. */
    onSwipeDown?: () => void;
  };
  /** Puts home's apps on Hatch's sheet (swipe up, or type). Home says what is on it; Hatch owns the sheet, the field and Enter. */
  export function AppSheet<T extends LauncherItem>(props: AppSheetProps<T>): null;
  // ---- what lies over home for a moment ----------------------------------
  // Hatch draws it in its glass. One press: ItemCell's onLongPress lifts the icon and opens the menu, moving on drags it.
  /** Something taken from home: its middle on the screen, its size, and how it looks without its name. */
  export type HeldThing = Point & { key: string; size: number; width?: number; height?: number; draw: () => React.ReactNode };
  export type OverRow = { icon: string; label: string; onPress: () => void; /** It takes something away. */ remove?: boolean; off?: boolean; detail?: string; /** A picture in the icon's place. */ image?: string | null };
  /** Where a held icon goes. `scale`: 1 as on home, smaller into a folder. */
  export type Landing = Point & { scale: number };
  export const homeOver: {
    lift(thing: HeldThing): void;
    drag(): void;
    /** Over another icon, about to become a folder. */
    small(small: boolean): void;
    /** The middle of what is held, for a finger at `at`. */
    middle(at: Point): Point;
    land(to: Landing, done?: () => void): void;
    vanish(): void;
    lifted(): string | null;
    /** What was just done, said where the field is, with Undo. `name`: what it is about, when the text begins with it. */
    note(text: string, undo?: () => void, name?: string): void;
    hush(): void;
    /** A removed app made with Hatch comes back. */
    bringBack(id: string, name: string): void;
    /** Asks for a name in the field. */
    askName(q: { title: string; name: string; onName: (name: string) => void }): void;
  };
  /** The menu at the middle of an icon. Render it while it is open; it draws nothing where it stands. */
  export function HomeMenu(props: Point & { title: string; rows: OverRow[]; onClose: () => void }): null;
  /** An open folder, growing from its icon's middle. */
  export function HomeFolder<T extends { key: string; label: string }>(props: Point & {
    id: string;
    name: string;
    items: readonly T[];
    size: number;
    draw: (item: T) => React.ReactNode;
    onPress: (item: T) => void;
    onHold: (item: T, at: Point) => void;
    onDragStart: (item: T, at: Point) => void;
    onDragMove: (item: T, at: Point) => void;
    onDragEnd: (item: T, at: Point) => void;
    onDragCancel: (item: T) => void;
    onClose: () => void;
    onRename?: () => void;
  }): null;
  /** Around everything whose icons can be dragged: the finger is followed without waiting for JS. */
  export function HoldDrag(props: { children: React.ReactNode; style?: ViewStyle }): React.JSX.Element;
  /** What Hatch's settings can change on home; home keeps it in layout.json. */
  export type HomeLookProps = {
    values: { iconSize: number; names: boolean; columns: number; rows: number; shape: string; themedIcons: boolean; iconPack: string | null; date: boolean; nextEvent: boolean; addNewApps: boolean };
    onChange: (part: Partial<HomeLookProps['values']>) => void;
    /** Apps left out of the list. */
    hidden: readonly { key: string; label: string }[];
    onShow: (key: string) => void;
    onWidgets: () => void;
  };
  /** Render it once in home; it draws nothing. */
  export function HomeLook(props: HomeLookProps): null;
  /** Opens the settings of home and Hatch. */
  export const homeLook: { open(): void };

  /** Open the app list, close it, ask whether it is up. */
  export const appSheet: { open(): void; close(): void; isOpen(): boolean };
  /** The row under home search results: "Ask: <query>" for questions and automations, else "Make: <query>". */
  export type SearchSuggestion = { kind: 'ask' | 'make'; label: string };
  export function searchSuggestion(query: string): SearchSuggestion;

  /** A live Android widget (by id) with resize handles while editing. */
  export function WidgetSlot(props: {
    widgetId: number;
    width: number;
    height: number;
    editing?: boolean;
    onResize?: (size: { width: number; height: number }, phase: 'move' | 'end') => void;
    onDone?: () => void;
    style?: ViewStyle;
  }): React.JSX.Element;
  /** Android 12+ widget preview for the picker. */
  export function WidgetPreview(props: { provider: string; user?: number; style?: ViewStyle }): React.JSX.Element | null;

  /** 8 dp tertiary dot (or a count). Renders nothing for 0. */
  export function NotificationDot(props: { count?: number; showCount?: boolean; style?: ViewStyle }): React.JSX.Element | null;

  /** Opens an item, growing it from `rect`. */
  export function launchItem(item: LauncherItem, rect?: Rect | null): boolean;
  /** Key into notification counts for an app item. */
  export function dotKey(item: LauncherItem): string | null;
  export function useIconUri(item: LauncherItem, look?: IconLook): string | null;
  /** Installed Android apps, live. Starts from last run's list when there is one; null while loading. */
  export function useInstalledApps(): import('hatch').InstalledApp[] | null;
  /** Calls cb once every on-screen icon that holds the first frame has drawn its image. Returns cancel. */
  export function whenIconsSettled(cb: () => void): () => void;
  /** Icons on screen still loading. */
  export function iconsPending(): number;
  /** Milliseconds since the Hatch process started, or null on older builds. */
  export function sinceProcessStartMs(): number | null;
  /** Small start-up cache: synchronous get of last run's value, batched async set. Values are JSON. */
  export const bootCache: { get<T>(key: string): T | null; set(key: string, value: unknown): void };
  /** Notification counts by package. Empty without notification access. */
  export function useNotificationCounts(): Record<string, number>;

  export type { TextStyle };
}
