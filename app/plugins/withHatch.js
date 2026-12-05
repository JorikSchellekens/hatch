// Hatch config plugin: manifest entries (SPEC section 9), mini-app activity,
// fixed release signing (SPEC section 10), arm64-only ABI, and shipping
// apps-default/ inside the APK assets.
const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withGradleProperties,
  withDangerousMod,
  AndroidConfig,
} = require('expo/config-plugins');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const PERMISSIONS = [
  // Network and Wi-Fi
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_WIFI_STATE',
  'android.permission.CHANGE_WIFI_MULTICAST_STATE',
  'android.permission.CHANGE_NETWORK_STATE',
  'android.permission.NEARBY_WIFI_DEVICES',
  // Bluetooth (legacy two are capped below)
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_ADVERTISE',
  // Location
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  // Device
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.HIGH_SAMPLING_RATE_SENSORS',
  'android.permission.READ_CONTACTS',
  'android.permission.READ_CALENDAR',
  // Services, storage, packages
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.QUERY_ALL_PACKAGES',
  'android.permission.REQUEST_DELETE_PACKAGES',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  // Launcher
  'android.permission.BIND_APPWIDGET',
  // Termux
  'com.termux.permission.RUN_COMMAND',
];
const LEGACY_BT = ['android.permission.BLUETOOTH', 'android.permission.BLUETOOTH_ADMIN'];

function withManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const perms = (manifest['uses-permission'] = manifest['uses-permission'] || []);
    const byName = new Map(perms.map((p) => [p.$['android:name'], p]));
    for (const name of PERMISSIONS) {
      if (!byName.has(name)) perms.push({ $: { 'android:name': name } });
    }
    for (const name of LEGACY_BT) {
      const p = byName.get(name) || { $: { 'android:name': name } };
      p.$['android:maxSdkVersion'] = '30';
      if (!byName.has(name)) perms.push(p);
    }
    // BLUETOOTH_SCAN must NOT carry neverForLocation (SPEC section 9): Hatch apps may derive location.
    const scan = perms.find((p) => p.$['android:name'] === 'android.permission.BLUETOOTH_SCAN');
    if (scan) {
      delete scan.$['android:usesPermissionFlags'];
      scan.$['tools:remove'] = 'android:usesPermissionFlags';
    }

    // <queries>: Termux and launcher intents.
    manifest.queries = [
      {
        package: [{ $: { 'android:name': 'com.termux' } }],
        intent: [
          {
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
          },
          {
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HOME' } }],
          },
        ],
      },
    ];

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:usesCleartextTraffic'] = 'true';
    app.activity = app.activity || [];
    const main = app.activity.find((a) => a.$['android:name'] === '.MainActivity');
    const name = 'dev.hatch.runtime.MiniAppActivity';
    if (!app.activity.some((a) => a.$['android:name'] === name)) {
      app.activity.push({
        $: {
          'android:name': name,
          'android:exported': 'false',
          'android:documentLaunchMode': 'intoExisting',
          // Not the splash theme MainActivity starts with: mini-apps open straight to content.
          'android:theme': '@style/AppTheme',
          'android:configChanges': main
            ? main.$['android:configChanges']
            : 'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|smallestScreenSize',
          'android:windowSoftInputMode': 'adjustResize',
          'android:screenOrientation': 'portrait',
        },
      });
    }
    return cfg;
  });
}

function withSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes('// hatch-release-signing')) return cfg;
    const releaseCfg = `
        // hatch-release-signing: fixed keystore committed at keystore/hatch.jks (SPEC section 10)
        release {
            def ksProps = new Properties()
            def ksDir = rootProject.file("../../keystore")
            ksProps.load(new FileInputStream(new File(ksDir, "keystore.properties")))
            storeFile new File(ksDir, ksProps["storeFile"])
            storePassword ksProps["storePassword"]
            keyAlias ksProps["keyAlias"]
            keyPassword ksProps["keyPassword"]
        }`;
    g = g.replace(/signingConfigs\s*\{/, (m) => m + releaseCfg);
    // Point the release build type at the release signing config.
    g = g.replace(/(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
    if (!g.includes('signingConfig signingConfigs.release')) {
      throw new Error('withHatch: could not wire release signing into app/build.gradle');
    }
    cfg.modResults.contents = g;
    return cfg;
  });
}

function withAbi(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults.filter((p) => !(p.type === 'property' && p.key === 'reactNativeArchitectures'));
    // The S23 and Apple-silicon emulators are arm64; other ABIs only cost build time and APK size.
    props.push({ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' });
    cfg.modResults = props;
    return cfg;
  });
}

function withDefaultApps(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const src = path.join(REPO_ROOT, 'apps-default');
      const dest = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/assets/apps-default');
      fs.rmSync(dest, { recursive: true, force: true });
      for (const id of fs.readdirSync(src)) {
        const appDir = path.join(src, id);
        if (!fs.statSync(appDir).isDirectory()) continue;
        if (!fs.existsSync(path.join(appDir, 'dist/app.js'))) {
          throw new Error(`withHatch: apps-default/${id}/dist/app.js missing. Run "bun run bundle:defaults" first.`);
        }
        fs.cpSync(appDir, path.join(dest, id), {
          recursive: true,
          filter: (p) => !p.includes(`${path.sep}node_modules`) && !p.includes(`${path.sep}.hatch`),
        });
      }
      return cfg;
    },
  ]);
}

module.exports = function withHatch(config) {
  return withDefaultApps(withAbi(withSigning(withManifest(config))));
};
