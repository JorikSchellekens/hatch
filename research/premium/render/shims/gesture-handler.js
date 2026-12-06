// Web stand-in for react-native-gesture-handler: gestures do nothing, children render.
import React from 'react';
import * as RN from 'react-native';
const pass = ({ children }) => React.createElement(React.Fragment, null, children);
export const GestureHandlerRootView = ({ style, children }) => React.createElement(RN.View, { style: [{ flex: 1 }, style] }, children);
export const GestureDetector = pass;
const g = () => new Proxy({}, { get: (_t, k) => (k === 'toGestureArray' ? () => [] : () => g()) });
export const Gesture = new Proxy({}, { get: () => g });
export const Swipeable = pass, ScrollView = RN.ScrollView, FlatList = RN.FlatList, Pressable = RN.Pressable, TouchableOpacity = RN.TouchableOpacity;
export const RectButton = (p) => React.createElement(RN.Pressable, p), BaseButton = RectButton, BorderlessButton = RectButton;
export const State = {}, Directions = {};
export default {};
