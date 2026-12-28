// React Native's own ways to a file (Image, fetch, uploads) follow the same rule as every other library: its
// package is wrapped before the app's React instance is made (modules/hatch-runtime ReactDoors.kt, SPEC 13).
// The instances for the home app and for received apps are made in Kotlin and wrap it there.
const { withMainApplication } = require('expo/config-plugins');

const ANCHOR = 'PackageList(this).packages.apply {';
const CODE = 'dev.hatch.runtime.ReactDoors.on(PackageList(this).packages).apply {';

function closeDoors(source) {
  if (source.includes(CODE)) return source;
  if (!source.includes(ANCHOR)) throw new Error('withReactDoors: MainApplication has no PackageList(this).packages line');
  return source.replace(ANCHOR, () => CODE);
}

module.exports = (config) =>
  withMainApplication(config, (cfg) => {
    cfg.modResults.contents = closeDoors(cfg.modResults.contents);
    return cfg;
  });
module.exports.closeDoors = closeDoors;
