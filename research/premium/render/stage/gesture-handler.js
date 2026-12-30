import * as RN from 'react-native';
export * from '../shims/gesture-handler.js';
// A scene can put a finger down: __pan is the bar's own gesture.
export const usePanGesture = (g) => ((globalThis.__pan = g), {});
export const useTapGesture = () => ({}), useNativeGesture = useTapGesture;
export const GestureStateManager = { activate() {}, fail() {}, begin() {}, deactivate() {} };
export const ScrollView = RN.ScrollView;
export default {};
