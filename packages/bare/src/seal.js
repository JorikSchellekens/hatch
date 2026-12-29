// Sealed bytes: a nonce, then crypto_secretbox.
import b4a from 'b4a';
import sodium from 'sodium-native';

export function seal(msg, key) {
  const nonce = b4a.alloc(sodium.crypto_secretbox_NONCEBYTES);
  sodium.randombytes_buf(nonce);
  const out = b4a.alloc(nonce.length + msg.length + sodium.crypto_secretbox_MACBYTES);
  out.set(nonce, 0);
  sodium.crypto_secretbox_easy(out.subarray(nonce.length), msg, nonce, key);
  return out;
}

export function open(box, key) {
  const n = sodium.crypto_secretbox_NONCEBYTES;
  if (box.length < n + sodium.crypto_secretbox_MACBYTES) return null;
  const out = b4a.alloc(box.length - n - sodium.crypto_secretbox_MACBYTES);
  return sodium.crypto_secretbox_open_easy(out, box.subarray(n), box.subarray(0, n), key) ? out : null;
}
