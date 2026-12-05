// Copied from design/tokens.ts (owned by the Design & Voice agent). Keep in sync.
// Hatch design tokens. Source of truth for every number in design/DESIGN.md.
// Paste into packages/kit (e.g. packages/kit/src/tokens.ts). No runtime deps.
// Units: dp for sizes, sp for type, ms for time, cubic-bezier control points for easing.
// Colours are Material 3 role NAMES, resolved at runtime from the wallpaper scheme.

export type ColorRole =
  | 'primary' | 'onPrimary' | 'primaryContainer' | 'onPrimaryContainer'
  | 'secondary' | 'onSecondary' | 'secondaryContainer' | 'onSecondaryContainer'
  | 'tertiary' | 'onTertiary' | 'tertiaryContainer' | 'onTertiaryContainer'
  | 'error' | 'onError' | 'errorContainer' | 'onErrorContainer'
  | 'surface' | 'onSurface' | 'onSurfaceVariant'
  | 'surfaceContainerLowest' | 'surfaceContainerLow' | 'surfaceContainer'
  | 'surfaceContainerHigh' | 'surfaceContainerHighest'
  | 'outline' | 'outlineVariant' | 'scrim' | 'inverseSurface' | 'inverseOnSurface' | 'inversePrimary'
  // Hatch extension (not in M3): the amber "Needs you" family, see `attention` below.
  | 'attention' | 'onAttention' | 'attentionContainer' | 'onAttentionContainer';

