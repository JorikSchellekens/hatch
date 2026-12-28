// What changed (INTERACTION 3.6): when a new version of the app comes in, a soft
// wash of colour passes down the screen once (up, when it is an Undo or Go
// back), then up to three of the changed elements glow and fade. Changed = a new
// element (by source location and order), one that moved more than 2 dp, or one
// whose props or style changed. Measured from the kit registry once right before
// the new version and once 320 ms after it, never per frame. The wash and the
// glows are Reanimated animations on the UI thread.
//
// Most versions update the screen in place, in one commit, so there is nothing to
// hide. When a part of the screen has to be built new (runtime/versions.ts), its
// lists and pictures need a few frames: a picture of the old screen stays on top
// until they have drawn, then fades.
import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Canvas, Image as SkiaImage, makeImageFromView, type SkImage } from '@shopify/react-native-skia';
import { tokens, useTheme } from '@hatch/kit';
import * as engine from '../engine/client';
import { snapView } from './snaps';
import { changedTags, measureTags, outermost, type TagRect } from '../../../packages/kit/src/registry';
import { emit, on } from '../runtime/bus';

const W = tokens.reveal.wash;
const GL = tokens.reveal.glow;

/** The picture is optional: a screen that takes longer than this to draw changes without one. */
const PICTURE_MS = 250;
const frames = (n: number, then: () => void) => {
  if (n === 0) return then();
  requestAnimationFrame(() => frames(n - 1, then));
};

type Before = { rects: TagRect[]; back: boolean };
const befores = new Map<string, Before>();

/** Right before a new version comes in: where everything is, and a picture if the screen is built new. */
export async function beforeSwap(appId: string, rebuilt: boolean): Promise<void> {
  befores.set(appId, { rects: await measureTags(appId), back: engine.goingBack(appId) });
  const view = rebuilt ? snapView(appId) : null;
  if (!view) return;
  let late = false;
  const picture = makeImageFromView(view as React.RefObject<any>).then(
    (image) => {
      if (!image) return;
      if (late) return image.dispose();
      return new Promise<void>((done) => emit('app:picture', { appId, image, done }));
    },
    () => {}
  );
  await Promise.race([picture, new Promise<void>((r) => setTimeout(() => ((late = true), r()), PICTURE_MS))]);
}

/** The old screen, on top until the new one has drawn. `swap` changes when the new version is in. */
function OldPicture({ appId, swap }: { appId: string; swap: number }) {
  const { width, height } = useWindowDimensions();
  const [image, setImage] = React.useState<SkImage | null>(null);
  const opacity = useSharedValue(1);
  const taken = React.useRef(swap);
  const now = React.useRef(swap);
  now.current = swap;
  React.useEffect(
    () =>
      on('app:picture', (e: { appId: string; image: SkImage; done: () => void }) => {
        if (e.appId !== appId) return;
        taken.current = now.current;
        opacity.value = 1;
        setImage(e.image);
        frames(2, e.done);
      }),
    [appId, opacity]
  );
  React.useEffect(() => {
    if (!image) return;
    const { short } = tokens.motion.duration;
    const gone = () => setImage(null);
    if (swap === taken.current) {
      const id = setTimeout(gone, 2 * PICTURE_MS); // the new version did not come after all
      return () => clearTimeout(id);
    }
    let id: ReturnType<typeof setTimeout>;
    frames(3, () => {
      opacity.value = withTiming(0, { duration: short });
      id = setTimeout(gone, short + 50);
    });
    return () => clearTimeout(id);
  }, [image, swap, opacity]);
  React.useEffect(() => () => image?.dispose(), [image]);
  const st = useAnimatedStyle(() => ({ opacity: opacity.value }));
  if (!image) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, st]}>
      <Canvas style={StyleSheet.absoluteFill}>
        <SkiaImage image={image} x={0} y={0} width={width} height={height} fit="fill" />
      </Canvas>
    </Animated.View>
  );
}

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

/** `generation`: goes up with every version that came in. */
export default function Reveal({ appId, generation }: { appId: string; generation: number }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const [glows, setGlows] = React.useState<{ key: number; rects: TagRect[] } | null>(null);
  const y = useSharedValue(-W.height);

  React.useEffect(() => {
    if (generation <= 1) return;
    const before = befores.get(appId);
    befores.delete(appId);
    y.value = before?.back ? height : -W.height;
    y.value = withTiming(before?.back ? -W.height : height, { duration: W.dur, easing: Easing.bezier(...tokens.motion.easing.emphasized) });
    const old = before?.rects;
    if (!old?.length) return;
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

  const band = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: y.value >= height || y.value <= -W.height ? 0 : 1 }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <OldPicture appId={appId} swap={generation} />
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
