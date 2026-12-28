import * as RN from 'react-native';
export * from '../shims/gesture-handler.js';
export const usePanGesture = () => ({}), useTapGesture = usePanGesture, useNativeGesture = usePanGesture;
export const GestureStateManager = { activate() {}, fail() {}, begin() {}, deactivate() {} };
export const ScrollView = RN.ScrollView;
export default {};
