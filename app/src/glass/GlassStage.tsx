// The glass of home's sheet: field, answers and app list are one piece of it (SPEC 3.5). It lies
// between home and the bar in HomeHost: above the icons it passes over, below the words that stand
// on it. Home's code knows nothing of it. Where it stands is sheet/state.ts and bar/HatchBar.tsx.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useThemeOverrides } from '../../../packages/kit/src/theme';
import { bootCache } from '../../../packages/kit/src/bootCache';
import HatchLauncher, { type HomeLayer } from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useHatchUi } from '../ui/useHatchUi';
import { FIELD, SHEET, mix, smooth, spring } from '../sheet/motion';
import { usePages } from '../sheet/page';
import { COMING } from '../sheet/tokens';
import { away, fieldTop, onSheet, sheetHeight, sheetMotion, sheetTop } from '../sheet/state';
import Glass, { type GlassMotion } from './Glass';
import { NEW_PACE, counts, opened, solidFor, type Pace } from './pace';
import { barGlass, setLook } from './barGlass';
import { frosted, glassFrosting, setStage } from './stage';
import { frostTint, fullTint, lightOf } from './place';
import { useBackdrop, type Backdrop } from './useBackdrop';

/** After the sheet went down, before what it is made of may change. */
const DOWN_MS = 1000;
/** The solid field is there by then (COMING.out), and the glass under it can go. */
const LEAVE_MS = 1000;
/** Nothing known about the wallpaper by then: the field stops waiting for its glass. */
const GIVE_UP_MS = 12_000;
/** Once along the edge while Hatch works, seconds. */
const LAP = 2.6;

const PACE = 'glass.pace';
const pace = () => bootCache.get<Pace>(PACE) ?? NEW_PACE;
const since = Date.now();
/** Nobody has the sheet, and it does not move. */
const still = () => sheetHeight() === 'rest' && !sheetMotion().pull.value && !sheetMotion().moving.value;

/** Runs once the sheet is down: at once when it is, else a moment after. What it is made of never changes under a finger. */
function whenDown(run: () => void): () => void {
  if (still()) return run(), () => undefined;
  let id: ReturnType<typeof setTimeout> | undefined;
  const again = () => {
    clearTimeout(id);
    id = setTimeout(() => (still() ? (stop(), run()) : sheetHeight() === 'rest' && again()), DOWN_MS);
  };
  const off = onSheet(again);
  const stop = () => (off(), clearTimeout(id));
  again();
  return stop;
}

/** Solid for a while when glass is too much for this phone (pace.ts). `leaving`: the solid field comes over the glass first. */
function usePace() {
  const [is, setIs] = React.useState<'glass' | 'leaving' | 'solid'>(() => (solidFor(pace(), Date.now()) ? 'solid' : 'glass'));
  const [judged, judge] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const left = solidFor(pace(), Date.now());
    if (is === 'leaving') {
      const id = setTimeout(() => setIs('solid'), LEAVE_MS);
      return () => clearTimeout(id);
    }
    if (is === 'glass') return left ? whenDown(() => setIs('leaving')) : undefined;
    let off: (() => void) | undefined;
    const back = () => {
      if (!solidFor(pace(), Date.now())) off ??= whenDown(() => setIs('glass'));
    };
    const id = setTimeout(back, left + 1000);
    // A phone that slept is late with its timers.
    const shown = HatchLauncher?.addListener('onHomeShown', back);
    return () => (clearTimeout(id), shown?.remove(), off?.());
  }, [is, judged]);
  const onOpened = React.useCallback((frames: number, late: number) => {
    const { startup, turns } = engine.getState();
    if (!counts({ started: HatchLauncher?.sinceProcessStart?.() ?? Date.now() - since, startup: !!startup, working: turns.some((t) => t.phase === 'working') })) return;
    const was = pace();
    const next = opened(was, { frames, late, at: Date.now() });
    if (next === was) return;
    bootCache.set(PACE, next);
    judge();
  }, []);
  return { is, onOpened };
}

