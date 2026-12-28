// React Native for Android sends view changes to the UI thread in one batch, with every "delete" moved to the
// end. Two commits that meet in one batch can hold "delete view 7" from the first and "create view 7" from the
// second (a view that stops being a real Android view and becomes one again: view flattening). Deleted last,
// the new view is gone while React still has it, and its later updates are dropped: the Hatch bar hung half way
// up the screen, and a question had no answers under it (TESTING.md). React Native's own switch keeps the
// order. It is off by default in 0.88.1 (FabricMountingManager.cpp has the FIXME; react/react-native#59761 is a
// fix that is not merged). Set here, before any surface exists, so it holds for home and every mini-app.
const { withMainApplication } = require('expo/config-plugins');

const ANCHOR = '    loadReactNative(this)\n';
const FLAGS = 'com.facebook.react.internal.featureflags';
const CODE = `    // hatch-mount-order (app/plugins/withMountOrder.js)
    ${FLAGS}.ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ${FLAGS}.ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun disableMountItemReorderingAndroid(): Boolean = true
      }
    )
`;

function keepMountOrder(source) {
  if (source.includes('// hatch-mount-order')) return source;
  if (!source.includes(ANCHOR)) throw new Error('withMountOrder: MainApplication has no loadReactNative(this) line');
  return source.replace(ANCHOR, () => ANCHOR + CODE);
}

module.exports = (config) =>
  withMainApplication(config, (cfg) => {
    cfg.modResults.contents = keepMountOrder(cfg.modResults.contents);
    return cfg;
  });
module.exports.keepMountOrder = keepMountOrder;
