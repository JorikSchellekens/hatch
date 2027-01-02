// The code that joins modules, once. Metro runs this file before the first module.
//
// Expo's Metro plugin writes these few lines out again in every file, for every export: 2,600 files
// and 5,300 exports. patches/@expo%2Fmetro-config@58.0.25.patch makes it call these instead. They do the same as the
// lines they replace (build/transform-plugins/helpers.js in that package, before the patch):
// an export is a getter, so a file still sees the newest value, also when two files import each other.
(function (global) {
  'use strict';
  var define = Object.defineProperty;
  var describe = Object.getOwnPropertyDescriptor;
  var keys = Object.keys;
  var has = Object.prototype.hasOwnProperty;

  // export { name }
  function add(exports, name, get) {
    define(exports, name, { enumerable: true, get: get });
  }

  // One key of another module, read when it is used.
  function pass(to, from, name) {
    add(to, name, function () { return from[name]; });
  }

  global.__hatchExport = add;

  // The mark of an ES module.
  global.__hatchModule = function (exports) {
    define(exports, '__esModule', { value: true });
  };

  // export * from 'x'
  global.__hatchExportAll = function (exports, from) {
    var names = keys(from);
    for (var i = 0; i < names.length; i++) {
      if (names[i] !== 'default' && !has.call(exports, names[i])) pass(exports, from, names[i]);
    }
  };

  // import x from 'x'
  global.__hatchDefault = function (from) {
    return from && from.__esModule ? from : { default: from };
  };

  // import * as x from 'x'
  global.__hatchNamespace = function (from) {
    if (from && from.__esModule) return from;
    var all = {};
    if (from) {
      var names = keys(from);
      for (var i = 0; i < names.length; i++) {
        if (names[i] === 'default') continue;
        var own = describe(from, names[i]);
        if (own.get) define(all, names[i], own);
        else pass(all, from, names[i]);
      }
    }
    all.default = from;
    return all;
  };
})(typeof globalThis !== 'undefined' ? globalThis : global);