export const tokens = {
  // Fallback seed when the phone gives no wallpaper colours. Scheme variant: TonalSpot.
  // Jade-teal. TonalSpot primary: light #056B5B, dark #84D6C3 (hue 180; amber 79-94, error 25).
  seed: '#1F9E89',

  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },

  radius: { sm: 8, md: 16, lg: 28, full: 999 },

  // fontFamily undefined = system default font, so the phone's own font choice wins.
  type: {
    display:  { fontSize: 36, lineHeight: 44, fontWeight: '400', letterSpacing: 0 },
    headline: { fontSize: 28, lineHeight: 36, fontWeight: '400', letterSpacing: 0 },
    title:    { fontSize: 22, lineHeight: 28, fontWeight: '400', letterSpacing: 0 },
    body:     { fontSize: 16, lineHeight: 24, fontWeight: '400', letterSpacing: 0.5 },
    label:    { fontSize: 14, lineHeight: 20, fontWeight: '500', letterSpacing: 0.1 },
    small:    { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.5 },
  },

  // Tonal elevation: each level is a surface role plus an Android `elevation` value.
  elevation: {
    0: { surface: 'surface', androidElevation: 0 },
    1: { surface: 'surfaceContainerLow', androidElevation: 1 },
    2: { surface: 'surfaceContainer', androidElevation: 3 },
    3: { surface: 'surfaceContainerHigh', androidElevation: 6 },
  },

  touch: { min: 48 },

  motion: {
    duration: { short: 150, medium: 300, long: 500 },
    // Use as Easing.bezier(...tokens.motion.easing.emphasized)
    easing: {
      standard:             [0.2, 0.0, 0.0, 1.0],
      standardDecelerate:   [0.0, 0.0, 0.0, 1.0],
      standardAccelerate:   [0.3, 0.0, 1.0, 1.0],
      emphasized:           [0.2, 0.0, 0.0, 1.0],
      emphasizedDecelerate: [0.05, 0.7, 0.1, 1.0],
      emphasizedAccelerate: [0.3, 0.0, 0.8, 0.15],
    },
    // Reanimated withSpring configs (mass 1). Movement and size use `spatial`;
    // opacity and colour use `effects` (no bounce).
    spring: {
      spatial:     { mass: 1, stiffness: 380, damping: 31 },  // ~0.8 damping ratio
      spatialFast: { mass: 1, stiffness: 800, damping: 51 },  // ~0.9 damping ratio
      effects:     { mass: 1, stiffness: 1600, damping: 80 }, // ~1.0, critically damped
    },
  },

  // The Hatch bar. Sizes in dp, times in ms.
  bar: {
    idleHeight: 40,
    idleWidthHome: 168,
    idleWidthApp: 96,
    expandedHeight: 56,
    sideMargin: 16,          // expanded width = screen width - 2 * sideMargin
    bottomGap: 8,            // gap above the system navigation inset
    touchHeight: 48,         // touch target is never smaller than this
    // Resting state inside apps: a short living wave line. See wave.resting.
    // useHatchBarInset() = navigationInset + reserve (constant, so content never jumps)
    reserve: 64,
    idleFillOpacity: 0.4,    // pill fill only; label and glyph stay fully opaque
    restAfter: 3000,
    undoChipFor: 10000,
    errorTintFor: 2000,
    holdToTalkAfter: 250,    // press longer than this = talk; shorter = tap
    safeModeHold: 3000,
    cancelDragDistance: 64,  // while talking, drag this far off the bar to cancel
    statusMaxChars: 40,
  },

  // The Hatch wave (Skia). y(x,t) = cy + A * amp * env(x) * sin(2*pi*(k*x/W - speed*t) + phase)
  // env(x) = sin(pi * x / W) ^ 1.5, so every layer meets the pill ends at zero.
  // speed is in cycles per second; positive = crests move left to right.
  wave: {
    layers: [
      { color: 'primary',   alpha: 1.0,  k: 1.5, speed: 0.35, amp: 1.0, phase: 0.0, stroke: 2.5 },
      { color: 'tertiary',  alpha: 0.7,  k: 2.2, speed: 0.5,  amp: 0.7, phase: 2.1, stroke: 2.0 },
      { color: 'secondary', alpha: 0.45, k: 0.9, speed: 0.22, amp: 0.5, phase: 4.2, stroke: 2.0 },
    ],
    sampleStep: 4,            // dp between path points
    insetX: 16,               // wave area inset from the pill ends
    alphaUnderText: 0.45,     // multiply layer alpha when text sits on top of the wave
    working: {
      A: 5,                   // dp
      breathe: { depth: 0.15, period: 2400 },
    },
    listening: {
      Amin: 2, Arange: 12,    // A = Amin + Arange * level
      speedGain: 1.0,         // speed *= 1 + speedGain * level
      // level = clamp((rmsDb - floorDb) / (ceilDb - floorDb), 0, 1) ^ curve
      // floorDb and ceilDb are starting values: needs measuring on the S23.
      floorDb: -2, ceilDb: 10, curve: 0.6,
      attack: 50, release: 200, // one-pole smoothing time constants, ms
    },
    step: {
      kick: 1.5, maxBoost: 2.0, decay: 600, // boost += kick (capped), decays with tau = decay ms
      speedGain: 1.0,                       // speed *= 1 + speedGain * boost
      ampGain: 0.3,                         // A *= 1 + ampGain * boost
    },
    done: { settle: 280, pulse: 400, collapse: 350, pulseFill: 0.24, pulseStrokeMax: 4 },
    needsYou: { pulse: 600, scale: 1.03 },
    hero: { height: 160, A: 40 },           // onboarding size
    // Resting (in apps, after bar.restAfter): front layer only, plus a glow stroke.
    resting: {
      width: 56,              // dp, wave length on screen (Android's gesture handle is wider and flat grey)
      canvas: { width: 72, height: 24 }, // dp, Skia canvas incl. room for the glow
      gapAboveNavInset: 16,   // dp from the top of the navigation inset to the canvas bottom
      A: 1.5,                 // dp
      k: 1.0,                 // one gentle crest across the line
      speed: 0.12,            // cycles/s, slow drift left to right
      color: 'primary',
      opacity: 0.7,           // whole line
      stroke: 2,              // dp, round caps, env(x) taper as the big wave
      glow: { stroke: 6, alpha: 0.22, blurSigma: 3 }, // same path, drawn first; BlurMask sigma in dp
      touchZone: 48,          // dp: any touch within this distance brings the pill back
      morph: 300,             // ms, pill <-> line (duration.medium, emphasized)
    },
  },

  // Haptic events. `android` = HapticFeedbackConstants name; `expo` = fallback.
  haptics: {
    tap:         { android: 'VIRTUAL_KEY',    expo: 'impact:light' },  // kit useHaptics().tap
    expand:      { android: 'CLOCK_TICK',     expo: 'impact:light' },
    talkStart:   { android: 'GESTURE_START',  expo: 'impact:light' },
    talkSend:    { android: 'GESTURE_END',    expo: 'impact:light' },
    done:        { android: 'CONFIRM',        expo: 'double:light:90' }, // two light ticks 90 ms apart
    needsYou:    { android: 'CONTEXT_CLICK',  expo: 'impact:soft' },
    error:       { android: 'REJECT',         expo: 'notification:error' },
    pointEnter:  { android: 'LONG_PRESS',     expo: 'impact:medium' },
    pointTarget: { android: 'SEGMENT_TICK',   expo: 'selection' },
    undo:        { android: 'CLOCK_TICK',     expo: 'impact:light' },
    safeMode:    { android: 'LONG_PRESS',     expo: 'impact:heavy' },
    toggle:      { android: 'TOGGLE_ON',      expo: 'selection' },
  },

  // "Needs you" amber. Generate with material-color-utilities from attention.seed,
  // harmonized to the current primary. These are the unharmonized fallbacks.
  attention: {
    seed: '#F2A900',
    light: { attention: '#7C5800', onAttention: '#FFFFFF', attentionContainer: '#FFDEA8', onAttentionContainer: '#271900' },
    dark:  { attention: '#F5BD48', onAttention: '#412D00', attentionContainer: '#5D4200', onAttentionContainer: '#FFDEA8' },
  },

  home: {
    columns: 4, rows: 5, dockSlots: 4,
    iconSize: 56, labelGap: 4, cellPaddingX: 8,
    badgeSize: 16, dotSize: 8,
  },

  icon: {
    // Auto-generated mini-app icons (app.json has no image).
    letterScale: 0.44,      // letter cap height / icon size
    letterWeight: '600',
    lightBgTone: 90, lightFgTone: 30,
    darkBgTone: 30,  darkFgTone: 90,
  },
} as const;

// /sdcard/Hatch/theme.json: the only knobs "change how everything looks" requests may turn.
export type ThemeOverrides = {
  mode?: 'auto' | 'light' | 'dark';
  seed?: string;                                       // hex; replaces wallpaper colours
  colorfulness?: 'calm' | 'default' | 'vivid' | 'wild'; // Neutral | TonalSpot | Vibrant | Expressive
  roundness?: number;                                  // 0 to 2, multiplies radius.sm/md/lg (not full)
  density?: 'compact' | 'default' | 'roomy';           // multiplies space: 0.75 | 1 | 1.25
  textScale?: number;                                  // 0.85 to 1.3, on top of the system font scale
  fontFamily?: string;                                 // must be a font the shell ships or the system has
};

export type Tokens = typeof tokens;
