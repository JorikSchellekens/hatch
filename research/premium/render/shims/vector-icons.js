// Web stand-in for @expo/vector-icons: icon fonts loaded by @font-face (page.html).
import React from 'react';
import { Text } from 'react-native';
import MCI from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
import MI from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json';
import ION from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json';
import FEA from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Feather.json';
function set(map, family) {
  const C = ({ name, size = 24, color, style }) => {
    const cp = map[name];
    return React.createElement(Text, { selectable: false, style: [{ fontFamily: family, fontSize: size, lineHeight: size, color, fontWeight: 'normal', fontStyle: 'normal' }, style] }, cp ? String.fromCodePoint(cp) : '?');
  };
  C.glyphMap = map;
  return C;
}
export const MaterialCommunityIcons = set(MCI, 'MaterialCommunityIcons');
export const MaterialIcons = set(MI, 'MaterialIcons');
export const Ionicons = set(ION, 'Ionicons');
export const Feather = set(FEA, 'Feather');
export default MaterialCommunityIcons;
