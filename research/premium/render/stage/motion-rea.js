// reanimated for the motion stage (motion.mjs): springs, timings, fades and colours run for
// real, frame by frame, on the page's own clock. The spring is Reanimated's: mass, stiffness,
// damping, velocity, overshootClamping.
import React from 'react';
import * as RN from 'react-native';
export * from '../shims/reanimated.js';
const bus = new Set();
let dirty = false;
const tell = () => { if (dirty) return; dirty = true; queueMicrotask(() => { dirty = false; bus.forEach((f) => f()); }); };
const live = new Set();
let looping = false;
const loop = () => { if (looping) return; looping = true; let last = performance.now(); const f = (now) => { const dt = Math.min(64, now - last); last = now; [...live].forEach((s) => s.__step(dt, now)); if (live.size) requestAnimationFrame(f); else looping = false; }; requestAnimationFrame(f); };
const isAnim = (v) => v && typeof v === 'object' && v.__anim2;
const run = (a, from, v0) => a.__anim2(from, v0);
export const withSpring = (to, c = {}, cb) => ({ to, __anim2: (from, v0) => {
  let x = from, v = c.velocity ?? v0 ?? 0; const { mass = 1, stiffness = 900, damping = 120, overshootClamping } = c; const side = Math.sign(to - from), size = Math.abs(to - from) || 1;
  return (dt) => { for (let i = 0; i < dt * 4; i++) { v += ((-stiffness * (x - to) - damping * v) / mass) * 0.00025; x += v * 0.00025; if (overshootClamping && side && Math.sign(to - x) !== side) return { x: to, v: 0, done: true, cb }; } const done = Math.abs(x - to) / size < 1e-3 && Math.abs(v) / size < 1e-2; return { x: done ? to : x, v, done, cb }; };
} });
export const withTiming = (to, c = {}, cb) => ({ to, __anim2: (from) => { let t = 0; const d = c.duration ?? 300, e = c.easing ?? ((p) => p); return (dt) => { t += dt; const p = d ? Math.min(1, t / d) : 1; return { x: typeof from === 'number' ? from + (to - from) * e(p) : to, v: 0, done: p >= 1, cb }; }; } });
export const withDelay = (ms, a) => ({ to: a.to ?? a, __anim2: (from) => { let t = 0, r = null; return (dt) => { if (t < ms) { t += dt; if (t < ms) return { x: from, v: 0 }; } r ??= isAnim(a) ? run(a, from) : () => ({ x: a, v: 0, done: true }); return r(dt); }; } });
export const withSequence = (...as) => ({ to: as[as.length - 1].to, __anim2: (from) => { let i = 0, r = run(as[0], from); return (dt) => { const s = r(dt); if (s.done && i < as.length - 1) { s.cb?.(true); r = run(as[++i], s.x); return { x: s.x, v: 0 }; } return s; }; } });
export const withRepeat = (a, n = 2, rev = false) => ({ to: a.to, __anim2: (from) => { let k = 0, lo = from, r = run(a, from), end = a.to; return (dt) => { const s = r(dt); if (s.done && (n < 0 || ++k < n)) { const back = rev && end === a.to; const start = rev ? s.x : lo; end = back ? lo : a.to; r = run(rev ? { ...a, __anim2: (f) => withTiming(end, { duration: 600 }).__anim2(f) } : a, start); return { x: s.x, v: 0 }; } return s; }; } });
export const cancelAnimation = (s) => s.__stop?.();
export const makeMutable = (v0) => {
  let v = v0, vel = 0, stepper = null, cb = null;
  const s = {
    __stop() { if (stepper) { stepper = null; live.delete(s); const c = cb; cb = null; c?.(false); } },
    __step(dt) { const r = stepper?.(dt); if (!r) return; v = r.x; vel = r.v ?? 0; cb = r.cb ?? cb; if (r.done) { stepper = null; live.delete(s); cb = null; r.cb?.(true); } tell(); },
    get value() { return v; },
    set value(x) { s.__stop(); if (isAnim(x)) { stepper = run(x, v, vel); live.add(s); loop(); } else { v = x; vel = 0; tell(); } },
    get() { return v; }, set(x) { s.value = typeof x === 'function' ? x(v) : x; }, modify(f) { v = f ? f(v) ?? v : v; tell(); }, addListener() {}, removeListener() {},
  };
  return s;
};
export const useSharedValue = (v) => { const r = React.useRef(null); return (r.current ??= makeMutable(v)); };
export const useDerivedValue = (f) => { const r = React.useRef(f); r.current = f; return React.useRef({ get value() { const x = r.current(); return isAnim(x) ? x.to : x; }, get() { return this.value; } }).current; };
export const useAnimatedReaction = (prep, react, deps) => { const prev = React.useRef(null); React.useEffect(() => { const go = () => { const v = prep(); if (JSON.stringify(v) === JSON.stringify(prev.current)) return; const p = prev.current; prev.current = v; react(v, p); }; go(); bus.add(go); return () => bus.delete(go); }, deps); };
const frames = (f) => { const r = React.useRef(f); r.current = f; const on = React.useRef(true); React.useEffect(() => { let id, t0 = null, last = null; const go = (t) => { t0 ??= t; if (on.current) try { r.current({ timeSincePreviousFrame: last == null ? null : t - last, timeSinceFirstFrame: t - t0, timestamp: t }); } catch {} last = t; id = requestAnimationFrame(go); }; id = requestAnimationFrame(go); return () => cancelAnimationFrame(id); }, []); return React.useRef({ setActive(v) { on.current = v; }, isActive: true }).current; };
export const useFrameCallback = frames;
export const useScrollViewOffset = () => useSharedValue(0);
export const useAnimatedScrollHandler = (h) => (e) => { const f = typeof h === 'function' ? h : h.onScroll; try { f && f(e.nativeEvent ?? e); } catch {} };
const rgba = (c) => { if (Array.isArray(c)) return c; let m; if ((m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c))) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) / 255 : 1]; } m = String(c).match(/[\d.]+/g); return m ? [...m.slice(0, 3).map(Number), m[3] == null ? 1 : +m[3]] : [0, 0, 0, 0]; };
export const interpolateColor = (x, i, o) => { let k = 1; while (k < i.length - 1 && x > i[k]) k++; const p = Math.min(1, Math.max(0, (x - i[k - 1]) / (i[k] - i[k - 1] || 1))), a = rgba(o[k - 1]), b = rgba(o[k]); const c = a.map((n, j) => n + (b[j] - n) * p); return `rgba(${c.slice(0, 3).map(Math.round)},${+c[3].toFixed(3)})`; };
// Cubic beziers as Reanimated solves them.
const bez = (x1, y1, x2, y2) => (p) => { if (p <= 0 || p >= 1) return p; let lo = 0, hi = 1, t = p; const at = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3; for (let i = 0; i < 24; i++) { t = (lo + hi) / 2; if (at(t, x1, x2) < p) lo = t; else hi = t; } return at(t, y1, y2); };
const lin = (t) => t, quad = (t) => t * t;
export const Easing = { linear: lin, ease: bez(0.42, 0, 1, 1), quad, cubic: (t) => t ** 3, sin: (t) => 1 - Math.cos((t * Math.PI) / 2), in: (f) => f, out: (f) => (t) => 1 - f(1 - t), inOut: (f) => (t) => (t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2), bezier: bez };
const fade = (o = {}) => ({ ...o, duration: (d) => fade({ ...o, d }), delay: (w) => fade({ ...o, w }), __fade: o });
export const FadeIn = fade({ d: 300 }), FadeOut = fade({ d: 300 });
const flat = (st) => (Array.isArray(st) ? Object.assign({}, ...st.map(flat)) : st && st.__anim ? safe(st.__anim) : RN.StyleSheet.flatten(st) ?? {});
const safe = (f) => { try { const o = { ...f() }; for (const k in o) if (isAnim(o[k])) o[k] = o[k].to; return o; } catch { return {}; } };
const wrap = (C) => React.forwardRef(({ entering, exiting, layout, animatedProps, style, ...p }, ref) => {
  const [, bump] = React.useReducer((x) => x + 1, 0);
  const inn = useSharedValue(entering?.__fade ? 0 : 1);
  React.useEffect(() => { const f = entering?.__fade; if (f) inn.value = withDelay(f.w ?? 0, withTiming(1, { duration: f.d })); bus.add(bump); return () => bus.delete(bump); }, []);
  const s = flat(style);
  return React.createElement(C, { ref, ...p, style: inn.value < 1 ? { ...s, opacity: (s.opacity ?? 1) * inn.value } : s, ...(animatedProps?.__anim ? safe(animatedProps.__anim) : animatedProps || {}) });
});
export const createAnimatedComponent = wrap;
export const View = wrap(RN.View), Text = wrap(RN.Text), ScrollView = wrap(RN.ScrollView), Image = wrap(RN.Image), FlatList = wrap(RN.FlatList);
export default { View, Text, ScrollView, Image, FlatList, Pressable: wrap(RN.Pressable), createAnimatedComponent };
