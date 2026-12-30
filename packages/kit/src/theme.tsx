import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, PaperProvider, type MD3Theme } from 'react-native-paper';
import { requireOptionalNativeModule } from 'expo';
import {
  argbFromHex,
  Blend,
  hexFromArgb,
  Hct,
  MaterialDynamicColors,
  SchemeExpressive,
  SchemeNeutral,
  SchemeTonalSpot,
  SchemeVibrant,
  TonalPalette,
} from '@material/material-color-utilities';
import { tokens, type ColorRole, type ThemeOverrides } from './tokens';

type Runtime = {
  materialYouColors(): Record<string, string> | null;
  /** Contents of /sdcard/Hatch/theme.json, or null. */
  readTheme?(): string | null;
  /** Starts the file watch that sends onThemeChanged. */
  watchTheme?(): void;
  addListener?(event: 'onThemeChanged', fn: () => void): { remove(): void };
};
const runtime = requireOptionalNativeModule<Runtime>('HatchRuntime');

// ---- theme.json (DESIGN 10) ----------------------------------------------

const ENUMS = {
  mode: ['auto', 'light', 'dark'],
  colorfulness: ['calm', 'default', 'vivid', 'wild'],
  density: ['compact', 'default', 'roomy'],
} as const;

/** Keeps only the overrides DESIGN.md 10 allows, clamped (same rules as hatchd/src/theme.mjs). */
export function validOverrides(input: unknown): ThemeOverrides {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, allowed] of Object.entries(ENUMS)) if ((allowed as readonly unknown[]).includes(o[k])) out[k] = o[k];
  const clamp = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
  const r = clamp(o.roundness, 0, 2);
  if (r !== undefined) out.roundness = r;
  const ts = clamp(o.textScale, 0.85, 1.3);
  if (ts !== undefined) out.textScale = ts;
  if (typeof o.seed === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.seed)) out.seed = o.seed;
  if (typeof o.fontFamily === 'string' && /^[\w -]{1,40}$/.test(o.fontFamily)) out.fontFamily = o.fontFamily;
  return out as ThemeOverrides;
}

let overrides: ThemeOverrides = {};
let overridesKey = '{}';
const themeListeners = new Set<() => void>();
let watching = false;

function loadOverrides() {
  let next: ThemeOverrides = {};
  try {
    const text = runtime?.readTheme?.();
    if (text) next = validOverrides(JSON.parse(text));
  } catch {
    // A half-written or hand-broken theme.json keeps the last good look.
    return;
  }
  const key = JSON.stringify(next);
  if (key === overridesKey) return;
  overrides = next;
  overridesKey = key;
  themeListeners.forEach((l) => l());
}

function startWatching() {
  if (watching) return;
  watching = true;
  loadOverrides();
  try {
    runtime?.addListener?.('onThemeChanged', loadOverrides);
    runtime?.watchTheme?.();
  } catch {
    // Older shells without the theme watch: theme.json is read once.
  }
}

/** For tests and the host: set the overrides directly (as if theme.json changed). */
export function __setThemeOverrides(o: ThemeOverrides) {
  overrides = validOverrides(o);
  overridesKey = JSON.stringify(overrides);
  themeListeners.forEach((l) => l());
}

/** The live theme.json overrides; every open app re-renders when the file changes. */
export function useThemeOverrides(): ThemeOverrides {
  useEffect(startWatching, []);
  return useSyncExternalStore(
    (l) => {
      themeListeners.add(l);
      return () => themeListeners.delete(l);
    },
    () => overrides
  );
}

const ROLES: Exclude<ColorRole, 'attention' | 'onAttention' | 'attentionContainer' | 'onAttentionContainer'>[] = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer',
  'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer',
  'error', 'onError', 'errorContainer', 'onErrorContainer',
  'surface', 'onSurface', 'onSurfaceVariant',
  'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer',
  'surfaceContainerHigh', 'surfaceContainerHighest',
  'outline', 'outlineVariant', 'scrim', 'inverseSurface', 'inverseOnSurface',
];

export type Colors = Record<ColorRole, string> & { inversePrimary: string; surfaceVariant: string };

/**
 * The wallpaper seed. Android 12+ derives its system palette from a seed with
 * the TonalSpot variant; we take accent1 tone 40 (shade 600) as our seed and
 * regenerate the full M3 role set with the same variant, which keeps the
 * wallpaper hue and also gives us the surfaceContainer roles the system
 * palette does not expose directly.
 */
export function wallpaperSeed(): string {
  try {
    const p = runtime?.materialYouColors();
    if (p && p.accent1_600) return p.accent1_600;
  } catch {
    // fall through to the token seed
  }
  return tokens.seed;
}

