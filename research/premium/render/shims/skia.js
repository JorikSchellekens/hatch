// Web stand-in for @shopify/react-native-skia: canvases draw nothing (the wave is decoration).
import React from 'react';
import { View } from 'react-native';
export const Canvas = ({ style, children }) => React.createElement(View, { style });
const Nothing = () => null;
export const Path = Nothing, Points = Nothing, Circle = Nothing, Group = Nothing, Rect = Nothing, RoundedRect = Nothing, Line = Nothing, LinearGradient = Nothing, Paint = Nothing, Blur = Nothing, Text = Nothing, Image = Nothing, BlurMask = Nothing, Shadow = Nothing, vec = (x, y) => ({ x, y });
export const Skia = new Proxy({}, { get: () => new Proxy(() => ({}), { get: () => () => ({}), apply: () => ({}) }) });
export const useClock = () => ({ value: 0 });
export const useFont = () => null;
export const useImage = () => null;
export const usePathValue = () => ({ value: null });
export default {};
