// bare-crypto plus createDiffieHellman (BitTorrent's MSE handshake needs it),
// done with BigInt. Only the (prime, 'hex', generator) form MSE uses.
const crypto = require('bare-crypto');
const toBig = (b) => BigInt('0x' + (Buffer.from(b).toString('hex') || '0'));
const toBuf = (n, len) => Buffer.from(n.toString(16).padStart(len * 2, '0'), 'hex');
function modPow(b, e, m) {
  let r = 1n;
  b %= m;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
}
function createDiffieHellman(prime, enc, generator) {
  const pBuf = Buffer.from(prime, enc);
  const p = toBig(pBuf);
  const g = BigInt(generator);
  const len = pBuf.length;
  let x = null;
  let pub = null;
  return {
    generateKeys() {
      x = toBig(crypto.randomBytes(20));
      pub = toBuf(modPow(g, x, p), len);
      return pub;
    },
    getPublicKey() { return pub; },
    computeSecret(other) { return toBuf(modPow(toBig(other), x, p), len); },
  };
}
module.exports = { ...crypto, createDiffieHellman };
