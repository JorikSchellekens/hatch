// What an app says Hatch may open it for (SPEC 6.6, intents): app.json
// "handles". Hatch's fixed layer routes invite links, notification taps and
// Android "share to" into the app by these; the app gets the target from
// useOpenTarget() / hatch.app.onOpen. Checked before a change goes live.
//
//   "handles": {
//     "invite": true,                 // invite links to this app's groups
//     "open": ["messages", "items"],  // notification taps on these collections' records
//     "share": ["text/plain", "image/*"]  // Android share-to with these types
//   }
import fs from 'node:fs';
import path from 'node:path';
import { readInside } from '../bundler/inside.mjs';

const C_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
const MIME_RE = /^([a-z]+|\*)\/([a-z0-9.+-]+|\*)$/;
const KEYS = new Set(['invite', 'open', 'share']);

/** The app's own source text (index.tsx and what sits next to it; not node_modules). */
function sources(dir) {
  let text = '';
  const walk = (d, depth) => {
    if (depth > 3) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.isFile() && /\.(tsx?|jsx?)$/.test(e.name) && e.name !== 'worker.js') text += readInside(dir, p) + '\n';
    }
  };
  walk(dir, 0);
  return text;
}

/** Problems with the app's "handles" (empty when fine). `manifest` and `code` may be given (tests). */
export function checkHandles(dir, { manifest, code } = {}) {
  const errors = [];
  let m = manifest;
  if (m === undefined) {
    try {
      m = JSON.parse(fs.readFileSync(path.join(dir, 'app.json'), 'utf8'));
    } catch {
      return errors;
    }
  }
  const src = code ?? sources(dir);
  const h = m?.handles;
  if (h != null) {
    if (typeof h !== 'object' || Array.isArray(h)) return ['"handles" is an object: {invite?: true, open?: [collections], share?: [types]}'];
    for (const k of Object.keys(h)) if (!KEYS.has(k)) errors.push(`"handles" has no "${k}" (only invite, open, share)`);
    if (h.invite != null && typeof h.invite !== 'boolean') errors.push('"handles.invite" is true or false');
    if (h.open != null && (!Array.isArray(h.open) || h.open.length > 20 || !h.open.every((c) => C_RE.test(String(c))))) errors.push('"handles.open" is a list of collection names, like ["messages"]');
    if (h.share != null && (!Array.isArray(h.share) || h.share.length > 10 || !h.share.every((t) => MIME_RE.test(String(t))))) errors.push('"handles.share" is a list of types, like ["text/plain", "image/*"]');
  }
  const invites = /\buseGroups\s*\(|\bhatch\.groups\b|\bgroups\.invite\s*\(/.test(src) && /\.invite\s*\(|\binvite\s*\(/.test(src);
  if (invites && h?.invite !== true) errors.push('the app makes invite links: add "handles": {"invite": true} to app.json so Hatch opens them in this app');
  const declared = h && (h.invite === true || h.open?.length || h.share?.length);
  if (declared && !/\buseOpenTarget\s*\(|\bonOpen\s*\(|\bopenTarget\s*\(|<GroupSwitch\b/.test(src)) {
    errors.push('app.json "handles" says Hatch opens this app for something, but the code never reads it: use <GroupSwitch> or useOpenTarget() (or hatch.app.onOpen) and show the group or record it names');
  }
  return errors;
}
