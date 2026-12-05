// What changed (INTERACTION 3.6): when a new version of the app loads, a soft
// wash of colour passes down the screen once, then up to three of the
// changed elements glow and fade. Changed = a new element (by source location
// and order), one that moved more than 2 dp, or one whose props or style
// changed. Measured from the kit registry once before the reload and once
// 320 ms after it, never per frame. The wash and the glows are Reanimated
// animations on the UI thread.
//
// Decision: no cross-fade from a picture of the old version. Fabric swaps the
// new tree in one commit, so the wash carries the change instead.
import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { tokens, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import { changedTags, measureTags, outermost, type TagRect } from '../../../packages/kit/src/registry';
import { on } from '../runtime/bus';

const W = tokens.reveal.wash;
const GL = tokens.reveal.glow;

function alpha(hex: string, a: number) {
  return hex.length === 7 ? hex + Math.round(a * 255).toString(16).padStart(2, '0') : hex;
}

function Glow({ r }: { r: TagRect }) {
  const t = useTheme();
  const o = useSharedValue(0);
  React.useEffect(() => {
    o.value = withSequence(withTiming(1, { duration: tokens.motion.duration.short }), withTiming(0, { duration: GL.dur, easing: Easing.bezier(...tokens.motion.easing.standard) }));
  }, [o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.glow,
        {
          left: r.x - GL.halo,
          top: r.y - GL.halo,
          width: r.width + 2 * GL.halo,
          height: r.height + 2 * GL.halo,
          borderRadius: r.radius + GL.halo,
          borderWidth: GL.stroke,
          borderColor: t.colors.primary,
          boxShadow: `0 0 ${GL.blur}px ${alpha(t.colors.primary, GL.blurAlpha)}, inset 0 0 0 ${GL.halo}px ${alpha(t.colors.primary, GL.haloAlpha)}`,
        } as object,
        st,
      ]}
    />
  );
}

export default function Reveal({ appId, generation }: { appId: string; generation: number }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const before = React.useRef<TagRect[] | null>(null);
  const [glows, setGlows] = React.useState<{ key: number; rects: TagRect[] } | null>(null);
  const y = useSharedValue(-W.height);

  // Measure the old version as soon as a new bundle is announced.
  React.useEffect(() => {
    const take = () => {
      measureTags(appId).then((r) => {
        before.current = r;
      });
    };
    const subs = [
      HatchRuntime.addListener('onBundleChanged', (e) => e.appId === appId && take()),
      HatchRuntime.addListener('onReloadRequest', (e) => e.appId === appId && take()),
    ];
    const off = on('app:reload', (id: string) => id === appId && take());
    return () => {
      subs.forEach((s) => s.remove());
      off();
    };
  }, [appId]);

  React.useEffect(() => {
    if (generation <= 1) return;
    y.value = -W.height;
    y.value = withTiming(height, { duration: W.dur, easing: Easing.bezier(...tokens.motion.easing.emphasized) });
    const old = before.current;
    before.current = null;
    if (!old) return;
    const id = setTimeout(() => {
      measureTags(appId).then((now) => {
        const changed = outermost(changedTags(old, now, GL.moved))
          .sort((a, b) => b.width * b.height - a.width * a.height)
          .slice(0, GL.max);
        if (changed.length) setGlows({ key: generation, rects: changed });
      });
    }, GL.delay);
    return () => clearTimeout(id);
  }, [generation, appId, height, y]);

  React.useEffect(() => {
    if (!glows) return;
    const id = setTimeout(() => setGlows(null), GL.dur + tokens.motion.duration.short + 100);
    return () => clearTimeout(id);
  }, [glows]);

  const band = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: y.value >= height ? 0 : 1 }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {generation > 1 ? (
        <Animated.View key={generation} style={[styles.band, { height: W.height }, band]}>
          <LinearGradient
            colors={[alpha(t.colors.primary, 0), alpha(t.colors.primary, W.primary), alpha(t.colors.tertiary, W.tertiary), alpha(t.colors.tertiary, 0)]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
      {glows?.rects.map((r) => <Glow key={`${glows.key}:${r.hatchId}`} r={r} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, top: 0 },
  glow: { position: 'absolute' },
});
