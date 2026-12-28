// Web stand-in for react-native-reanimated: static frames (final values, no motion).
import React from 'react';
import * as RN from 'react-native';
// Shared values notify animated components, which re-read their styles (final values, no motion).
const subs = new Set();
const notify = () => subs.forEach((f) => f());
const resolve = (st) => (Array.isArray(st) ? st.map(resolve) : st && st.__anim ? safe(st.__anim) : st);
const safe = (f) => { try { return f(); } catch { return {}; } };
const wrap = (C) => React.forwardRef(({ entering, exiting, layout, animatedProps, style, ...p }, ref) => {
  const [, bump] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { subs.add(bump); return () => subs.delete(bump); }, []);
  return React.createElement(C, { ref, ...p, style: resolve(style), ...(animatedProps && animatedProps.__anim ? safe(animatedProps.__anim) : animatedProps || {}) });
});
const Animated = { View: wrap(RN.View), Text: wrap(RN.Text), ScrollView: wrap(RN.ScrollView), Image: wrap(RN.Image), FlatList: wrap(RN.FlatList), Pressable: wrap(RN.Pressable), createAnimatedComponent: (C) => wrap(C) };
export default Animated;
export const { View, Text, ScrollView, Image, FlatList, createAnimatedComponent } = Animated;
const sv = (v0) => { let v = v0; return { get value() { return v; }, set value(x) { v = x; notify(); }, get() { return v; }, set(x) { v = typeof x === 'function' ? x(v) : x; notify(); }, addListener() {}, removeListener() {}, modify(f) { v = f(v); notify(); } }; };
export const useSharedValue = (v) => React.useRef(sv(v)).current;
export const makeMutable = sv;
export const useDerivedValue = (f) => sv(f());
export const useAnimatedStyle = (f) => ({ __anim: f });
export const useAnimatedProps = (f) => ({ __anim: f });
export const useAnimatedRef = () => React.useRef(null);
export const useAnimatedReaction = () => {};
export const useAnimatedScrollHandler = () => () => {};
export const useScrollViewOffset = () => sv(0);
export const useReducedMotion = () => false;
export const useFrameCallback = () => ({ setActive() {} });
export const withSpring = (v) => v, withTiming = (v, _c, cb) => v, withDelay = (_d, v) => v, withRepeat = (v) => v, withDecay = () => 0;
export const withSequence = (...v) => v[v.length - 1];
export const cancelAnimation = () => {};
export const runOnJS = (f) => f, runOnUI = (f) => f, scheduleOnRN = (f, ...a) => f(...a);
export const interpolate = (x, i, o) => { if (x <= i[0]) return o[0]; for (let k = 1; k < i.length; k++) if (x <= i[k]) return o[k - 1] + ((x - i[k - 1]) / (i[k] - i[k - 1])) * (o[k] - o[k - 1]); return o[o.length - 1]; };
/** The nearest stop: enough for a still, and right at both ends. */
export const interpolateColor = (x, i, o) => { let k = 0; while (k < i.length - 1 && x >= (i[k] + i[k + 1]) / 2) k++; return o[k]; };
export const Extrapolation = { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' }, Extrapolate = Extrapolation;
const ease = Object.assign((t) => t, { in: (f) => f, out: (f) => f, inOut: (f) => f, bezier: () => (t) => t, linear: (t) => t, ease: (t) => t, quad: (t) => t, cubic: (t) => t, exp: (t) => t, sin: (t) => t, circle: (t) => t, back: () => (t) => t, elastic: () => (t) => t, bounce: (t) => t, poly: () => (t) => t });
export const Easing = ease;
const chain = new Proxy(function () {}, { get: (_t, k) => (k === 'build' ? () => () => ({}) : () => chain), apply: () => chain });
export const FadeIn = chain, FadeOut = chain, FadeInDown = chain, FadeInUp = chain, FadeOutUp = chain, FadeOutDown = chain, SlideInDown = chain, SlideInUp = chain, SlideInRight = chain, SlideInLeft = chain, SlideOutDown = chain, SlideOutRight = chain, SlideOutLeft = chain, ZoomIn = chain, ZoomOut = chain, Layout = chain, LinearTransition = chain, FadingTransition = chain, BounceIn = chain, StretchInY = chain, Keyframe = function () { return chain; };
export const ReduceMotion = { System: 'system', Always: 'always', Never: 'never' };
