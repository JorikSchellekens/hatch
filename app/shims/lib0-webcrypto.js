// lib0 (used by yjs) maps "lib0/webcrypto" to isomorphic-webcrypto under the
// react-native condition, which is not installed. Yjs only needs
// getRandomValues (client ids); expo-crypto provides it. `subtle` is unused.
const ExpoCrypto = require('expo-crypto');

exports.getRandomValues = (array) => ExpoCrypto.getRandomValues(array);
exports.subtle = undefined;
