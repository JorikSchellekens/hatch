// Hatch launcher config plugin (A4): the HOME activity from
// modules/hatch-launcher and its theme (SPEC 3.1, 9).
//   - HOME + DEFAULT intent filter, so Hatch can be the default home app.
//   - windowShowWallpaper with a transparent window: the real wallpaper shows
//     through the transparent React root.
//   - Its own task (taskAffinity), never in Recents, never recreated on config
//     changes (palette, dark mode, rotation, font scale).
// The rescue screen (RescueActivity, SPEC 3.3): its own task, never in Recents,
// on the mini-app theme (withHatch.js), so it opens on a plain surface.
// The services (the rescue tile too) and the pin-request activity are declared
// in the module's own AndroidManifest.xml and merged in by Gradle.
const { withAndroidManifest, withAndroidStyles, AndroidConfig } = require('expo/config-plugins');

const HOME = 'dev.hatch.launcher.HomeActivity';
const THEME = 'Theme.Hatch.Home';
const RESCUE = 'dev.hatch.launcher.RescueActivity';
// Defined by withHatch.js (withMiniAppTheme): AppTheme with an opaque surface background.
const RESCUE_THEME = 'Theme.Hatch.MiniApp';

const CONFIG_CHANGES = [
  'keyboard', 'keyboardHidden', 'orientation', 'screenSize', 'screenLayout', 'smallestScreenSize',
  'uiMode', 'assetsPaths', 'locale', 'layoutDirection', 'density', 'fontScale', 'colorMode',
  'navigation', 'touchscreen', 'fontWeightAdjustment',
].join('|');

function withHomeActivity(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.activity = (app.activity || []).filter((a) => a.$['android:name'] !== HOME);
    app.activity.push({
      $: {
        'android:name': HOME,
        'android:exported': 'true',
        'android:launchMode': 'singleTask',
        'android:clearTaskOnLaunch': 'true',
        'android:stateNotNeeded': 'true',
        'android:excludeFromRecents': 'true',
        'android:resumeWhilePausing': 'true',
        'android:taskAffinity': 'dev.hatch.home',
        'android:theme': `@style/${THEME}`,
        'android:configChanges': CONFIG_CHANGES,
        // The Hatch bar rides on the keyboard itself; the grid and wallpaper stay put.
        'android:windowSoftInputMode': 'adjustNothing',
        'android:screenOrientation': 'portrait',
      },
      // ASSIST (Hatch as the digital assistant) and EDIT_COPY (the Ask Hatch tab inside an
      // app copy, ApkCopyHook.kt) are exported on purpose: any app can start them, so
      // HomeActivity only opens the edit screen for the person to review. It never
      // changes anything on its own.
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.ASSIST' } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        },
        {
          action: [{ $: { 'android:name': 'dev.hatch.action.EDIT_COPY' } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        },
        {
          action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
          category: [
            { $: { 'android:name': 'android.intent.category.HOME' } },
            { $: { 'android:name': 'android.intent.category.DEFAULT' } },
          ],
        },
      ],
    });
    app.activity = app.activity.filter((a) => a.$['android:name'] !== RESCUE);
    app.activity.push({
      $: {
        'android:name': RESCUE,
        // Opened only by Hatch itself: the tile, the home bar hold, safe mode.
        'android:exported': 'false',
        'android:launchMode': 'singleTask',
        'android:taskAffinity': 'dev.hatch.rescue',
        'android:excludeFromRecents': 'true',
        'android:theme': `@style/${RESCUE_THEME}`,
        'android:configChanges': CONFIG_CHANGES,
        'android:windowSoftInputMode': 'adjustResize',
        'android:screenOrientation': 'portrait',
      },
    });
    return cfg;
  });
}

function withHomeTheme(config) {
  return withAndroidStyles(config, (cfg) => {
    const res = cfg.modResults.resources;
    res.style = (res.style || []).filter((s) => s.$.name !== THEME);
    const item = (name, value) => ({ $: { name }, _: value });
    res.style.push({
      $: { name: THEME, parent: 'AppTheme' },
      item: [
        item('android:windowShowWallpaper', 'true'),
        item('android:windowBackground', '@android:color/transparent'),
        item('android:colorBackgroundCacheHint', '@null'),
        item('android:windowIsTranslucent', 'false'),
        item('android:statusBarColor', '@android:color/transparent'),
        item('android:navigationBarColor', '@android:color/transparent'),
        item('android:windowDrawsSystemBarBackgrounds', 'true'),
      ],
    });
    return cfg;
  });
}

module.exports = function withHatchLauncher(config) {
  return withHomeTheme(withHomeActivity(config));
};
