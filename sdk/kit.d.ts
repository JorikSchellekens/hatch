// Types for @hatch/kit, the component kit compiled into Hatch (SPEC 6.3).
// Must match packages/kit/src exactly: `bun run check` compares the exported
// names, and the default apps are typechecked against this file.
// Icon names are Material Community Icons (as in react-native-paper).

declare module '@hatch/kit' {
  import type * as React from 'react';
  import type { StyleProp, TextProps as RNTextProps, TextStyle, ViewStyle } from 'react-native';
  import type * as Y from 'yjs';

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
  export type TextVariant = 'display' | 'headline' | 'title' | 'body' | 'label' | 'small';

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
      easing: Record<'standard' | 'standardDecelerate' | 'standardAccelerate' | 'emphasized' | 'emphasizedDecelerate' | 'emphasizedAccelerate', readonly [number, number, number, number]>;
      spring: Record<'spatial' | 'spatialFast' | 'effects', { mass: number; stiffness: number; damping: number }>;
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
  export function Screen(props: { children?: React.ReactNode; scroll?: boolean; padded?: boolean; top?: boolean } & Layout): React.JSX.Element;
  /** Top bar. At most 2 actions. */
  export function AppBar(props: { title: string; onBack?: () => void; actions?: { icon: string; onPress: () => void; label: string }[] }): React.JSX.Element;
  /** Bottom space the Hatch bar needs (navigation inset + 64 dp; the inset only with "bar": "hidden"). */
  export function useHatchBarInset(): number;

  // ---- content ------------------------------------------------------------

  export function Text(props: RNTextProps & { variant?: TextVariant; color?: TextColor }): React.JSX.Element;
  export function Card(props: { children?: React.ReactNode; onPress?: () => void; variant?: 'default' | 'filled' } & Layout): React.JSX.Element;
  export function List(props: { children?: React.ReactNode } & Layout): React.JSX.Element;
  export function ListItem(props: { title: string; supporting?: string; icon?: string; trailing?: React.ReactNode; onPress?: () => void }): React.JSX.Element;
  export function Section(props: { title?: string; children?: React.ReactNode } & Layout): React.JSX.Element;
  export function EmptyState(props: { icon?: string; title: string; body?: string; action?: { label: string; onPress: () => void } }): React.JSX.Element;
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
  /** The one floating main action, bottom right, kept clear of the Hatch bar. */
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
  export function Dialog(props: {
    visible: boolean;
    title: string;
    body?: string;
    confirm: { label: string; onPress: () => void };
    cancel?: { label: string; onPress: () => void };
    onDismiss: () => void;
  }): React.JSX.Element;
  /** Show by setting `message`; clear it in onDismiss. */
  export function Toast(props: {
    message: string | null;
    onDismiss: () => void;
    action?: { label: string; onPress: () => void };
    duration?: number;
  }): React.JSX.Element;
  export function useHaptics(): { tap(): void; toggle(): void; done(): void; error(): void };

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

  // ---- saved state (SPEC 6.6) ---------------------------------------------

  type SetState<T> = (next: T | ((prev: T) => T)) => void;

  /** Like useState, saved, and shared across the person's phones. Plain JSON values. */
  export function useShared<T>(key: string, initial: T): [T, SetState<T>];
  export type SharedList<T> = {
    items: T[];
    push: (...items: T[]) => void;
    insert: (index: number, ...items: T[]) => void;
    update: (index: number, item: T) => void;
    remove: (index: number, count?: number) => void;
    move: (from: number, to: number) => void;
    clear: () => void;
  };
  /** A list edited item by item; edits from several phones merge. */
  export function useSharedList<T>(key: string): SharedList<T>;
  /** Text several phones can edit at once. */
  export function useSharedText(key: string): [string, (next: string) => void];
  /** Like useState, saved on this phone only. */
  export function useStore<T>(key: string, initial: T): [T, SetState<T>];

  // Host plumbing (used by Hatch itself; mini-apps rarely need these).
  export function HatchAppProvider(props: { appId: string; children: React.ReactNode }): React.JSX.Element;
  export function HatchBarProvider(props: { hidden: boolean; children: React.ReactNode }): React.JSX.Element;
  export function useAppId(): string;
  export function appDoc(appId: string): Y.Doc;
  export function appStore(appId: string): {
    get<T>(key: string): T | undefined;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    all(): Record<string, unknown>;
    subscribe(f: () => void): () => void;
  };
  export function toBase64(u: Uint8Array): string;
  export function fromBase64(s: string): Uint8Array;

  export type { TextStyle };
}
