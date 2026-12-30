// The glass under home's bar. It lies between home and the bar in HomeHost: above the icons it
// passes over, below the bar's words. Home's code knows nothing of it.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { tokens, useTheme } from '@hatch/kit';
import type { HomeLayer } from '../../../modules/hatch-launcher';
import { useHatchUi } from '../ui/useHatchUi';
import Glass, { type GlassMotion } from './Glass';
import { MATERIALS } from './materials';
import { GLASS_PILL, barGlass, setGlassOn } from './barGlass';
import { frostTint, lensTint, lightOf, tooSlow } from './place';
import { useBackdrop, type Backdrop } from './useBackdrop';

/** The last openings on this phone, until Hatch starts again. */
const openings: { frames: number; late: number }[] = [];

export default function GlassStage({ layer }: { layer: React.RefObject<HomeLayer | null> }) {
  const { material } = useHatchUi().bar;
  const [slow, setSlow] = React.useState(() => tooSlow(openings));
  const backdrop = useBackdrop(material, slow, layer);
  const ready = !!backdrop && 'copies' in backdrop;
  React.useEffect(() => {
    setGlassOn(ready);
    return () => setGlassOn(false);
  }, [ready]);
  if (!ready || material === 'solid') return null;
  return <BarPiece backdrop={backdrop as Backdrop} material={material} onOpened={(frames, late) => { openings.push({ frames, late }); setSlow(tooSlow(openings)); }} />;
}

function BarPiece({ backdrop, material, onOpened }: { backdrop: Backdrop; material: keyof typeof MATERIALS; onOpened: (frames: number, late: number) => void }) {
  const t = useTheme();
  const { screen, copies } = backdrop;
  const bar = barGlass();
  const press = useSharedValue(0);
  const focus = useSharedValue(0);
  useAnimatedReaction(() => bar.finger.value[2], (down, was) => {
    if (down !== was) press.value = withSpring(down > 0.5 ? 1 : 0, tokens.motion.spring.settle);
  });
  // How many frames of an opening came late, for phones that cannot keep up (place.ts tooSlow).
  const count = useSharedValue({ frames: 0, late: 0, best: 1000 });
  const clock = useFrameCallback((f) => {
    'worklet';
    const ms = f.timeSincePreviousFrame;
    if (!ms) return;
    const c = count.value;
    const best = Math.min(c.best, ms);
    count.value = { frames: c.frames + 1, late: c.late + (ms > best * 1.5 ? 1 : 0), best };
  }, false);
  const opened = React.useRef(onOpened);
  opened.current = onOpened;
  const [report] = React.useState(() => (frames: number, late: number) => opened.current(frames, late));
  const [run] = React.useState(() => (on: boolean) => clock.setActive(on));
  useAnimatedReaction(() => bar.open.value, (open, was) => {
    if (open === was) return;
    if (open && was !== null) {
      count.value = { frames: 0, late: 0, best: 1000 };
      scheduleOnRN(run, true);
    }
    focus.value = withSpring(open, tokens.motion.spring.effects, (done) => {
      if (!done || !open) return;
      scheduleOnRN(run, false);
      scheduleOnRN(report, count.value.frames, count.value.late);
    });
  });

  const light = !t.dark;
  // Tint, measured behind the words: at rest behind the pill, open behind where it goes.
  const tint = React.useMemo(() => {
    const need = MATERIALS[material].program === 'frost' ? frostTint : lensTint;
    const { margin, height } = GLASS_PILL;
    return [
      need(copies.behind({ x: margin, y: screen.height - 100, width: screen.width - 2 * margin, height: height + 20 }, true), light, false),
      need(copies.behind({ x: 10, y: screen.height * 0.48, width: screen.width - 20, height: screen.height * 0.24 }, false), light, true),
    ] as const;
  }, [copies, material, light, screen.width, screen.height]);
  const colours = React.useMemo(() => lightOf(copies.wallpaper, light), [copies, light]);

  const pieces = useDerivedValue(() => {
    const [x, y, w, h, radius] = bar.pill.value;
    const give = press.value * (1 - focus.value) * 6;
    return [{ x, y, w: w + give, h: h + give / 2, radius: radius + give / 4, thick: 1 + press.value * 0.9 }];
  });
  const motion: GlassMotion = {
    pieces,
    focus,
    touch: useDerivedValue(() => [bar.finger.value[0], bar.finger.value[1], Math.min(1.3, Math.max(0, press.value))]),
    glint: useDerivedValue(() => 96 + focus.value * 70 - backdrop.shift.value * 0.35 + press.value * (bar.finger.value[0] - screen.width / 2) * 0.35),
  };
  const aside = useAnimatedStyle(() => ({ opacity: 1 - bar.aside.value }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, aside]}>
      <Glass {...backdrop} material={MATERIALS[material]} light={light} tint={tint} colours={colours} motion={motion} />
    </Animated.View>
  );
}