const SCHEMES = { calm: SchemeNeutral, default: SchemeTonalSpot, vivid: SchemeVibrant, wild: SchemeExpressive } as const;

/**
 * The amber "Needs you" family (DESIGN 1): attention.seed harmonized toward
 * the current primary, as M3 tones (40/100/95/10 light, 80/20/20/90 dark: quieter containers than M3's,
 * the words carry the state).
 */
export function attentionColors(primary: string, dark: boolean) {
  try {
    const p = TonalPalette.fromInt(Blend.harmonize(argbFromHex(tokens.attention.seed), argbFromHex(primary)));
    const tone = (n: number) => hexFromArgb(p.tone(n));
    return dark
      ? { attention: tone(80), onAttention: tone(20), attentionContainer: tone(20), onAttentionContainer: tone(90) }
      : { attention: tone(40), onAttention: tone(100), attentionContainer: tone(95), onAttentionContainer: tone(10) };
  } catch {
    return dark ? tokens.attention.dark : tokens.attention.light;
  }
}

const CRISP_LIGHT = {
  surface: '#F7F7F5',
  onSurface: '#0B0B0D',
  onSurfaceVariant: '#64646C',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#FFFFFF',
  surfaceContainer: '#F1F1EE',
  surfaceContainerHigh: '#E9E9E5',
  surfaceContainerHighest: '#E0E0DB',
  surfaceVariant: '#E9E9E5',
  outline: '#85858E',
  outlineVariant: '#E5E5E0',
  inverseSurface: '#141417',
  inverseOnSurface: '#F5F5F7',
};

const CRISP_DARK = {
  surface: '#09090B',
  onSurface: '#F5F5F7',
  onSurfaceVariant: '#8E8E98',
  surfaceContainerLowest: '#050507',
  surfaceContainerLow: '#111114',
  surfaceContainer: '#16161B',
  surfaceContainerHigh: '#1E1E24',
  surfaceContainerHighest: '#272730',
  surfaceVariant: '#1E1E24',
  errorContainer: '#46161A',
  onErrorContainer: '#FFB4AB',
  outline: '#74747F',
  outlineVariant: '#23232A',
  inverseSurface: '#F5F5F7',
  inverseOnSurface: '#0B0B0D',
};

export function buildColors(seed: string, dark: boolean, colorfulness: ThemeOverrides['colorfulness'] = 'default'): Colors {
  const Scheme = SCHEMES[colorfulness ?? 'default'] ?? SchemeTonalSpot;
  const scheme = new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0);
  const out: Record<string, string> = {};
  const mdc = MaterialDynamicColors as unknown as Record<string, { getArgb(s: unknown): number }>;
  for (const role of ROLES) out[role] = hexFromArgb(mdc[role].getArgb(scheme));
  out.inversePrimary = hexFromArgb(mdc.inversePrimary.getArgb(scheme));
  out.surfaceVariant = hexFromArgb(mdc.surfaceVariant.getArgb(scheme));
  // Keep crisp neutral surfaces and ink instead of Material You pastel mud (unless colorfulness is 'wild').
  if (colorfulness !== 'wild') {
    Object.assign(out, dark ? CRISP_DARK : CRISP_LIGHT);
  }
  Object.assign(out, attentionColors(out.primary, dark));
  return out as Colors;
}

const DENSITY = { compact: 0.75, default: 1, roomy: 1.25 } as const;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Every token a component reads, with theme.json applied (DESIGN 10). Colours are separate. */
export function scaledTokens(o: ThemeOverrides) {
  const round = o.roundness ?? 1;
  const dens = DENSITY[o.density ?? 'default'] ?? 1;
  const ts = o.textScale ?? 1;
  const radius = {
    sm: Math.round(tokens.radius.sm * round),
    md: Math.round(tokens.radius.md * round),
    lg: Math.round(tokens.radius.lg * round),
    full: tokens.radius.full,
  };
  const space = Object.fromEntries(Object.entries(tokens.space).map(([k, v]) => [k, Math.round(v * dens)])) as Mutable<typeof tokens.space>;
  const type = Object.fromEntries(
    Object.entries(tokens.type).map(([k, v]) => [
      k,
      {
        ...v,
        fontSize: Math.round(v.fontSize * ts * 2) / 2,
        lineHeight: Math.round(v.lineHeight * ts),
        ...(o.fontFamily ? { fontFamily: o.fontFamily } : null),
      },
    ])
  ) as unknown as Mutable<typeof tokens.type> & Record<string, { fontFamily?: string }>;
  return { radius, space, type, roundness: round };
}

