// Stage stand-in for 'expo': native modules are fakes the fixture fills in (natives.js).
// Unknown methods do nothing. window.__emit(module, event, payload) plays a native event.
import React from 'react';
import { View } from 'react-native';
const mods = {};
const subs = {};
export function moduleFor(name) {
  if (mods[name]) return mods[name];
  const own = (globalThis.__NATIVE || {})[name] || {};
  const key = (e) => `${name}:${e}`;
  mods[name] = new Proxy(own, {
    get(t, k) {
      if (k === 'addListener') return (e, fn) => { (subs[key(e)] ??= new Set()).add(fn); return { remove: () => subs[key(e)].delete(fn) }; };
      if (k in t) return t[k];
      if (typeof k !== 'string' || k === 'then' || k === 'toJSON') return undefined;
      return () => undefined;
    },
    has: () => true,
  });
  return mods[name];
}
globalThis.__emit = (name, e, p) => (subs[`${name}:${e}`] || []).forEach((f) => f(p));
export const requireOptionalNativeModule = (n) => ((globalThis.__NATIVE || {})[n] === null ? null : moduleFor(n));
export const requireNativeModule = moduleFor;
// The keyboard: motion.mjs says when it is up (window.__keyboard(dp)), as the window's insets would.
const boards = new Set();
let board = 0;
globalThis.__keyboard = (h) => { board = h; boards.forEach((f) => f({ nativeEvent: { shown: h > 0, height: h, focused: true, editing: h > 0 } })); };
const Keyboard = ({ onKeyboard }) => { const f = React.useRef(onKeyboard); f.current = onKeyboard; React.useEffect(() => { const g = (e) => f.current(e); boards.add(g); if (board) g({ nativeEvent: { shown: true, height: board, focused: true, editing: true } }); return () => boards.delete(g); }, []); return null; };
// Home as a picture for the bar's glass: the runner takes it (stage.mjs, __shootHome).
const HomeLayer = ({ ref, ...p }) => { const el = React.useRef(null); React.useImperativeHandle(ref, () => ({ capture: () => globalThis.__shootHome ? globalThis.__layer(el.current) : Promise.resolve(null) }), []); return React.createElement(View, { ...p, ref: el }); };
export const requireNativeView = (n) => (n === 'HatchHomeLayer' ? HomeLayer : n === 'HatchKeyboard' ? Keyboard : (p) => React.createElement(View, p));
export class NativeModule {}
export class EventEmitter { addListener() { return { remove() {} }; } removeAllListeners() {} emit() {} }
export const registerRootComponent = () => {};
export default {};
