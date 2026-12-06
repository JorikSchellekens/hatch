import React from 'react';
import { View } from 'react-native';
export const BlurView = ({ style, children, intensity, tint, ...p }) => React.createElement(View, { ...p, style: [style, { backdropFilter: 'blur(16px)' }] }, children);
export default BlurView;
