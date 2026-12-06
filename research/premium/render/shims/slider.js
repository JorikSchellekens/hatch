// Web stand-in for @react-native-community/slider: a drawn track and thumb.
import React from 'react';
import { View } from 'react-native';
export default function Slider({ value = 0, minimumValue = 0, maximumValue = 1, minimumTrackTintColor = '#666', maximumTrackTintColor = '#ccc', thumbTintColor, style }) {
  const f = Math.max(0, Math.min(1, (value - minimumValue) / (maximumValue - minimumValue || 1)));
  return React.createElement(View, { style: [{ height: 40, justifyContent: 'center' }, style] },
    React.createElement(View, { style: { height: 4, borderRadius: 2, backgroundColor: maximumTrackTintColor } }),
    React.createElement(View, { style: { position: 'absolute', left: 0, width: `${f * 100}%`, height: 4, borderRadius: 2, backgroundColor: minimumTrackTintColor } }),
    React.createElement(View, { style: { position: 'absolute', left: `${f * 100}%`, marginLeft: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: thumbTintColor || minimumTrackTintColor } }));
}
