// The recovery code, and what it locks (backup.js, restore.js).
//
// Hatch makes the code: 18 random letters and digits (90 bits) and 2 that check
// the others, so a slip of the pen is told apart from the wrong code. With that
// much chance in it nobody can try them all, so one fast hash is enough. The
// alphabet has no I, L, O or U: 0 and O, 1, I and L read as the same.
//
// Everything in a backup but about.json is sealed with XChaCha20-Poly1305 under
// a key made from the code, with its own name bound in: a changed byte, a swapped
// file or the wrong code opens nothing.
import b4a from 'b4a';
import sodium from 'sodium-native';
import zlib from '#zlib';

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RANDOM = 18;
const CHECK = 2;

export class BackupError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}

export function hash(parts, key = null, size = 32) {
  const out = b4a.alloc(size);
  sodium.crypto_generichash_batch(out, parts.map((p) => (typeof p === 'string' ? b4a.from(p) : p)), ...(key ? [key] : []));
  return out;
}

export const hex = (b) => b4a.toString(b, 'hex');

export function randomId(bytes = 8) {
  const b = b4a.alloc(bytes);
  sodium.randombytes_buf(b);
  return hex(b);
}

function check(body) {
  const h = hash(['hatch recovery code', body]);
  return ABC[h[0] & 31] + ABC[h[1] & 31];
}

export function newCode() {
  const r = b4a.alloc(RANDOM);
  sodium.randombytes_buf(r);
  const body = [...r].map((x) => ABC[x & 31]).join('');
  return show(body + check(body));
}

const show = (s) => s.match(/.{4}/g).join('-');

/** The code as Hatch writes it, or a BackupError: SHORT (not all of it yet), TYPO. */
export function readCode(text) {
  const s = String(text ?? '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (s.length < RANDOM + CHECK) throw new BackupError('SHORT');
  if (s.length > RANDOM + CHECK || [...s].some((c) => !ABC.includes(c)) || check(s.slice(0, RANDOM)) !== s.slice(RANDOM)) throw new BackupError('TYPO');
  return show(s);
}

/** The keys a code gives. `id` is not secret: it says which code a backup needs. */
export function keysOf(code) {
  const master = hash(['hatch backup v1', readCode(code)]);
  return { seal: hash(['seal'], master), chunk: hash(['chunk'], master), id: hex(hash(['id'], master, 16)) };
}

const NONCE = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES;
const TAG = sodium.crypto_aead_xchacha20poly1305_ietf_ABYTES;

/** Packs (when that makes it smaller) and seals bytes as the object `name`. */
export function seal(keys, name, bytes) {
  const small = zlib.deflateSync(bytes);
  const plain = small.length < bytes.length ? b4a.concat([b4a.from([1]), small]) : b4a.concat([b4a.from([0]), bytes]);
  const out = b4a.alloc(NONCE + plain.length + TAG);
  const nonce = out.subarray(0, NONCE);
  sodium.randombytes_buf(nonce);
  sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(out.subarray(NONCE), plain, b4a.from(name), null, nonce, keys.seal);
  return out;
}

/** The bytes sealed as `name`, or a BackupError DAMAGED. */
export function open(keys, name, box) {
  if (box.length < NONCE + TAG + 1) throw new BackupError('DAMAGED', `${name} is too short`);
  const plain = b4a.alloc(box.length - NONCE - TAG);
  try {
    sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(plain, null, box.subarray(NONCE), b4a.from(name), box.subarray(0, NONCE), keys.seal);
    return plain[0] === 1 ? zlib.inflateSync(plain.subarray(1)) : plain.subarray(1);
  } catch {
    throw new BackupError('DAMAGED', `${name} does not open`);
  }
}

export const chunkId = (keys, bytes) => hex(hash([bytes], keys.chunk, 16));

// ---- cutting big files ----
// Where a file is cut depends on what is in it, so a change in the middle of a
// database or a growing log leaves the pieces around it as they were.
const MIN = 64 * 1024;
const MAX = 1024 * 1024;
const MASK = (1 << 18) - 1; // a cut about every 256 KB after MIN
export const WHOLE = 256 * 1024;

const GEAR = (() => {
  const t = new Uint32Array(256);
  const h = b4a.concat(Array.from({ length: 16 }, (_, i) => hash([`hatch gear ${i}`], null, 64)));
  for (let i = 0; i < 256; i++) t[i] = h[i * 4] | (h[i * 4 + 1] << 8) | (h[i * 4 + 2] << 16) | (h[i * 4 + 3] << 24);
  return t;
})();

/** Length of the first piece of `buf`; 0 when it may be longer than what is there (`last`: nothing follows). */
export function cut(buf, last) {
  if (last && buf.length <= MIN) return buf.length;
  const end = Math.min(buf.length, MAX);
  let h = 0;
  for (let i = MIN - 64; i < end; i++) {
    h = ((h << 1) + GEAR[buf[i]]) | 0;
    // The high bits hold the last 32 bytes; the low ones only the last few.
    if (i >= MIN && (h >>> 14 & MASK) === 0) return i + 1;
  }
  return end === MAX || last ? end : 0;
}
