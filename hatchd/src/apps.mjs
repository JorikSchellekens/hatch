// App folders, per-app sessions and the conversation log (SPEC 4.2, 6.1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const appDir = (id) => path.join(config.apps, id);
const hatchDir = (id) => path.join(appDir(id), '.hatch');

export function isApp(id) {
  return ID_RE.test(id) && fs.existsSync(appDir(id));
}

export function readManifest(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(appDir(id), 'app.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function hasEntry(id) {
  const m = readManifest(id);
  return !!m && fs.existsSync(path.join(appDir(id), m.entry || 'index.tsx'));
}

/** Stable session per app: .hatch/session.json {sessionId, started}. */
export function session(id) {
  const f = path.join(hatchDir(id), 'session.json');
  try {
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (s.sessionId) return s;
  } catch {}
  return saveSession(id, { sessionId: crypto.randomUUID(), started: false });
}

export function saveSession(id, s) {
  fs.mkdirSync(hatchDir(id), { recursive: true });
  fs.writeFileSync(path.join(hatchDir(id), 'session.json'), JSON.stringify(s, null, 2));
  return s;
}

export function newConversation(id) {
  return saveSession(id, { sessionId: crypto.randomUUID(), started: false });
}

export function appendChat(id, entry) {
  try {
    fs.mkdirSync(hatchDir(id), { recursive: true });
    fs.appendFileSync(path.join(hatchDir(id), 'chat.jsonl'), JSON.stringify({ t: Date.now(), ...entry }) + '\n');
  } catch {}
}

export function readChat(id, limit = 500) {
  try {
    return fs
      .readFileSync(path.join(hatchDir(id), 'chat.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

export function logTail(id, lines = 60) {
  try {
    return fs.readFileSync(path.join(config.logs, `${id}.log`), 'utf8').split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
}

const LEAD = /^(hey |ok |okay |please |hatch,? )*(can you |could you |would you |i want |i need |i'd like |id like )?(to )?((make|build|create|give|write|design)( me| us)? )?/i;
const ARTICLE = /^(an?|the|some|my own|my)\s+/i;
const APP_THAT = /^(app|application|tool)\s+(that|to|for|which|where)\s+/i;
const TAIL = /\s+(app|application|thing)$/i;
const CUT = /\s+(that|which|so|for|with|where|to|i|we|and|in|on)\s+.*$/i;

/** A short display name guessed from the request ("make me a tip splitter" -> "Tip Splitter"). */
export function guessName(text) {
  let s = text.trim().replace(/[.!?]+$/, '');
  s = s.replace(LEAD, '').replace(ARTICLE, '').replace(APP_THAT, '').replace(CUT, '').replace(TAIL, '').trim();
  if (!s) s = 'New app';
  const words = s.split(/\s+/).slice(0, 3);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function slugify(name) {
  const s = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  return s || 'app';
}

/** Folder id picked before Claude runs: slug of the name, deduplicated (never renamed). */
export function newAppId(name, taken = () => false) {
  const base = slugify(name);
  if (base === 'home') return newAppId(`${name} app`, taken);
  let id = base;
  for (let n = 2; fs.existsSync(appDir(id)) || taken(id); n++) id = `${base}-${n}`;
  return id;
}

const PALETTE = ['#1F9E89', '#3F6FD8', '#C2577A', '#D9822B', '#7B61C9', '#2E8B57', '#C0392B', '#2B8CB5'];

/** Placeholder app.json so the icon shows up right away (SPEC 12.3); Claude refines it first thing. */
export function writePlaceholder(id, name) {
  fs.mkdirSync(appDir(id), { recursive: true });
  const color = PALETTE[crypto.createHash('sha1').update(id).digest()[0] % PALETTE.length];
  const manifest = { id, name, color, entry: 'index.tsx', bar: 'auto', background: false, origin: 'local' };
  fs.writeFileSync(path.join(appDir(id), 'app.json'), JSON.stringify(manifest, null, 2) + '\n');
}
