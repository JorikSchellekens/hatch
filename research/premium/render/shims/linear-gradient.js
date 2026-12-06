// Web stand-in for expo-linear-gradient: a CSS linear-gradient.
import React from 'react';
import { View } from 'react-native';
export function LinearGradient({ colors = [], start, end, locations, style, children, ...rest }) {
  const s = start ? (Array.isArray(start) ? { x: start[0], y: start[1] } : start) : { x: 0.5, y: 0 };
  const e = end ? (Array.isArray(end) ? { x: end[0], y: end[1] } : end) : { x: 0.5, y: 1 };
  const deg = (Math.atan2(e.x - s.x, -(e.y - s.y)) * 180) / Math.PI;
  const stops = colors.map((c, i) => `${c}${locations ? ` ${locations[i] * 100}%` : ''}`).join(', ');
  return React.createElement(View, { ...rest, style: [style, { backgroundImage: `linear-gradient(${deg}deg, ${stops})` }] }, children);
}
export default LinearGradient;
