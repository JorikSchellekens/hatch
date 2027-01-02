// Shortens the worklet source strings in a release bundle.
//
// The worklets Babel plugin keeps each UI-thread function twice: as JS, which Metro shortens like
// all other code, and as a string, which the UI thread evaluates. Nothing shortens the string. This
// plugin does, with the same tool (terser): local names and spaces only. What a worklet captures is
// found by position in `this.__closure`, not by name, so local names are free to change.
// The function keeps its own name (error messages) and its number of parameters.
const { createRequire } = require('node:module');
// The terser that Metro itself uses.
const { minify_sync: minify } = createRequire(require.resolve('metro-minify-terser'))('terser');

const INIT_DATA = /^_worklet_\d+_init_data\d*$/;

/** The same worklet, `(function name(...){...})`, in fewer bytes. */
function shorten(code) {
  // As the value of an assignment: a function that nothing uses would be removed.
  const out = minify(`w=${code}`, {
    compress: { keep_fargs: true, keep_fnames: true, reduce_funcs: false },
    mangle: { keep_fnames: true },
    format: { ascii_only: true },
  }).code;
  if (!out.startsWith('w=')) throw new Error(`Hatch could not shorten a worklet: ${code.slice(0, 120)}`);
  // In brackets, so that the UI thread reads an expression.
  return `(${out.slice(2).replace(/;$/, '')})`;
}

module.exports = function shortWorklets({ types: t }) {
  return {
    name: 'hatch-short-worklets',
    // After every other plugin: the strings exist then, whatever order the plugins run in.
    post(file) {
      t.traverseFast(file.ast, (node) => {
        if (!t.isVariableDeclarator(node) || !t.isIdentifier(node.id) || !INIT_DATA.test(node.id.name)) return;
        const code = node.init.properties.find((p) => p.key.name === 'code');
        if (code) code.value = t.stringLiteral(shorten(code.value.value));
      });
    },
  };
};
module.exports.shorten = shorten;