/** `atOnce`: the sheet is up all the time (the first minute), so its glass does not wait for it to go down. */
export default function GlassStage({ layer, atOnce = false }: { layer: React.RefObject<HomeLayer | null>; atOnce?: boolean }) {
  const { material, frosting } = useHatchUi().bar;
  React.useEffect(() => void (glassFrosting().value = frosting), [frosting]);
  const { mode } = useThemeOverrides();
  const { is, onOpened } = usePace();
  const { backdrop, why, tone: byPicture } = useBackdrop(material, is === 'solid', layer);
  // Dark glass on a bright picture turns grey, so there the glass is light, unless the person chose. The solid twin has the same tone.
  const tone = mode === 'light' || mode === 'dark' ? mode : byPicture;
  React.useEffect(() => {
    if (tone !== undefined) setLook({ tone });
  }, [tone]);
  const glass = !!backdrop && is !== 'leaving';
  const was = React.useRef(false);
  const decided = glass || !!why || was.current;
  React.useEffect(() => {
    was.current ||= decided;
    if (!decided) {
      const id = setTimeout(() => setLook({ glass: false, ...(tone === undefined ? { tone: null } : null) }), GIVE_UP_MS);
      return () => clearTimeout(id);
    }
    if (glass && !atOnce) return whenDown(() => setLook({ glass }));
    setLook({ glass });
  }, [glass, decided, atOnce]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => setLook({ glass: undefined }), []);
  return backdrop ? <Sheet backdrop={backdrop} light={tone === 'light'} onOpened={onOpened} /> : null;
}

/** How many frames of an opening came late; going down does not count, for phones that cannot keep up (pace.ts). */
function useLateFrames(onOpened: (frames: number, late: number) => void) {
  const m = sheetMotion();
  const count = useSharedValue({ frames: 0, late: 0, best: 1000, from: 0 });
  const clock = useFrameCallback((f) => {
    'worklet';
    const ms = f.timeSincePreviousFrame;
    if (!ms) return;
    const c = count.value;
    const best = Math.min(c.best, ms);
    count.value = { ...c, frames: c.frames + 1, late: c.late + (ms > best * 1.5 ? 1 : 0), best };
  }, false);
  const opened = React.useRef(onOpened);
  opened.current = onOpened;
  const [report] = React.useState(() => (frames: number, late: number) => opened.current(frames, late));
  const [run] = React.useState(() => (on: boolean) => clock.setActive(on));
  useAnimatedReaction(() => m.moving.value, (moving, was) => {
    if (was === null || moving === was) return;
    if (moving) count.value = { frames: 0, late: 0, best: 1000, from: m.open.value };
    else if (m.open.value > count.value.from) scheduleOnRN(report, count.value.frames, count.value.late);
    scheduleOnRN(run, !!moving);
  });
}

