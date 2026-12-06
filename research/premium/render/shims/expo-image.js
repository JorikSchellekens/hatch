import React from 'react';
import { Image as RNImage } from 'react-native';
export const Image = ({ source, contentFit, ...p }) => React.createElement(RNImage, { ...p, source: typeof source === 'string' ? { uri: source } : source, resizeMode: contentFit === 'contain' ? 'contain' : 'cover' });
export default Image;
