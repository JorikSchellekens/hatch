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
import { useWindowDimensions as dims } from '../node_modules/react-native-web/dist/index.js';
export const useWindowDimensions = () => ({ ...dims(), fontScale: globalThis.__SCENE?.fontScale ?? 1 });
export const PixelRatio = { get: () => 2, getFontScale: () => globalThis.__SCENE?.fontScale ?? 1, getPixelSizeForLayoutSize: (n) => Math.round(n * 2), roundToNearestPixel: (n) => Math.round(n * 2) / 2 };
export const BackHandler = { addEventListener: () => ({ remove() {} }), exitApp() {} };
export const ToastAndroid = { show() {}, SHORT: 0, LONG: 1 };
export const PermissionsAndroid = { PERMISSIONS: { POST_NOTIFICATIONS: 'n', RECORD_AUDIO: 'm' }, RESULTS: {}, request: async () => 'granted', check: async () => !globalThis.__SCENE?.denied, requestMultiple: async () => ({}) };
export const Linking = { getInitialURL: async () => null, addEventListener: () => ({ remove() {} }), openURL: async () => {}, openSettings: async () => {} };
export const Share = { share: async () => ({}) };
export const AccessibilityInfo = { isReduceMotionEnabled: async () => false, isScreenReaderEnabled: async () => false, addEventListener: () => ({ remove() {} }), announceForAccessibility() {} };
export const Platform = { OS: 'android', Version: 36, select: (o) => ('android' in o ? o.android : 'native' in o ? o.native : o.default), constants: {} };
// Android's balanced line breaks, as the browser's.
import { Text as RNText } from '../shims/rn.js';
export const Text = React.forwardRef(({ textBreakStrategy, style, ...p }, ref) => React.createElement(RNText, { ...p, ref, style: textBreakStrategy === 'balanced' ? [style, { textWrap: 'balance' }] : style }));
// A field of several lines starts as one, as Android's does (a browser's starts as two).
import { TextInput as RNInput } from '../shims/rn.js';
export const TextInput = React.forwardRef((p, ref) => React.createElement(RNInput, { ...p, ref, ...(p.multiline && !p.numberOfLines ? { rows: 1 } : null) }));
