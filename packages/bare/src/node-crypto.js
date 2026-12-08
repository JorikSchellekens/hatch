// What lib0 (yjs) takes from node:crypto, for Bare: webcrypto.getRandomValues
// from libsodium. Mapped in by scripts/pack-android.sh (bare-pack --imports); Node uses its own.
import sodium from 'sodium-native';
import b4a from 'b4a';

const getRandomValues = (a) => {
  sodium.randombytes_buf(b4a.from(a.buffer, a.byteOffset, a.byteLength));
  return a;
};
export const webcrypto = { getRandomValues, subtle: undefined };
export default { webcrypto };
