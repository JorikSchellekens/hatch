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

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
const toUrl = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrl = (u) => u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (u.length % 4)) % 4);
