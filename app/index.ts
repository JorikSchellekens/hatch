import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@hatch/kit';
import Grid from './src/Grid';
import MiniAppHost from './src/runtime/MiniAppHost';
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
