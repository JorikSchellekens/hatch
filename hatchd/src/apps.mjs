// App folders, per-app sessions and the conversation log (SPEC 4.2, 6.1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { collapseSteps } from './strings.mjs';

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
  // Never brings back a folder that was removed (a new app that never worked,
  // SPEC 6.2): home lists every folder, so a lone .hatch/ would show as an icon.
  if (!fs.existsSync(appDir(id))) return;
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

/**
 * The conversation sheet's view of chat.jsonl (SPEC 4.2): one entry per turn
 * with its steps collapsed into plain lines, plus "went back" and "new
 * conversation" markers. Oldest first.
 *   {kind:"turn", requestId, t, prompt, steps:[string], answer, commit, status:"running"|"done"|"error"|"stopped", error?}
 *   {kind:"restore", t, commit, to}
 *   {kind:"newConversation", t}
 */
export function readTurns(id, limit = 2000) {
  const out = [];
  const byId = new Map();
  for (const e of readChat(id, limit)) {
    if (e.role === 'user') {
      const turn = { kind: 'turn', requestId: e.requestId, t: e.t, prompt: e.text, rawSteps: [], answer: '', commit: null, status: 'running' };
      byId.set(e.requestId, turn);
      out.push(turn);
      continue;
    }
    if (e.role === 'restore') {
      out.push({ kind: 'restore', t: e.t, commit: e.commit, to: e.to });
      continue;
    }
    if (e.role === 'newConversation') {
      out.push({ kind: 'newConversation', t: e.t });
      continue;
    }
    const turn = byId.get(e.requestId);
    if (!turn) continue;
    if (e.role === 'step') turn.rawSteps.push(e.kind ? { kind: e.kind, part: e.part, count: e.count } : { kind: 'text', text: e.text });
    else if (e.role === 'assistant') Object.assign(turn, { answer: e.text || '', commit: e.commit ?? null, status: 'done' });
    else if (e.role === 'error') Object.assign(turn, { status: 'error', error: e.text });
    else if (e.role === 'stopped') turn.status = 'stopped';
  }
  for (const turn of byId.values()) {
    turn.steps = collapseSteps(turn.rawSteps);
    delete turn.rawSteps;
  }
  return out;
}

/** Apps by their newest change, for "Recently made" on home. */
export function listApps() {
  let names = [];
  try {
    names = fs.readdirSync(config.apps).filter((n) => ID_RE.test(n) && n !== 'home' && fs.existsSync(path.join(appDir(n), 'app.json')));
  } catch {}
  return names.map((n) => {
    const m = readManifest(n) || {};
    return { appId: n, name: m.name || n, icon: m.icon ?? null, color: m.color ?? null };
  });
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
  if (RESERVED.has(base)) return newAppId(`${name} app`, taken);
  let id = base;
  for (let n = 2; fs.existsSync(appDir(id)) || taken(id); n++) id = `${base}-${n}`;
  return id;
}

/** Ids with a meaning of their own: the home screen and the shared look (theme.json). */
export const RESERVED = new Set(['home', 'theme']);

const PALETTE = ['#1F9E89', '#3F6FD8', '#C2577A', '#D9822B', '#7B61C9', '#2E8B57', '#C0392B', '#2B8CB5'];

/** Placeholder app.json so the icon shows up right away (SPEC 12.3); Claude refines it first thing. */
export function writePlaceholder(id, name) {
  fs.mkdirSync(appDir(id), { recursive: true });
  const color = PALETTE[crypto.createHash('sha1').update(id).digest()[0] % PALETTE.length];
  const manifest = { id, name, color, entry: 'index.tsx', bar: 'auto', background: false, origin: 'local' };
  fs.writeFileSync(path.join(appDir(id), 'app.json'), JSON.stringify(manifest, null, 2) + '\n');
}
