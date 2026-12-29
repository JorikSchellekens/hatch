// One kind of link (design/SHARING.md): https://hatch.mempoolsurfer.com/a/<id>#<payload>
// It carries an app (the share core's key and the secret that opens its blocks: shares.js), or a place in
// a group (a blind-pairing invite). The rest is for showing before anything is fetched: the app's name,
// icon and colour, who sent it, the group and what the person will be able to do there. That is all in
// the fragment, which browsers never send to a server; the site's /a/ page draws it on the phone.
//
// What the link says about itself is a claim, except what the sender's phone signed: `b` is its device
// key and `z` its signature over everything else, so a phone that knows that device (someone in a group
// here) can say who it is from. What a group link lets someone do is written in the group, not here.
import b4a from 'b4a';
import crypto from 'hypercore-crypto';

/** An icon bigger than this stays out of the link; a letter on the app's colour stands in for it. */
export const MAX_ICON = 700;
const SIGNED = 'hatch-link-v1:';

/** `sign(bytes)` -> {by, sig} (Buffers): the sender's phone. */
export function makeLink(base, { id, key, secret, invite, name, from, group, role, icon, color, server, sign }) {
  const p = {
    v: 1,
    ...(invite ? { i: b4a.toString(invite, 'hex'), g: group || undefined, r: role === 'look' ? 'look' : undefined } : { k: b64(key), s: b64(secret) }),
    n: name || undefined,
    f: from || undefined,
    c: COLOR.test(color ?? '') ? color : undefined,
    p: iconOf(icon) ?? undefined,
    m: server ? b64(b4a.from(server, 'hex')) : undefined,
  };
  if (sign) {
    const { by, sig } = sign(b4a.from(SIGNED + JSON.stringify(p)));
    p.b = b64(by);
    p.z = b64(sig);
  }
  return `${base.replace(/\/$/, '')}/a/${id}#${b64(b4a.from(JSON.stringify(p)))}`;
}

/** {kind: 'app', id, key, secret} or {kind: 'group', id, invite, group, role}, with name, from, color, icon and by (the device that signed it, or null). */
export function parseLink(link) {
  // /j/ is an invite sent by a Hatch from before December 2026: it works until it runs out (7 days).
  const m = /\/(?:a\/([0-9a-f]{16})|j\/([A-Za-z0-9_-]{1,64}))#([A-Za-z0-9_-]+)$/.exec(String(link ?? '').trim());
  if (!m) throw bad('That is not a Hatch link');
  let p;
  try {
    p = JSON.parse(b4a.toString(unb64(m[3])));
  } catch {}
  if (!p || p.v !== 1) throw bad();
  const shown = { id: m[1] ?? m[2], name: str(p.n ?? p.a, 80), from: str(p.f, 40), color: typeof p.c === 'string' && COLOR.test(p.c) ? p.c : null, icon: iconOf(p.p), server: serverOf(p.m), by: signer(p) };
  if (p.i !== undefined) {
    if (typeof p.i !== 'string' || !/^([0-9a-f]{2}){1,200}$/.test(p.i) || p.k !== undefined) throw bad();
    return { kind: 'group', ...shown, invite: p.i, group: str(p.g, 80), role: p.r === 'look' ? 'look' : 'use' };
  }
  const key = key32(p.k);
  const secret = key32(p.s);
  // The id is the share's own, so a link cannot show one app's and fetch another's.
  if (!key || !secret || b4a.toString(crypto.discoveryKey(key), 'hex').slice(0, 16) !== m[1]) throw bad();
  return { kind: 'app', ...shown, key, secret };
}

/** An app link, for the calls that fetch and follow. */
export function parseAppLink(link) {
  const p = parseLink(link);
  if (p.kind !== 'app') throw bad('That link is to a group');
  return p;
}

export function parseGroupLink(link) {
  const p = parseLink(link);
  if (p.kind !== 'group') throw bad('That link is to an app');
  return p;
}

function signer({ b, z, ...rest }) {
  const by = key32(b);
  if (!by || typeof z !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(z)) return null;
  return crypto.verify(b4a.from(SIGNED + JSON.stringify(rest)), unb64(z), by) ? b4a.toString(by, 'hex') : null;
}

function iconOf(svg) {
  if (typeof svg !== 'string') return null;
  const s = svg.replace(/>\s+</g, '><').trim();
  return s.length <= MAX_ICON && /^<svg[\s>]/.test(s) && s.endsWith('</svg>') ? s : null;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const bad = (message = 'That link is damaged') => Object.assign(new Error(message), { code: 'BAD_LINK' });
const key32 = (s) => (typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s) ? unb64(s) : null);

/** `m`: the mailbox (packages/mailbox) the sender's phone uses for this. A Hatch from before there was one passes over it. */
const serverOf = (m) => {
  const key = key32(m);
  return key && b4a.toString(key, 'hex');
};

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
const toUrl = (x) => x.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64 = (bytes) => toUrl(b4a.toString(bytes, 'base64'));
const unb64 = (s) => b4a.from(fromUrl(s), 'base64');
const fromUrl = (u) => u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (u.length % 4)) % 4);

// Device codes (SPEC 6.6): "Add a device" shows one as a QR code and as text;
// the owner's other device scans or pastes it in Hatch's settings. Not a link:
// nothing outside Hatch opens it, and a group invite link never joins the
// personal scope.
const DEVICE_PREFIX = 'hatch-device:';

export function makeDeviceCode({ id, invite, from }) {
  const payload = { v: 1, id, i: invite, f: from || undefined };
  return DEVICE_PREFIX + b64(b4a.from(JSON.stringify(payload)));
}

export function parseDeviceCode(code) {
  const s = String(code ?? '').trim();
  const bad = () => Object.assign(new Error('That is not a Hatch device code'), { code: 'BAD_CODE' });
  if (!s.startsWith(DEVICE_PREFIX) || !/^[A-Za-z0-9_-]+$/.test(s.slice(DEVICE_PREFIX.length))) throw bad();
  let p;
  try {
    p = JSON.parse(b4a.toString(unb64(s.slice(DEVICE_PREFIX.length))));
  } catch {
    throw bad();
  }
  if (!p || p.v !== 1 || typeof p.i !== 'string' || !/^[0-9a-f]+$/.test(p.i)) throw bad();
  return { id: String(p.id ?? ''), invite: p.i, from: str(p.f, 40) };
}
