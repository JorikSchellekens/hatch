// gesture-handler for the motion stage: one-finger pans, with manual activation, from mouse events.
import React from 'react';
import * as RN from 'react-native';
export * from '../shims/gesture-handler.js';
const known = new Map(); let tags = 0;
export const GestureStateManager = { activate: (t) => known.get(t)?.activate(), fail: (t) => known.get(t)?.fail(), begin() {}, deactivate() {} };
export const usePanGesture = (cfg) => { const r = React.useRef(null); r.current ??= { tag: ++tags }; r.current.cfg = cfg; return r.current; };
export const useTapGesture = () => ({}), useNativeGesture = useTapGesture;
export const ScrollView = RN.ScrollView;
export function GestureDetector({ gesture, children }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!gesture?.cfg) return;
    let st = null;
    const ev = (e) => { const b = ref.current.firstElementChild?.getBoundingClientRect() ?? { left: 0, top: 0 }; return { handlerTag: gesture.tag, numberOfPointers: 1, numberOfTouches: 1, x: e.clientX - b.left, y: e.clientY - b.top, absoluteX: e.clientX, absoluteY: e.clientY, translationX: e.clientX - st.x0, translationY: e.clientY - st.y0, velocityX: 0, velocityY: st.v, allTouches: [{ id: 0, absoluteX: e.clientX, absoluteY: e.clientY }], changedTouches: [{ id: 0, absoluteX: e.clientX, absoluteY: e.clientY }] }; };
    const call = (n, e) => gesture.cfg[n]?.(ev(e));
    const down = (e) => { if (gesture.cfg.enabled === false) return; st = { x0: e.clientX, y0: e.clientY, y: e.clientY, t: performance.now(), v: 0, on: false, dead: false, last: e }; known.set(gesture.tag, { activate: () => { if (st && !st.on && !st.dead) { st.on = true; call('onActivate', st.last); } }, fail: () => st && (st.dead = true) }); call('onTouchesDown', e); call('onBegin', e); if (!gesture.cfg.manualActivation && gesture.cfg.minDistance === 0) known.get(gesture.tag).activate(); };
    const move = (e) => { if (!st || st.dead) return; const now = performance.now(); if (now > st.t) st.v = ((e.clientY - st.y) / (now - st.t)) * 1000; st.y = e.clientY; st.t = now; st.last = e; call('onTouchesMove', e); if (!st.on && !gesture.cfg.manualActivation && Math.hypot(e.clientX - st.x0, e.clientY - st.y0) > (gesture.cfg.minDistance ?? 10)) known.get(gesture.tag).activate(); if (st?.on) call('onUpdate', e); };
    const up = (e) => { if (!st) return; call('onTouchesUp', e); if (st.on) call('onDeactivate', e); call('onFinalize', e); st = null; };
    const el = ref.current; el.addEventListener('mousedown', down, true); addEventListener('mousemove', move, true); addEventListener('mouseup', up, true);
    return () => { el.removeEventListener('mousedown', down, true); removeEventListener('mousemove', move, true); removeEventListener('mouseup', up, true); };
  }, [gesture]);
  return React.createElement('div', { ref, style: { display: 'contents' } }, children);
}
export default {};
