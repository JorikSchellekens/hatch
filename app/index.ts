import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@hatch/kit';
import Grid from './src/Grid';
import MiniAppHost from './src/runtime/MiniAppHost';
import HomeHost from './src/home/HomeHost';
import Rescue from './src/rescue/Rescue';
import { installGlobalErrorHandler } from './src/runtime/errors';
import { registerAutomationTask } from './src/runtime/automationTask';

installGlobalErrorHandler();
// Automations run apps' actions here with no screen (SPEC 6.9, native Automations.kt).
registerAutomationTask();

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
// "HatchRescue" is the rescue screen (RescueActivity, SPEC 3.3): compiled in, in
// this shared instance, so a home that crashes in a loop cannot reach it.
AppRegistry.registerComponent('HatchRescue', () => Rescue);
