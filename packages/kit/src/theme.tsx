import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, PaperProvider, type MD3Theme } from 'react-native-paper';
import { requireOptionalNativeModule } from 'expo';
import { argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeTonalSpot } from '@material/material-color-utilities';
import { tokens, type ColorRole } from './tokens';

type Runtime = { materialYouColors(): Record<string, string> | null };
const runtime = requireOptionalNativeModule<Runtime>('HatchRuntime');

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

export function buildColors(seed: string, dark: boolean): Colors {
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), dark, 0);
  const out: Record<string, string> = {};
  const mdc = MaterialDynamicColors as unknown as Record<string, { getArgb(s: unknown): number }>;
  for (const role of ROLES) out[role] = hexFromArgb(mdc[role].getArgb(scheme));
  out.inversePrimary = hexFromArgb(mdc.inversePrimary.getArgb(scheme));
  out.surfaceVariant = hexFromArgb(mdc.surfaceVariant.getArgb(scheme));
  Object.assign(out, dark ? tokens.attention.dark : tokens.attention.light);
  return out as Colors;
}

/** Tone `tone` of the hue in `hex`, for mini-app icons (DESIGN section 8). */
export function toneOf(hex: string, tone: number): string {
  const h = Hct.fromInt(argbFromHex(hex));
  return hexFromArgb(Hct.from(h.hue, Math.min(h.chroma, 48), tone).toInt());
}

function paperTheme(c: Colors, dark: boolean): MD3Theme {
  const base = dark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    dark,
    roundness: 4,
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
  type: typeof tokens.type;
  space: typeof tokens.space;
  radius: typeof tokens.radius;
  motion: typeof tokens.motion;
  dark: boolean;
};

const ThemeContext = createContext<Theme | null>(null);

/** `seed` (hex) overrides the wallpaper colours, e.g. from theme.json. */
export function ThemeProvider({ children, seed: seedOverride }: { children: React.ReactNode; seed?: string }) {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  // Re-read the wallpaper palette when the colour scheme flips; the system
  // recreates its palette on wallpaper change and usually fires this too.
  const [wallSeed, setSeed] = useState(wallpaperSeed);
  const seed = seedOverride ?? wallSeed;
  useEffect(() => {
    const sub = Appearance.addChangeListener(() => setSeed(wallpaperSeed()));
    return () => sub.remove();
  }, []);
  const value = useMemo(() => {
    const colors = buildColors(seed, dark);
    return {
      theme: { colors, type: tokens.type, space: tokens.space, radius: tokens.radius, motion: tokens.motion, dark },
      paper: paperTheme(colors, dark),
    };
  }, [seed, dark]);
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
