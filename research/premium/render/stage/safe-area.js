// Fixed phone insets (status bar 36, gesture bar 24): the web build of the real library reads 0.
import React from 'react';
import { View } from 'react-native';
const insets = { top: 36, bottom: 24, left: 0, right: 0 };
export const SafeAreaProvider = ({ children }) => React.createElement(View, { style: { flex: 1 } }, children);
export const useSafeAreaInsets = () => insets;
export const useSafeAreaFrame = () => ({ x: 0, y: 0, width: innerWidth, height: innerHeight });
export const SafeAreaView = ({ style, children }) => React.createElement(View, { style: [{ paddingTop: 36, paddingBottom: 24 }, style] }, children);
export const SafeAreaInsetsContext = React.createContext(insets);
export const initialWindowMetrics = { insets, frame: { x: 0, y: 0, width: 412, height: 892 } };
