// While a restore from a backup is halfway, Hatch does not open on it (SPEC 13): HatchComponents makes none of its
// screens and services, and RestoreActivity (modules/hatch-runtime) says what is needed from a process of its own.
// That process starts nothing else: no React Native, no modules.
const { withMainApplication, withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const ANCHOR = '    super.onCreate()\n';
const CODE = '    if (dev.hatch.runtime.RestoreActivity.here()) return // app/plugins/withRestoreScreen.js\n';

function startNothing(source) {
  if (source.includes(CODE)) return source;
  if (!source.includes(ANCHOR)) throw new Error('withRestoreScreen: MainApplication has no super.onCreate() line');
  return source.replace(ANCHOR, () => ANCHOR + CODE);
}

module.exports = (config) =>
  withAndroidManifest(
    withMainApplication(config, (cfg) => {
      cfg.modResults.contents = startNothing(cfg.modResults.contents);
      return cfg;
    }),
    (cfg) => {
      const manifest = cfg.modResults.manifest;
      manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
      const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
      app.$['android:appComponentFactory'] = 'dev.hatch.runtime.HatchComponents';
      const replace = new Set((app.$['tools:replace'] || '').split(',').filter(Boolean));
      app.$['tools:replace'] = [...replace.add('android:appComponentFactory')].join(',');
      return cfg;
    }
  );
module.exports.startNothing = startNothing;
