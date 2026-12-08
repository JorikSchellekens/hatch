// Invite links: https://hatch.mempoolsurfer.com/j/<id>#<payload>
// The payload (the blind-pairing invite, the group's name, who sent it, the app's
// name) is only in the fragment, which browsers never send to a server.
import b4a from 'b4a';

export function makeLink(base, { id, invite, group, from, app }) {
  const payload = { v: 1, i: invite, g: group || undefined, f: from || undefined, a: app || undefined };
  return `${base.replace(/\/$/, '')}/j/${id}#${toUrl(b4a.toString(b4a.from(JSON.stringify(payload)), 'base64'))}`;
}

export function parseLink(link) {
  const s = String(link ?? '').trim();
  const m = /\/j\/([A-Za-z0-9_-]{1,64})#([A-Za-z0-9_-]+)$/.exec(s);
  if (!m) throw Object.assign(new Error('That is not a Hatch invite link'), { code: 'BAD_LINK' });
  let p;
  try {
    p = JSON.parse(b4a.toString(b4a.from(fromUrl(m[2]), 'base64')));
  } catch {
    throw Object.assign(new Error('That invite link is damaged'), { code: 'BAD_LINK' });
  }
  if (p.v !== 1 || typeof p.i !== 'string' || !/^[0-9a-f]+$/.test(p.i)) throw Object.assign(new Error('That invite link is damaged'), { code: 'BAD_LINK' });
  return { id: m[1], invite: p.i, group: str(p.g, 80), from: str(p.f, 40), app: str(p.a, 80) };
}

// Share links (SPEC 6.5): https://hatch.mempoolsurfer.com/a/<id>#<payload>
// <id> is the first 16 hex of the share core's discovery key. The payload (the
// core key, the secret that opens the blocks, the app's name and who shared it)
// is only in the fragment. Keys are base64url (43 characters each).
export function makeShareLink(base, { id, key, secret, name, from }) {
  const payload = { v: 1, k: toUrl(b4a.toString(key, 'base64')), s: toUrl(b4a.toString(secret, 'base64')), n: name || undefined, f: from || undefined };
  return `${base.replace(/\/$/, '')}/a/${id}#${toUrl(b4a.toString(b4a.from(JSON.stringify(payload)), 'base64'))}`;
}

export function parseShareLink(link) {
  const s = String(link ?? '').trim();
  const m = /\/a\/([0-9a-f]{16})#([A-Za-z0-9_-]+)$/.exec(s);
  if (!m) throw Object.assign(new Error('That is not a Hatch share link'), { code: 'BAD_LINK' });
  const bad = () => Object.assign(new Error('That share link is damaged'), { code: 'BAD_LINK' });
  let p;
  try {
    p = JSON.parse(b4a.toString(b4a.from(fromUrl(m[2]), 'base64')));
  } catch {
    throw bad();
  }
  if (!p || p.v !== 1 || typeof p.k !== 'string' || typeof p.s !== 'string') throw bad();
  if (!/^[A-Za-z0-9_-]{43}$/.test(p.k) || !/^[A-Za-z0-9_-]{43}$/.test(p.s)) throw bad();
  const key = b4a.from(fromUrl(p.k), 'base64');
  const secret = b4a.from(fromUrl(p.s), 'base64');
  if (key.length !== 32 || secret.length !== 32) throw bad();
  return { id: m[1], key, secret, name: str(p.n, 80), from: str(p.f, 40) };
}

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
const toUrl = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrl = (u) => u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (u.length % 4)) % 4);

// Device codes (SPEC 6.6): "Add a device" shows one as a QR code and as text;
// the owner's other device scans or pastes it in Hatch's settings. Not a link:
// nothing outside Hatch opens it, and a group invite link never joins the
// personal scope.
const DEVICE_PREFIX = 'hatch-device:';

export function makeDeviceCode({ id, invite, from }) {
  const payload = { v: 1, id, i: invite, f: from || undefined };
  return DEVICE_PREFIX + toUrl(b4a.toString(b4a.from(JSON.stringify(payload)), 'base64'));
}

export function parseDeviceCode(code) {
  const s = String(code ?? '').trim();
  const bad = () => Object.assign(new Error('That is not a Hatch device code'), { code: 'BAD_CODE' });
  if (!s.startsWith(DEVICE_PREFIX) || !/^[A-Za-z0-9_-]+$/.test(s.slice(DEVICE_PREFIX.length))) throw bad();
  let p;
  try {
    p = JSON.parse(b4a.toString(b4a.from(fromUrl(s.slice(DEVICE_PREFIX.length)), 'base64')));
  } catch {
    throw bad();
  }
  if (!p || p.v !== 1 || typeof p.i !== 'string' || !/^[0-9a-f]+$/.test(p.i)) throw bad();
  return { id: String(p.id ?? ''), invite: p.i, from: str(p.f, 40) };
}
