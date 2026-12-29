// versionCode is the CI run number (SPEC section 10); local builds use 1.
const versionCode = Number(process.env.HATCH_VERSION_CODE || 1);

module.exports = {
  expo: {
    name: 'Hatch',
    slug: 'hatch',
    version: '0.1.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    android: {
      package: 'dev.hatch',
      versionCode,
      adaptiveIcon: {
        backgroundColor: '#056b5b', // Crack logo (design/logo, export.sh)
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      // No R8: mini-apps reach native APIs dynamically at runtime, and R8 broke WorkManager's Room init.
      ['expo-build-properties', { android: { minSdkVersion: 29, enableMinifyInReleaseBuilds: false, enableShrinkResourcesInReleaseBuilds: false } }],
      'expo-audio',
      'expo-image',
      'expo-sharing',
      ['react-native-ble-plx', { isBackgroundEnabled: true, neverForLocation: false }],
      'expo-video',
      'expo-web-browser',
      'expo-mail-composer',
      'expo-localization',
      'expo-font',
      'expo-status-bar',
      'expo-sqlite',
      'expo-secure-store',
      'expo-background-task',
      '@react-native-community/datetimepicker',
      './plugins/withHatch',
      './plugins/withMountOrder',
      './plugins/withReactDoors',
      './plugins/withRestoreScreen',
      './plugins/withHatchLauncher',
      './plugins/withHatchSplash',
      // v2 engine: bundled runtime in jniLibs, hatchd asset, backup excludes.
      './plugins/withHatchEngine',
    ],
  },
};