/** Tone `tone` of the hue in `hex`, for mini-app icons (DESIGN section 8). */
export function toneOf(hex: string, tone: number): string {
  const h = Hct.fromInt(argbFromHex(hex));
  return hexFromArgb(Hct.from(h.hue, Math.min(h.chroma, 48), tone).toInt());
}

function paperTheme(c: Colors, dark: boolean, roundness = 1): MD3Theme {
  const base = dark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    dark,
    roundness: 4 * roundness,
    colors: {
      ...base.colors,
      primary: c.primary, onPrimary: c.onPrimary,
      primaryContainer: c.primaryContainer, onPrimaryContainer: c.onPrimaryContainer,
      secondary: c.secondary, onSecondary: c.onSecondary,
      secondaryContainer: c.secondaryContainer, onSecondaryContainer: c.onSecondaryContainer,
      tertiary: c.tertiary, onTertiary: c.onTertiary,
      tertiaryContainer: c.tertiaryContainer, onTertiaryContainer: c.onTertiaryContainer,
      error: c.error, onError: c.onError, errorContainer: c.errorContainer, onErrorContainer: c.onErrorContainer,
      background: c.surface, onBackground: c.onSurface,
      surface: c.surface, onSurface: c.onSurface,
      surfaceVariant: c.surfaceContainerHighest, onSurfaceVariant: c.onSurfaceVariant,
      outline: c.outline, outlineVariant: c.outlineVariant,
      inverseSurface: c.inverseSurface, inverseOnSurface: c.inverseOnSurface, inversePrimary: c.inversePrimary,
      scrim: c.scrim, shadow: '#000000',
      elevation: {
        level0: 'transparent',
        level1: c.surfaceContainerLow,
        level2: c.surfaceContainer,
        level3: c.surfaceContainerHigh,
        level4: c.surfaceContainerHigh,
        level5: c.surfaceContainerHighest,
      },
    },
  };
}

export type Theme = {
  colors: Colors;
  type: Mutable<typeof tokens.type>;
  space: Mutable<typeof tokens.space>;
  radius: { sm: number; md: number; lg: number; full: number };
  motion: typeof tokens.motion;
  dark: boolean;
};

const ThemeContext = createContext<Theme | null>(null);

/** Builds the whole theme: colours from the seed, tokens with theme.json applied. */
export function buildTheme(seed: string, dark: boolean, o: ThemeOverrides = {}): { theme: Theme; paper: MD3Theme } {
  const colors = buildColors(seed, dark, o.colorfulness);
  const t = scaledTokens(o);
  return {
    theme: { colors, type: t.type, space: t.space, radius: t.radius, motion: tokens.motion, dark },
    paper: paperTheme(colors, dark, t.roundness),
  };
}

const NO_OVERRIDES: ThemeOverrides = {};

/**
 * Colours and tokens for everything inside. Order of precedence for the seed:
 * the `seed` prop (one app in its own colour), then theme.json `seed`, then the
 * wallpaper. theme.json is watched: every open app restyles when it changes.
 * `fixed`: Hatch's protected screens (the rescue, SPEC 3.3) ignore theme.json
 * and the wallpaper and always look the same (default tokens, Hatch's seed;
 * only the system's light or dark follows).
 * `dark`: what stands on Hatch's glass follows the glass, not the phone's light or dark.
 */
export function ThemeProvider({ children, seed: seedOverride, fixed = false, dark: darkOverride }: { children: React.ReactNode; seed?: string; fixed?: boolean; dark?: boolean }) {
  const scheme = useColorScheme();
  const live = useThemeOverrides();
  const o = fixed ? NO_OVERRIDES : live;
  const dark = darkOverride ?? (o.mode === 'dark' ? true : o.mode === 'light' ? false : scheme === 'dark');
  // Re-read the wallpaper palette when the colour scheme flips; the system
  // recreates its palette on wallpaper change and usually fires this too.
  const [wallSeed, setSeed] = useState(wallpaperSeed);
  const seed = fixed ? seedOverride ?? tokens.seed : seedOverride ?? o.seed ?? wallSeed;
  useEffect(() => {
    const sub = Appearance.addChangeListener(() => setSeed(wallpaperSeed()));
    return () => sub.remove();
  }, []);
  const value = useMemo(() => buildTheme(seed, dark, o), [seed, dark, o]);
  return (
    <ThemeContext.Provider value={value.theme}>
      <PaperProvider theme={value.paper}>{children}</PaperProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  if (!t) throw new Error('useTheme() must be used inside the Hatch kit ThemeProvider');
  return t;
}