function Sheet({ backdrop, light, onOpened }: { backdrop: Backdrop; light: boolean; onOpened: (frames: number, late: number) => void }) {
  const { screen, copies } = backdrop;
  const bar = barGlass();
  const m = sheetMotion();
  const { pill, finger } = bar;
  useLateFrames(onOpened);
  const press = useSharedValue(0);
  const more = glassFrosting();
  useAnimatedReaction(() => finger.value[2] > 0.5 && m.moving.value === 0, (down, was) => {
    if (down !== was) press.value = withSpring(down ? 1 : 0, { ...spring(0.26, 0.72, m.calm.value), reduceMotion: ReduceMotion.Never });
  });
  // Light walks along the lower edge while Hatch works. Nothing runs at any other time.
  const walk = useSharedValue(0);
  const glow = useSharedValue(0);
  const walking = useFrameCallback((f) => {
    'worklet';
    walk.value = m.calm.value ? 0.5 : ((f.timeSinceFirstFrame / 1000) % LAP) / LAP;
  }, false);
  const [setWalking] = React.useState(() => (on: boolean) => walking.setActive(on));
  useAnimatedReaction(() => bar.busy.value, (busy, was) => {
    if (busy === was || (was === null && !busy)) return;
    if (busy) scheduleOnRN(setWalking, true);
    glow.value = withSpring(busy, { ...spring(0.7, 1), reduceMotion: ReduceMotion.Never }, (done) => {
      'worklet';
      if (done && !busy) scheduleOnRN(setWalking, false);
    });
  });

  // Tint, measured behind the words: at rest behind the field, open behind where the sheet goes.
  const tints = React.useMemo(() => {
    const { margin, height } = FIELD;
    const rest = frostTint(copies.behind({ x: margin, y: screen.height - 100, width: screen.width - 2 * margin, height: height + 20 }, true), light, false);
    const open = frostTint(copies.behind({ x: 10, y: screen.height * 0.48, width: screen.width - 20, height: screen.height * 0.24 }, false), light, true);
    const full = fullTint(copies.behind({ x: 0, y: 0, width: screen.width, height: screen.height }, false), light);
    return { rest, open, full };
  }, [copies, light, screen.width, screen.height]);
  const colours = React.useMemo(() => lightOf(copies.wallpaper, light), [copies, light]);
  React.useEffect(() => setStage({ backdrop, light, colours, tint: tints.open }), [backdrop, light, colours, tints]);
  React.useEffect(() => () => setStage(null), []);
  // Under a page about home, home is not where it was when it was copied: the glass shows the wallpaper alone (materials.ts COPIES).
  const overHome = !!usePages()[0]?.page.overHome;
  const shown = React.useMemo(() => {
    if (!overHome) return backdrop;
    const [, , , , soft, wide] = copies.images;
    return { ...backdrop, copies: { ...copies, images: [soft, soft, soft, wide, soft, wide] } };
  }, [backdrop, copies, overHome]);

  const sheet = useDerivedValue(() => {
    const [x, , w, h, radius] = pill.value;
    const open = Math.min(1, Math.max(0, m.open.value));
    const give = press.value * (1 - open) * 3;
    const top = sheetTop(m, pill) - give * 0.8;
    const bottom = fieldTop(pill) + h + SHEET.below * open + give * 0.8;
    const width = mix(w, screen.width - 2 * SHEET.side, open) + 2 * give;
    return [mix(x, screen.width / 2, open), (top + bottom) / 2, width, Math.max(2, bottom - top), mix(radius, SHEET.radius, open) + give * 0.8, mix(2, SHEET.power, open), 1 + press.value * 0.9 * (1 - open)];
  }, [screen.width]);
  const motion: GlassMotion = {
    sheet,
    focus: useDerivedValue(() => away(m)),
    full: m.full,
    tint: useDerivedValue(() => {
      const open = Math.min(1, Math.max(0, m.open.value));
      const on = mix(tints.open, tints.full, Math.min(1, Math.max(0, m.full.value)) * open);
      return [frosted(mix(Math.min(0.92, tints.rest + (light ? 0 : 0.1 * press.value)), on, open), more.value), frosted(Math.min(on + 0.05, 0.93), more.value)];
    }, [tints, light]),
    // One light: under the finger, else where you type.
    touch: useDerivedValue(() => {
      const [dx, dy, a] = bar.caret.value;
      const [x, y, w] = pill.value;
      const p = Math.min(1.3, Math.max(0, press.value));
      return p >= a ? [finger.value[0], finger.value[1], p, 52] : [x - w / 2 + FIELD.words + dx, y + dy, Math.min(1.3, a), 46];
    }),
    run: useDerivedValue(() => {
      const w = walk.value;
      const [x, , width] = pill.value;
      return [x - width / 2 - 60 + (width + 120) * mix(w, w * w * (3 - 2 * w), 0.7), glow.value * (m.calm.value ? 1.4 : 2.3)];
    }),
    lit: useDerivedValue(() => {
      const [x, up, w, h, r, a] = m.lit.value;
      return [x, fieldTop(pill) + up, w, h, r, Math.max(0, Math.min(1, a)) * smooth(0.5, 1, m.open.value)];
    }),
    small: useDerivedValue(() => {
      const e = m.letter.value;
      const r = 2 * mix(6, 33, e);
      return [mix(screen.width - 8, screen.width - 78, e), m.letterY.value, r, r, r / 2, 2, smooth(0, 0.1, e)];
    }, [screen.width]),
  };
  // It comes in as the field's own ground goes (bar/usePill.ts).
  const here = useSharedValue(0);
  React.useEffect(() => {
    here.value = withSpring(1, { ...spring(COMING.in, 1), reduceMotion: ReduceMotion.Never });
  }, [here]);
  const aside = useAnimatedStyle(() => ({ opacity: here.value * (1 - bar.aside.value) }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, aside]}>
      <Glass {...shown} light={light} colours={colours} motion={motion} />
    </Animated.View>
  );
}
