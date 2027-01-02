import * as RN from 'react-native';
import * as real from './motion-gesture.js';
export * from '../shims/gesture-handler.js';
// A scene can put a finger down: __pan is the bar's own gesture. A pan that takes over from a press by itself (icons on home) follows the mouse, in a scene with `finger` every one does (the sheet, the field).
export const usePanGesture = (g) => { const pan = real.usePanGesture(g); if (globalThis.__SCENE?.finger || (g.cancelsJSResponder && g.manualActivation)) return pan; globalThis.__pan = g; return {}; };
export const useTapGesture = () => ({}), useNativeGesture = useTapGesture;
export const GestureStateManager = real.GestureStateManager;
export const GestureDetector = real.GestureDetector;
export const ScrollView = RN.ScrollView;
export default {};
