// Hatch's own full screens (first run, setup, rescue, Getting fixed): the status bar's clock and
// icons, dark on a light screen. Their window starts with light icons. Inside their ThemeProvider.
import React from 'react';
import { StatusBar } from 'react-native';
import { useTheme } from '@hatch/kit';

export default function ScreenStatusBar() {
  return <StatusBar barStyle={useTheme().dark ? 'light-content' : 'dark-content'} />;
}
