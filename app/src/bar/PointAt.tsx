// Point-at (SPEC 4.0, INTERACTION 3.7 and 4.10): hold the bar, drag up, and a
// crosshair 56 dp above the finger picks the kit element under it. One
// outline glides from target to target on `spatial`, the rest of the screen
// dims, a label chip names the element ("this button"), and a thread runs
// from the bar to the crosshair.
//
// Cost: the hit test runs on the UI thread against element rects measured
// from JS once on entry and then every tokens.point.refresh ms (100) while
// pointing, so the crosshair never waits for JS. The measuring itself is one
// measureInWindow per tagged element per refresh: needs measuring on the S23
// for apps with many elements (INTERACTION 8.1 fallback: refresh on entry only).
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Canvas, Path, usePathValue } from '@shopify/react-native-skia';
import { Text, tokens, useHaptics, useTheme } from '@hatch/kit';
import { measureTags, type TagRect } from '../../../packages/kit/src/registry';
import type { PointTarget } from '../engine/client';
import { S } from '../strings';

const P = tokens.point;
const TH = tokens.wave.thread;
const SPRING = tokens.motion.spring.spatial;

type Box = { x: number; y: number; w: number; h: number; r: number };

export function usePointAt(appId: string | null) {
  const h = useHaptics();
  /** 0 off, 1 pointing (crosshair and thread), 2 kept (outline only: release with no words). */
  const mode = useSharedValue(0);
  const cx = useSharedValue(0);
  const cy = useSharedValue(0);
  const boxes = useSharedValue<Box[]>([]);
  const hit = useSharedValue(-1);
  const ox = useSharedValue(0);
  const oy = useSharedValue(0);
  const ow = useSharedValue(0);
  const oh = useSharedValue(0);
  const or = useSharedValue(0);
  const oa = useSharedValue(0);
  const rects = React.useRef<TagRect[]>([]);
  const [label, setLabel] = React.useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const target = React.useRef<TagRect | null>(null);

  const measure = React.useCallback(async () => {
    if (!appId) return;
    const got = await measureTags(appId);
    rects.current = got;
    boxes.value = got.map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height, r: r.radius }));
  }, [appId, boxes]);

  const onTarget = React.useCallback(
    (i: number) => {
      const r = i >= 0 ? rects.current[i] : null;
      target.current = r ?? null;
      if (r) {
        h.pointTarget();
        setLabel(S.pointThis[r.kind] ?? S.pointThis.part);
      } else setLabel(null);
    },
    [h]
  );

  /** Enter point-at: measure, then keep measuring while the finger moves. */
  const start = React.useCallback(() => {
    h.pointEnter();
    target.current = null;
    setLabel(null);
    measure();
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(measure, P.refresh);
  }, [h, measure]);

  const stopMeasuring = React.useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);

  /** Leave point-at; `keep` leaves the outline and label up (release with no words). */
  const end = React.useCallback(
    (keep: boolean) => {
      stopMeasuring();
      if (keep && target.current) {
        mode.value = 2;
        return;
      }
      mode.value = 0;
      hit.value = -1;
      oa.value = withTiming(0, { duration: tokens.motion.duration.short });
      target.current = null;
      setLabel(null);
    },
    [mode, hit, oa, stopMeasuring]
  );

  React.useEffect(() => stopMeasuring, [stopMeasuring]);

  /** UI thread: the finger moved. Returns true when the crosshair is over an element. */
  const move = (fx: number, fy: number) => {
    'worklet';
    const x = fx;
    const y = fy - P.crossAbove;
    cx.value = x;
    cy.value = y;
    let best = -1;
    let area = 1e12;
    const bs = boxes.value;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (x >= b.x - P.slack && x <= b.x + b.w + P.slack && y >= b.y - P.slack && y <= b.y + b.h + P.slack) {
        const a = b.w * b.h;
        if (a < area) {
          area = a;
          best = i;
        }
      }
    }
    if (best !== hit.value) {
      hit.value = best;
      if (best >= 0) {
        const b = bs[best];
        const first = oa.value < 0.01;
        ox.value = first ? b.x : withSpring(b.x, SPRING);
        oy.value = first ? b.y : withSpring(b.y, SPRING);
        ow.value = first ? b.w : withSpring(b.w, SPRING);
        oh.value = first ? b.h : withSpring(b.h, SPRING);
        or.value = first ? b.r : withSpring(b.r, SPRING);
        oa.value = withTiming(1, { duration: tokens.motion.duration.short });
      } else oa.value = withTiming(0, { duration: tokens.motion.duration.short });
      scheduleOnRN(onTarget, best);
    }
    return best >= 0;
  };

  const pointed = React.useCallback((): PointTarget | null => {
    const r = target.current;
    if (!r) return null;
    return { component: r.component, label: S.pointThis[r.kind] ?? S.pointThis.part, props: r.props, source: r.source };
  }, []);

  return { mode, cx, cy, hit, ox, oy, ow, oh, or, oa, label, start, end, move, pointed };
}

