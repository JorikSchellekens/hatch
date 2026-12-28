// Hatch launcher config plugin (A4): the HOME activity from
// modules/hatch-launcher and its theme (SPEC 3.1, 9).
//   - HOME + DEFAULT intent filter, so Hatch can be the default home app.
//   - windowShowWallpaper with a transparent window: the real wallpaper shows
//     through the transparent React root.
//   - Its own task (taskAffinity), never in Recents, never recreated on config
//     changes (palette, dark mode, rotation, font scale).
// The bar's sheet over Android apps (BubbleSheetActivity, the Hatch bubble):
// translucent, its own task, never in Recents; Android's assistant gesture opens
// it too (ACTION_ASSIST).
// The rescue screen (RescueActivity, SPEC 3.3): its own task, never in Recents,
// on the mini-app theme (withHatch.js), so it opens on a plain surface.
// The services (the rescue tile too) and the pin-request activity are declared
// in the module's own AndroidManifest.xml and merged in by Gradle.
const { withAndroidManifest, withAndroidStyles, AndroidConfig } = require('expo/config-plugins');

const HOME = 'dev.hatch.launcher.HomeActivity';
const THEME = 'Theme.Hatch.Home';
const RESCUE = 'dev.hatch.launcher.RescueActivity';
const SHEET = 'dev.hatch.launcher.BubbleSheetActivity';
const ASSIST = 'dev.hatch.launcher.AssistActivity';
const SHEET_THEME = 'Theme.Hatch.Bubble';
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
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
          category: [
            { $: { 'android:name': 'android.intent.category.HOME' } },
            { $: { 'android:name': 'android.intent.category.DEFAULT' } },
          ],
        },
      ],
    });
    app.activity = app.activity.filter((a) => a.$['android:name'] !== SHEET);
    app.activity.push({
      $: {
        'android:name': SHEET,
        // Hatch's alone: the bubble opens it with an explicit intent.
        'android:exported': 'false',
        'android:launchMode': 'singleTask',
        'android:taskAffinity': 'dev.hatch.bubble',
        'android:excludeFromRecents': 'true',
        'android:theme': `@style/${SHEET_THEME}`,
        'android:configChanges': CONFIG_CHANGES,
        'android:windowSoftInputMode': 'adjustResize',
      },
    });
    // ASSIST (Hatch as the digital assistant) is exported on purpose: any app can start it, so
    // BubbleSheetActivity takes only the package from it and opens the bar for the person to type
    // into. An alias, so the sheet can tell it from the bubble (and after its activity: Android
    // reads the manifest in order).
    const aliases = (app['activity-alias'] || []).filter((a) => a.$['android:name'] !== ASSIST);
    delete app['activity-alias'];
    app['activity-alias'] = [
      ...aliases,
      {
        $: { 'android:name': ASSIST, 'android:targetActivity': SHEET, 'android:exported': 'true' },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.ASSIST' } }],
            category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
          },
        ],
      },
    ];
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
    res.style = (res.style || []).filter((s) => s.$.name !== THEME && s.$.name !== SHEET_THEME);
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
    // The sheet: see-through, so the Android app stays in view above the bar.
    res.style.push({
      $: { name: SHEET_THEME, parent: 'AppTheme' },
      item: [
        item('android:windowIsTranslucent', 'true'),
        item('android:windowBackground', '@android:color/transparent'),
        item('android:colorBackgroundCacheHint', '@null'),
        item('android:backgroundDimEnabled', 'false'),
        item('android:windowAnimationStyle', '@null'),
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
module.exports.CONFIG_CHANGES = CONFIG_CHANGES;
