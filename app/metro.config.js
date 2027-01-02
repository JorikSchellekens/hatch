// Expo's default Metro config, plus two steps that keep the release bundle small.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// patches/@expo%2Fmetro-config@58.0.25.patch makes every module call it.
const { getPolyfills } = config.serializer;
config.serializer.getPolyfills = (options) => [require.resolve('./build-tools/moduleJoin.js'), ...getPolyfills(options)];

// Modules that libraries import in every build but call only inside `if (__DEV__)`. A release bundle
// has an empty module in their place. scripts/perf/test/devOnly.test.mjs checks who calls them.
const DEV_ONLY = {
  // Reanimated's check that the worklets package has a version that fits it (brings in semver).
  'react-native-reanimated/scripts/validate-worklets-version': 'react-native-reanimated/src/platform-specific/workletsVersion.ts',
  // expo-sqlite's link to a database viewer on a computer.
  'expo/devtools': 'expo-sqlite/build/SQLiteDevToolsClient.js',
};
const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, name, platform) => {
  const user = DEV_ONLY[name];
  if (user && !context.dev && context.originModulePath.endsWith(`/node_modules/${user}`)) return { type: 'empty' };
  return (resolveRequest ?? context.resolveRequest)(context, name, platform);
};

module.exports = config;
module.exports.DEV_ONLY = DEV_ONLY;
