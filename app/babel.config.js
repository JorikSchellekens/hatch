// Expo's default Babel config, plus one step for release bundles.
module.exports = (api) => {
  const dev = api.caller((caller) => !!caller?.isDev);
  return {
    presets: ['babel-preset-expo'],
    plugins: dev ? [] : [require('./build-tools/shortWorklets')],
  };
};
