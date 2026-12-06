// Hatch splash config plugin: the Crack logo (design/logo/01-crack, export.sh)
// on primary jade when MainActivity (the app drawer entry) cold-starts.
//   - Android 12+: the system splash draws the adaptive launcher icon; its
//     background is the same jade, so only the cream egg shows.
//   - Android 10/11: the window background is a layer-list, jade plus the
//     egg, in place of the Expo template's placeholder splashscreen_logo.png.
// expo-splash-screen is not a dependency, so nothing else writes these.
// The home activity keeps its transparent wallpaper theme (withHatchLauncher).
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidColors, withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

const JADE = '#056b5b';
const MARK = 'hatch_splash_mark';

function withSplashFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res');
      for (const dir of fs.readdirSync(res)) {
        if (dir.startsWith('drawable')) fs.rmSync(path.join(res, dir, 'splashscreen_logo.png'), { force: true });
      }
      const nodpi = path.join(res, 'drawable-nodpi');
      fs.mkdirSync(nodpi, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'assets/splash-icon.png'), path.join(nodpi, `${MARK}.png`));
      fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
      // splash-icon.png is the whole 108 dp foreground layer: at 240 dp the egg is the size Android 12+ draws it.
      fs.writeFileSync(
        path.join(res, 'drawable/splashscreen_logo.xml'),
        `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/splashscreen_background"/>
  <item android:width="240dp" android:height="240dp" android:gravity="center" android:drawable="@drawable/${MARK}"/>
</layer-list>
`,
      );
      return cfg;
    },
  ]);
}

function withSplashColour(config) {
  return withAndroidColors(config, (cfg) => {
    const res = cfg.modResults.resources;
    res.color = (res.color || []).filter((c) => c.$.name !== 'splashscreen_background');
    res.color.push({ $: { name: 'splashscreen_background' }, _: JADE });
    return cfg;
  });
}

function withSplashTheme(config) {
  return withAndroidStyles(config, (cfg) => {
    const style = (cfg.modResults.resources.style || []).find((s) => s.$.name === 'Theme.App.SplashScreen');
    if (!style) throw new Error('withHatchSplash: Theme.App.SplashScreen missing from the template');
    const set = (name, value, api) => {
      style.item = (style.item || []).filter((i) => i.$.name !== name);
      style.item.push({ $: api ? { name, 'tools:targetApi': api } : { name }, _: value });
    };
    set('android:windowBackground', '@drawable/splashscreen_logo');
    set('android:windowSplashScreenBackground', '@color/splashscreen_background', '31');
    return cfg;
  });
}

module.exports = function withHatchSplash(config) {
  return withSplashTheme(withSplashColour(withSplashFiles(config)));
};
