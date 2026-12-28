import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import React from 'react';
import { registerAutomationTask } from './src/runtime/automationTask';

// Rules run apps' actions here with no screen (SPEC 6.9, native Rules.kt).
registerAutomationTask();

// Each React instance runs this entry point. Load only the screens it actually mounts.
function surface<T>(load: () => T): () => T {
  return () => {
    const { installGlobalErrorHandler }: typeof import('./src/runtime/errors') = require('./src/runtime/errors');
    installGlobalErrorHandler();
    return load();
  };
}

const loadGrid = surface(() => (require('./src/Grid') as typeof import('./src/Grid')).default);

function Main() {
  const Grid = loadGrid();
  const { GestureHandlerRootView }: typeof import('react-native-gesture-handler') = require('react-native-gesture-handler');
  const { SafeAreaProvider }: typeof import('react-native-safe-area-context') = require('react-native-safe-area-context');
  const { ThemeProvider }: typeof import('@hatch/kit') = require('@hatch/kit');
  return React.createElement(
    GestureHandlerRootView,
    { style: { flex: 1 } },
    React.createElement(SafeAreaProvider, null, React.createElement(ThemeProvider, null, React.createElement(Grid)))
  );
}

// "main" is the MainActivity surface (the grid). "HatchMiniApp" is mounted by
// every MiniAppActivity, all in this one React instance.
registerRootComponent(Main);
AppRegistry.registerComponent('HatchMiniApp', surface(() => require('./src/runtime/MiniAppHost').default));
// "HatchHome" is the HOME activity (Hatch as the default home app), in its own
// React instance (modules/hatch-launcher HomeHost.kt).
AppRegistry.registerComponent('HatchHome', surface(() => require('./src/home/HomeHost').default));
// "HatchRescue" is the rescue screen (RescueActivity, SPEC 3.3): compiled in, in
// this shared instance, so a home that crashes in a loop cannot reach it.
AppRegistry.registerComponent('HatchRescue', surface(() => require('./src/rescue/Rescue').default));
// "HatchBubbleSheet" is the Hatch bar over an Android app (BubbleSheetActivity, opened by
// the Hatch bubble or the assistant gesture), in the home screen's instance (HomeHost.kt),
// where changes to Android apps run as turns.
AppRegistry.registerComponent('HatchBubbleSheet', surface(() => require('./src/bubble/BubbleSheet').default));
