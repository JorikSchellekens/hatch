// react-native-paper wraps every theme in a plain full-size view. Android flattens it away; a browser lets it take every touch.
import React from 'react';
import { View } from 'react-native';
export default ({ children }) => React.createElement(View, { pointerEvents: 'box-none', style: { flex: 1 } }, children);
