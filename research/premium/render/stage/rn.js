// react-native for the stage: the status bar's icon colour is real (screens.mjs draws it).
export * from '../shims/rn.js';
import React from 'react';
const set = (s) => { if (s) { globalThis.__barStyle = s; globalThis.__drawStatus && globalThis.__drawStatus(); } };
const stack = [];
const top = () => set(stack.length ? stack[stack.length - 1].s : 'default');
export function StatusBar({ barStyle }) {
  const me = React.useRef({ s: barStyle });
  React.useLayoutEffect(() => { me.current.s = barStyle || me.current.s; top(); }, [barStyle]);
  React.useLayoutEffect(() => { stack.push(me.current); top(); return () => { stack.splice(stack.indexOf(me.current), 1); top(); }; }, []);
  return null;
}
StatusBar.setBarStyle = set; StatusBar.currentHeight = 36; StatusBar.setHidden = StatusBar.setTranslucent = StatusBar.setBackgroundColor = () => {};
import { Image as RNImage, useWindowDimensions as dims } from '../node_modules/react-native-web/dist/index.js';
export const useWindowDimensions = () => ({ ...dims(), fontScale: globalThis.__SCENE?.fontScale ?? 1 });
export const PixelRatio = { get: () => 2, getFontScale: () => globalThis.__SCENE?.fontScale ?? 1, getPixelSizeForLayoutSize: (n) => Math.round(n * 2), roundToNearestPixel: (n) => Math.round(n * 2) / 2 };
export const BackHandler = { addEventListener: () => ({ remove() {} }), exitApp() {} };
export const ToastAndroid = { show() {}, SHORT: 0, LONG: 1 };
export const PermissionsAndroid = { PERMISSIONS: { POST_NOTIFICATIONS: 'n', RECORD_AUDIO: 'm' }, RESULTS: {}, request: async () => 'granted', check: async () => !globalThis.__SCENE?.denied, requestMultiple: async () => ({}) };
export const Linking = { getInitialURL: async () => null, addEventListener: () => ({ remove() {} }), openURL: async () => {}, openSettings: async () => {} };
export const Share = { share: async () => ({}) };
export const AccessibilityInfo = { isReduceMotionEnabled: async () => false, isScreenReaderEnabled: async () => false, addEventListener: () => ({ remove() {} }), announceForAccessibility() {}, sendAccessibilityEvent() {} };
export const Platform = { OS: 'android', Version: 36, select: (o) => ('android' in o ? o.android : 'native' in o ? o.native : o.default), constants: {} };
// Android's balanced line breaks, as the browser's.
import { Text as RNText } from '../shims/rn.js';
export const Text = React.forwardRef(({ textBreakStrategy, style, onTextLayout, maxFontSizeMultiplier: most, ...p }, ref) => {
  if (p.allowFontScaling === false) p.dataSet = { ...p.dataSet, most: 1 };
  else if (most) p.dataSet = { ...p.dataSet, most };
  const el = React.useRef(null);
  React.useEffect(() => {
    if (!onTextLayout || !el.current) return;
    const box = el.current.getBoundingClientRect(), r = document.createRange();
    r.selectNodeContents(el.current);
    const line = [...r.getClientRects()].pop();
    onTextLayout({ nativeEvent: { lines: line ? [{ x: line.left - box.left, y: line.top - box.top, width: line.width, height: line.height }] : [] } });
  }, [p.children]);
  return React.createElement(RNText, { ...p, ref: (e) => { el.current = e; if (typeof ref === 'function') ref(e); else if (ref) ref.current = e; }, style: textBreakStrategy === 'balanced' ? [style, { textWrap: 'balance' }] : style });
});
// Android's fading edges: as long as there is more that way, up to `fadingEdgeLength`.
import { ScrollView as RNScroll } from '../shims/rn.js';
export const ScrollView = React.forwardRef(({ fadingEdgeLength: f, style, ...p }, ref) => {
  const el = React.useRef(null);
  const fade = () => { const e = el.current?.getScrollableNode?.() ?? el.current; if (!f || !e?.style) return; const up = Math.min(f, e.scrollTop), down = Math.min(f, e.scrollHeight - e.clientHeight - e.scrollTop); e.style.webkitMaskImage = `linear-gradient(rgba(0,0,0,${1 - up / f}), #000 ${f}px, #000 calc(100% - ${f}px), rgba(0,0,0,${1 - Math.max(0, down) / f}))`; };
  React.useEffect(() => { fade(); const e = el.current?.getScrollableNode?.() ?? el.current; e?.addEventListener?.('scroll', fade); return () => e?.removeEventListener?.('scroll', fade); });
  return React.createElement(RNScroll, { ...p, style, ref: (e) => { el.current = e; if (typeof ref === 'function') ref(e); else if (ref) ref.current = e; } });
});
// A field of several lines starts as one, as Android's does (a browser's starts as two).
import { TextInput as RNInput } from '../shims/rn.js';
export const TextInput = React.forwardRef((p, ref) => React.createElement(RNInput, { ...p, ref, ...(p.maxFontSizeMultiplier ? { dataSet: { ...p.dataSet, most: p.maxFontSizeMultiplier } } : null), ...(p.multiline && !p.numberOfLines ? { rows: 1 } : null), ...(p.submitBehavior === 'submit' ? { blurOnSubmit: true } : null) }));

/** The pictures of an app's past are real ones, taken for the website (stage.mjs puts them beside the page). */
const drawn = (source) => (source?.uri?.startsWith('file:///Hatch/apps/') ? { ...source, uri: `/snap-${source.uri.split('/')[5]}.png` } : source);
export const Image = React.forwardRef(({ source, fadeDuration, ...p }, ref) => React.createElement(RNImage, { ...p, source: drawn(source), ref }));
