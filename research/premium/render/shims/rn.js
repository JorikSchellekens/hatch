// react-native for the web renderer: react-native-web plus the few native-only names libraries import.
export * from '../node_modules/react-native-web/dist/index.js';
export const TurboModuleRegistry = { get: () => null, getEnforcing: () => null };
export const codegenNativeComponent = () => 'View';
export const requireNativeComponent = () => 'View';
export const UIManager = { getViewManagerConfig: () => null, hasViewManagerConfig: () => false };
export const NativeModules = {};
