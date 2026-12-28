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
  withAndroidStyles,
  AndroidConfig,
} = require('expo/config-plugins');
const { CONFIG_CHANGES } = require('./withHatchLauncher');

const { appVersion } = require('./shippedVersions');
const { shipIcon } = require('./shippedIcons');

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
  // Media rules (a new screenshot or photo): asked only when such a rule is on (RuleAccess "photos").
  'android.permission.READ_MEDIA_IMAGES',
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
/** Before Android 13 the photos permission is the storage read one. */
const LEGACY_STORAGE = ['android.permission.READ_EXTERNAL_STORAGE'];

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
    for (const name of LEGACY_STORAGE) {
      const p = byName.get(name) || { $: { 'android:name': name } };
      p.$['android:maxSdkVersion'] = '32';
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
      // Hold to talk (modules/hatch-voice): Android 11+ hides speech services otherwise.
      { intent: [{ action: [{ $: { 'android:name': 'android.speech.RecognitionService' } }] }] },
    ];

    const app =AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:usesCleartextTraffic'] = 'true';
    app.activity = app.activity || [];
    const name = 'dev.hatch.runtime.MiniAppActivity';
    if (!app.activity.some((a) => a.$['android:name'] === name)) {
      app.activity.push({
        $: {
          'android:name': name,
          'android:exported': 'false',
          'android:documentLaunchMode': 'intoExisting',
          // Not the splash theme MainActivity starts with: mini-apps open straight to content,
          // on a starting window the colour of the app's own surface (withMiniAppTheme).
          'android:theme': `@style/${MINI_THEME}`,
          // All of them, like home: a new text size, display size, language or wallpaper colour
          // must not close and reopen the app under the person (SPEC 6.2 Reloading).
          'android:configChanges': CONFIG_CHANGES,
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
    // Release key: CI writes it from GitHub Actions secrets to a temp file and
    // passes it in HATCH_KEYSTORE_* env vars. Locally, a gitignored
    // keystore/keystore.properties is used if present. Without either, the
    // build falls back to the debug key (installs, but cannot update a
    // phone that has a CI build).
    const releaseCfg = `
        // hatch-release-signing: same key on every build (SPEC section 10)
        release {
            def ksEnv = System.getenv("HATCH_KEYSTORE_FILE")
            def ksDir = rootProject.file("../../keystore")
            def ksPropsFile = new File(ksDir, "keystore.properties")
            if (ksEnv) {
                storeFile new File(ksEnv)
                storePassword System.getenv("HATCH_KEYSTORE_PASSWORD")
                keyAlias System.getenv("HATCH_KEY_ALIAS")
                keyPassword System.getenv("HATCH_KEY_PASSWORD")
            } else if (ksPropsFile.exists()) {
                def ksProps = new Properties()
                ksProps.load(new FileInputStream(ksPropsFile))
                storeFile new File(ksDir, ksProps["storeFile"])
                storePassword ksProps["storePassword"]
                keyAlias ksProps["keyAlias"]
                keyPassword ksProps["keyPassword"]
            } else {
                logger.warn("hatch: no release keystore, signing release with the debug key")
                storeFile file("debug.keystore")
                storePassword "android"
                keyAlias "androiddebugkey"
                keyPassword "android"
            }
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
      const dest = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/assets/apps-default');
      fs.rmSync(dest, { recursive: true, force: true });
      // Exactly the apps `bun run bundle:defaults` builds ship (apps-default/ and the
      // examples listed there), installed when missing. Other examples (water) are
      // reference code only, not shipped.
      const script = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).scripts['bundle:defaults'];
      const shipped = script.split(/\s+/).filter((a) => /^(apps-default|examples)\//.test(a));
      // Versions for updating apps already on a phone (DefaultApps.kt, hatchd/src/defaults.mjs).
      const versions = {};
      for (const rel of shipped) {
        const appDir = path.join(REPO_ROOT, rel);
        const id = path.basename(appDir);
        if (!fs.statSync(appDir).isDirectory()) continue;
        if (!fs.existsSync(path.join(appDir, 'dist/app.js'))) {
          throw new Error(`withHatch: ${rel}/dist/app.js missing. Run "bun run bundle:defaults" first.`);
        }
        fs.cpSync(appDir, path.join(dest, id), {
          recursive: true,
          filter: (p) => !p.includes(`${path.sep}node_modules`) && !p.includes(`${path.sep}.hatch`),
        });
        versions[id] = appVersion(path.join(dest, id), REPO_ROOT, rel);
        // Its icon checked now, so it is right on the first draw (shippedIcons.js).
        await shipIcon(path.join(dest, id));
      }
      fs.writeFileSync(path.join(path.dirname(dest), 'apps-default-versions.json'), JSON.stringify(versions));
      return cfg;
    },
  ]);
}

// The Hatch engine files (hatchd, the Termux scripts), the mini-app guide and
// SDK types, and the icon font for generated app icons. Engine.installFiles
// copies them to /sdcard/Hatch on start.
function withEngineFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const assets = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/assets');
      const engine = path.join(assets, 'engine');
      fs.rmSync(engine, { recursive: true, force: true });
      const hatchd = path.join(REPO_ROOT, 'hatchd');
      for (const f of ['src', 'bundler', 'package.json', 'package-lock.json']) {
        if (!fs.existsSync(path.join(hatchd, f))) throw new Error(`withHatch: hatchd/${f} missing`);
        fs.cpSync(path.join(hatchd, f), path.join(engine, 'hatchd', f), { recursive: true });
      }
      for (const f of ['setup.sh', 'start.sh']) fs.cpSync(path.join(hatchd, 'termux', f), path.join(engine, f));
      fs.cpSync(path.join(REPO_ROOT, 'sdk/miniapp-CLAUDE.md'), path.join(assets, 'miniapp-CLAUDE.md'));
      fs.rmSync(path.join(assets, 'sdk'), { recursive: true, force: true });
      for (const f of ['kit.d.ts', 'hatch.d.ts']) fs.cpSync(path.join(REPO_ROOT, 'sdk', f), path.join(assets, 'sdk', f));
      const icons = path.join(REPO_ROOT, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons');
      const iconDest = path.join(assets, 'hatch-icons');
      fs.mkdirSync(iconDest, { recursive: true });
      fs.cpSync(path.join(icons, 'Fonts/MaterialIcons.ttf'), path.join(iconDest, 'MaterialIcons.ttf'));
      fs.cpSync(path.join(icons, 'glyphmaps/MaterialIcons.json'), path.join(iconDest, 'MaterialIcons.json'));
      return cfg;
    },
  ]);
}

// The mini-app window's first frame. AppTheme's DayNight default is grey
// #2E2E2E in dark mode: on device (build 206) every app opened on 16 frames of
// flat grey before its own surface (#121318) drew. Android 14+ has the same
// Material You surface the kit paints with; older phones get its neutral tones.
const MINI_THEME = 'Theme.Hatch.MiniApp';
const MINI_BG = 'hatch_miniapp_background';
const MINI_BG_VALUES = {
  values: '#FAF9FD',
  'values-night': '#121318',
  'values-v34': '@android:color/system_surface_light',
  'values-night-v34': '@android:color/system_surface_dark',
};

function withMiniAppTheme(config) {
  config = withAndroidStyles(config, (cfg) => {
    const res = cfg.modResults.resources;
    res.style = (res.style || []).filter((s) => s.$.name !== MINI_THEME);
    res.style.push({
      $: { name: MINI_THEME, parent: 'AppTheme' },
      item: [{ $: { name: 'android:windowBackground' }, _: `@color/${MINI_BG}` }],
    });
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res');
      for (const [dir, value] of Object.entries(MINI_BG_VALUES)) {
        fs.mkdirSync(path.join(res, dir), { recursive: true });
        fs.writeFileSync(
          path.join(res, dir, `${MINI_BG}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="${MINI_BG}">${value}</color>\n</resources>\n`,
        );
      }
      return cfg;
    },
  ]);
}

module.exports = function withHatch(config) {
  return withMiniAppTheme(withEngineFiles(withDefaultApps(withAbi(withSigning(withManifest(config))))));
};