export type PointAtCtl = ReturnType<typeof usePointAt>;

/** The overlay: scrim with the outline cut out, label chip, crosshair, thread. */
export function PointAtLayer({ p, from }: { p: PointAtCtl; from: { x: number; y: SharedValue<number> } }) {
  const t = useTheme();
  // The thread waves while something is pointed at; this layer is there only then.
  const time = useSharedValue(0);
  useFrameCallback((f) => {
    'worklet';
    time.value = f.timeSinceFirstFrame / 1000;
  });
  const outline = useAnimatedStyle(() => ({
    opacity: p.oa.value,
    left: p.ox.value - 2,
    top: p.oy.value - 2,
    width: p.ow.value + 4,
    height: p.oh.value + 4,
    borderRadius: p.or.value + 2,
  }));
  const chip = useAnimatedStyle(() => ({
    opacity: p.oa.value,
    transform: [{ translateX: p.ox.value }, { translateY: p.oy.value - P.labelGap - 28 }],
  }));
  const cross = useAnimatedStyle(() => ({
    opacity: p.mode.value === 1 ? 1 : 0,
    transform: [{ translateX: p.cx.value - P.cross / 2 }, { translateY: p.cy.value - P.cross / 2 }],
  }));
  // Scrim when nothing is outlined yet; once something is, the outline's own shadow does it.
  const scrim = useAnimatedStyle(() => ({ opacity: p.mode.value === 1 ? 1 - p.oa.value : 0 }));
  const threadA = useDerivedValue(() => (p.mode.value === 1 ? TH.alpha : 0));
  const thread = usePathValue((b) => {
    'worklet';
    if (p.mode.value !== 1) return;
    const x0 = from.x;
    const y0 = from.y.value;
    const x1 = p.cx.value;
    const y1 = p.cy.value + P.cross / 2;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (let i = 0; i <= TH.points; i++) {
      const s = i / TH.points;
      const bow = TH.bow * 4 * s * (1 - s);
      const env = Math.sin(Math.PI * s);
      const wv = TH.A * env * Math.sin((2 * Math.PI * (s * len)) / TH.wavelength - 2 * Math.PI * TH.speed * time.value);
      const x = x0 + dx * s + nx * (bow + wv);
      const y = y0 + dy * s + ny * (bow + wv);
      if (i === 0) b.moveTo(x, y);
      else b.lineTo(x, y);
    }
  });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${P.scrim})` }, scrim]} />
      <Animated.View
        style={[
          styles.outline,
          { borderColor: t.colors.primary, boxShadow: `0 0 0 2000px rgba(0,0,0,${P.scrim})` } as object,
          outline,
        ]}
      />
      {p.label ? (
        <Animated.View style={[styles.chip, { backgroundColor: t.colors.primary }, chip]}>
          <Text variant="label" style={{ color: t.colors.onPrimary }}>
            {p.label}
          </Text>
        </Animated.View>
      ) : null}
      <Canvas style={StyleSheet.absoluteFill}>
        <Path path={thread} style="stroke" strokeWidth={TH.stroke} strokeCap="round" color={t.colors.primary} opacity={threadA} />
      </Canvas>
      <Animated.View style={[styles.cross, cross]}>
        <View style={[StyleSheet.absoluteFill, { borderRadius: P.cross / 2, backgroundColor: t.colors.surface, opacity: P.crossDisc }]} />
        <View style={[StyleSheet.absoluteFill, { borderRadius: P.cross / 2, borderWidth: 2, borderColor: t.colors.primary }]} />
        <View style={{ width: P.crossDot, height: P.crossDot, borderRadius: P.crossDot / 2, backgroundColor: t.colors.primary }} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  outline: { position: 'absolute', borderWidth: 2 },
  chip: { position: 'absolute', left: 0, top: 0, height: 28, borderRadius: 14, paddingHorizontal: 12, justifyContent: 'center' },
  cross: { position: 'absolute', left: 0, top: 0, width: P.cross, height: P.cross, alignItems: 'center', justifyContent: 'center' },
});
