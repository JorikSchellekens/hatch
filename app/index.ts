// speed test: JS-only change for the warm CI measurement (revert after)
import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@hatch/kit';
import Grid from './src/Grid';
import MiniAppHost from './src/runtime/MiniAppHost';
import HomeHost from './src/home/HomeHost';
import { installGlobalErrorHandler } from './src/runtime/errors';

installGlobalErrorHandler();

function Main() {
  return React.createElement(
    GestureHandlerRootView,
    { style: { flex: 1 } },
    React.createElement(SafeAreaProvider, null, React.createElement(ThemeProvider, null, React.createElement(Grid)))
  );
}

// "main" is the MainActivity surface (the grid). "HatchMiniApp" is mounted by
// every MiniAppActivity, all in this one React instance.
registerRootComponent(Main);
AppRegistry.registerComponent('HatchMiniApp', () => MiniAppHost);
// "HatchHome" is the HOME activity (Hatch as the default home app), in its own
// React instance (modules/hatch-launcher HomeHost.kt).
AppRegistry.registerComponent('HatchHome', () => HomeHost);
