// Stage stand-in for reanimated: final values, but derived values stay live, reactions
// run, and finished animations call back, so screens reach the state a person sees.
import React from 'react';
import * as base from '../shims/reanimated.js';
export * from '../shims/reanimated.js';
const B = base.default;
const bus = globalThis.__reaBus || (globalThis.__reaBus = new Set());
const tick = () => bus.forEach((f) => f());
const wrapSet = (s) => {
  const d = { get value() { return s.value; }, set value(v) { s.value = unwrap(v); tick(); }, get() { return s.value; }, set(v) { d.value = typeof v === 'function' ? v(s.value) : v; }, modify(f) { s.value = f ? f(s.value) ?? s.value : s.value; tick(); }, addListener() {}, removeListener() {} };
  return d;
};
const unwrap = (v) => (v && v.__done ? (setTimeout(() => v.__done(true), 0), v.to) : v);
export const makeMutable = (v) => wrapSet(base.makeMutable(v));
export const useSharedValue = (v) => { const r = React.useRef(null); return (r.current ??= makeMutable(v)); };
export const useDerivedValue = (f) => { const r = React.useRef(f); r.current = f; const o = React.useRef({ get value() { return r.current(); }, get() { return r.current(); } }); return o.current; };
export const useAnimatedReaction = (prep, react, deps) => { const prev = React.useRef(null); React.useEffect(() => { const run = () => { const v = prep(); if (JSON.stringify(v) === JSON.stringify(prev.current)) return; const p = prev.current; prev.current = v; react(v, p); }; run(); bus.add(run); return () => bus.delete(run); }, deps); };
export const withTiming = (to, _c, cb) => (cb ? { __done: cb, to } : to);
export const withSpring = withTiming;
export const withDelay = (_d, v) => v;
export const withRepeat = (v) => (v && v.__done ? v.to : v);
export const withSequence = (...v) => v[v.length - 1];
export const useFrameCallback = (f, autostart = true) => {
  const r = React.useRef(f); r.current = f;
  const id = React.useRef(0);
  const [clock] = React.useState(() => ({
    isActive: autostart,
    setActive(on) {
      clearInterval(id.current); clock.isActive = on;
      let n = 0;
      // window.__frameMs(n): how long frame n took, to play a phone that is too slow.
      if (on) id.current = setInterval(() => { if (n++ > 70) return clearInterval(id.current); try { r.current({ timeSincePreviousFrame: window.__frameMs?.(n) ?? 32, timeSinceFirstFrame: n * 32, timestamp: n * 32 }); } catch {} }, 12);
    },
  }));
  React.useEffect(() => { if (autostart) clock.setActive(true); return () => clearInterval(id.current); }, []);
  return clock;
};
export const useScrollViewOffset = () => useSharedValue(0);
export const useAnimatedScrollHandler = (h) => (e) => { const f = typeof h === 'function' ? h : h.onScroll; try { f && f(e.nativeEvent ?? e); } catch {} };
export default B;
export const scrollTo = (ref, x, y) => { const el = ref.current; (el?.scrollTo ? el : el?.getScrollableNode?.())?.scrollTo?.({ x, y, left: x, top: y }); };
