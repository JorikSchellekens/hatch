// App folders, per-app sessions and the conversation log (SPEC 4.2, 6.1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.mjs';
import { S, collapseSteps } from './strings.mjs';
import { idTaken, isReceived } from './received.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const appDir = (id) => path.join(config.apps, id);
const hatchDir = (id) => path.join(appDir(id), '.hatch');

/** A picture that went with a request, put there by the bar: .hatch/pictures/<name>.jpg (the bar gives this name, nothing else is taken). */
export function hasPicture(id, name) {
  if (!/^pictures\/[a-z0-9-]{1,40}\.jpg$/.test(String(name))) return false;
  try {
    return fs.lstatSync(path.join(hatchDir(id), name)).isFile();
  } catch {
    return false;
  }
}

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

/** A Claude session id. It goes on claude's command line, and the app can write its .hatch/, so nothing else is taken from there. */
export const SESSION_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Stable session per app: .hatch/session.json {sessionId, started}. */
export function session(id) {
  const f = path.join(hatchDir(id), 'session.json');
  try {
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    // Started in another engine or cleaned up by Claude Code: there is nothing to resume, so the
    // next turn starts fresh under the same id (--resume would fail the turn).
    if (SESSION_RE.test(String(s.sessionId))) return s.started && !hasTranscript(id, s.sessionId) ? { ...s, started: false } : s;
  } catch {}
  return saveSession(id, { sessionId: crypto.randomUUID(), started: false });
}

export function saveSession(id, s) {
  fs.mkdirSync(hatchDir(id), { recursive: true });
  fs.writeFileSync(path.join(hatchDir(id), 'session.json'), JSON.stringify(s, null, 2));
  return s;
}

export function newConversation(id, sessionId = crypto.randomUUID()) {
  return saveSession(id, { sessionId, started: false });
}

/** Claude Code's own folder (sessions, file history): CLAUDE_CONFIG_DIR, else ~/.claude. */
export function claudeHome() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

/**
 * Claude Code's folder name under projects/ for a working directory: every character
 * but a-z, A-Z and 0-9 becomes "-" (measured with CLI 2.1.339: /Users/x/dev/boop ->
 * -Users-x-dev-boop). Over 200 characters the CLI cuts it and adds a hash.
 */
export function projectKey(dir) {
  return dir.replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * Forget everything (owner 2026-12-08): every conversation Claude had in this app. Takes
 * the conversation log, the session, and what Claude Code keeps for the app's sessions
 * (transcripts, file history, todos). The app's files, data, grants and usage stay.
 * NOTES.md and PREFERENCES.md are git's (Engine.forgetApp). Returns the session ids taken.
 */
export function forgetClaude(id) {
  const home = claudeHome();
  // The CLI names the folder after the real path (measured: /var/... -> -private-var-...;
  // on the phone /data/user/0 is a link to /data/data), so both spellings count.
  const keys = new Set([projectKey(appDir(id))]);
  try {
    keys.add(projectKey(fs.realpathSync(appDir(id))));
  } catch {}
  const ids = new Set();
  try {
    const s = JSON.parse(fs.readFileSync(path.join(hatchDir(id), 'session.json'), 'utf8'));
    if (SESSION_RE.test(String(s.sessionId))) ids.add(s.sessionId);
  } catch {}
  const projects = path.join(home, 'projects');
  let folders = [];
  try {
    folders = fs.readdirSync(projects).filter((n) => [...keys].some((key) => n === key || (key.length > 200 && n.startsWith(key.slice(0, 200)))));
  } catch {}
  for (const f of folders) {
    const p = path.join(projects, f);
    try {
      for (const n of fs.readdirSync(p)) if (n.endsWith('.jsonl')) ids.add(n.slice(0, -'.jsonl'.length));
    } catch {}
    fs.rmSync(p, { recursive: true, force: true });
  }
  for (const sub of ['file-history', 'todos', 'session-env']) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(home, sub));
    } catch {
      continue;
    }
    for (const n of names) if ([...ids].some((sid) => n.startsWith(sid))) fs.rmSync(path.join(home, sub, n), { recursive: true, force: true });
  }
  for (const f of ['chat.jsonl', 'session.json']) fs.rmSync(path.join(hatchDir(id), f), { force: true });
  return [...ids];
}

/** The app's session id now, without making one. */
function currentSid(id) {
  try {
    const sid = JSON.parse(fs.readFileSync(path.join(hatchDir(id), 'session.json'), 'utf8')).sessionId;
    return SESSION_RE.test(String(sid)) ? sid : null;
  } catch {
    return null;
  }
}

/**
 * Continue an earlier conversation: the app's session becomes `sid` again (resumed when
 * Claude Code still has its transcript, else started fresh under that id). The caller
 * drops the warm process first.
 */
export function switchSession(id, sid) {
  return saveSession(id, { sessionId: sid, started: hasTranscript(id, sid) });
}

/** Claude Code has this session on this engine. */
function hasTranscript(id, sid) {
  const keys = new Set([projectKey(appDir(id))]);
  try {
    keys.add(projectKey(fs.realpathSync(appDir(id))));
  } catch {}
  return [...keys].some((k) => fs.existsSync(path.join(claudeHome(), 'projects', k, `${sid}.jsonl`)));
}

export function appendChat(id, entry) {
  // Never brings back a folder that was removed (a new app that never worked,
  // SPEC 6.2): home lists every folder, so a lone .hatch/ would show as an icon.
  if (!fs.existsSync(appDir(id))) return;
  try {
    fs.mkdirSync(hatchDir(id), { recursive: true });
    // sid: the Claude session this line belongs to, so one conversation is one session and an
    // older one can be continued (owner 2026-12-08). A line a turn in another app wrote here
    // (via) belongs to that app's session; markers carry none.
    const sid = entry.via || entry.role === 'newConversation' || entry.sid ? null : currentSid(id);
    fs.appendFileSync(path.join(hatchDir(id), 'chat.jsonl'), JSON.stringify({ t: Date.now(), ...entry, ...(sid ? { sid } : null) }) + '\n');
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
 *   {kind:"turn", requestId, t, prompt, steps:[string], answer, commit, status:"running"|"done"|"error"|"stopped", error?, why?, interrupted?}
 *   why (errors): "checks" (its checks kept failing, so it was put back), "limit", "login" or "reach"
 *   (older lines carry none: "reach"); interrupted: hatchd stopped mid-turn (a restart), not Stop.
 *   {kind:"restore", t, commit, to}
 *   {kind:"newConversation", t}
 */
export function readTurns(id, limit = 2000) {
  const out = [];
  const byId = new Map();
  for (const e of readChat(id, limit)) {
    if (e.role === 'user') {
      const turn = { kind: 'turn', requestId: e.requestId, t: e.t, prompt: e.text, rawSteps: [], answer: '', commit: null, status: 'running', ...(e.picture ? { picture: e.picture } : null) };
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
    else if (e.role === 'error') Object.assign(turn, { status: 'error', error: e.text, why: e.why || 'reach' });
    else if (e.role === 'stopped') Object.assign(turn, { status: 'stopped', ...(e.interrupted ? { interrupted: true } : null) });
  }
  for (const turn of byId.values()) {
    turn.steps = collapseSteps(turn.rawSteps);
    delete turn.rawSteps;
  }
  return out;
}

/** readTurns, only the entries whose t is within [start, end] (ms): one conversation of conversations(). */
export function readTurnsBetween(id, start, end) {
  return readTurns(id, 20000).filter((x) => x.t >= start && x.t <= end);
}

/** The app's current conversation (its session now), or null while its chat has no session-stamped lines yet. */
export function currentSessionTurns(id) {
  if (!readChat(id, 20000).some((e) => e.sid)) return null;
  const sid = currentSid(id);
  return sid ? readTurnsOfSession(id, sid) : [];
}

/** One conversation's turns by its session id (conversations() sid). */
export function readTurnsOfSession(id, sid) {
  const lines = readChat(id, 20000);
  // Overnight passes and Hatch updates are not the owner's conversation (as in groupConversations).
  const auto = new Set(lines.filter((e) => e.auto && e.requestId).map((e) => e.requestId));
  const ids = new Set(lines.filter((e) => e.sid === sid && e.requestId && !auto.has(e.requestId) && !e.via).map((e) => e.requestId));
  return readTurns(id, 20000).filter((x) => x.kind === 'turn' && ids.has(x.requestId));
}

/** chat.jsonl lines whose t is within [start, end] (ms). */
export function readChatBetween(id, start, end) {
  return readChat(id, 20000).filter((e) => e.t >= start && e.t <= end);
}

export const CONVERSATION_GAP_MS = 6 * 60 * 60 * 1000;
export const CONVERSATION_DAYS = 7;
export const CONVERSATIONS_MAX = 30;
/** Home's Older conversations: everything on the phone, newest first, up to this many. */
export const CONVERSATIONS_ALL_MAX = 200;

/**
 * One app's chat.jsonl lines as conversations, oldest first: a run of lines split at
 * a newConversation line or a gap over 6 hours. Lines a turn in another app wrote
 * here (via) belong to that app's conversation and are left out. Only conversations
 * with at least one request.
 *   {id: "<appId>:<start>", appId, name, start, last, title, turns, running:false, commits}
 */
export function groupConversations(lines, { appId, name }) {
  const out = [];
  let cur = null;
  const close = () => {
    if (cur && cur.turns > 0) out.push(cur);
    cur = null;
  };
  // Overnight passes and Hatch updates are not the owner's conversations: every line of their request is skipped.
  const auto = new Set(lines.filter((e) => e?.auto && e.requestId).map((e) => e.requestId));
  // A line with a sid belongs to that session's conversation, wherever it falls in time (a
  // conversation continued later). Older lines, from before sids, split as they always did.
  const bySid = new Map();
  const add = (c, e) => {
    c.start = Math.min(c.start, e.t);
    c.last = Math.max(c.last, e.t);
    if (e.role === 'user') {
      c.turns++;
      if (!c.title) c.title = String(e.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    } else if (e.role === 'assistant' && e.commit) c.commits++;
  };
  for (const e of lines) {
    if (!e || typeof e.t !== 'number' || e.via || e.auto || (e.requestId && auto.has(e.requestId))) continue;
    if (e.sid) {
      let c = bySid.get(e.sid);
      if (!c) {
        c = { id: `${appId}:${e.t}`, appId, name, sid: e.sid, start: e.t, last: e.t, title: '', turns: 0, running: false, commits: 0 };
        bySid.set(e.sid, c);
      }
      add(c, e);
      continue;
    }
    if (e.role === 'newConversation') {
      close();
      continue;
    }
    if (cur && e.t - cur.last > CONVERSATION_GAP_MS) close();
    if (!cur) cur = { id: `${appId}:${e.t}`, appId, name, start: e.t, last: e.t, title: '', turns: 0, running: false, commits: 0 };
    cur.last = Math.max(cur.last, e.t);
    if (e.role === 'user') {
      cur.turns++;
      if (!cur.title) cur.title = String(e.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    } else if (e.role === 'assistant' && e.commit) cur.commits++;
  }
  close();
  for (const c of bySid.values()) if (c.turns > 0) out.push(c);
  out.sort((a, b) => a.start - b.start);
  for (const c of out) if (!c.title) c.title = S.untitled;
  return out;
}

/**
 * Recent conversations across the person's own apps and home, newest first (the
 * main screen's list): the last 7 days, at most 30. Older ones are only hidden;
 * nothing on disk changes. all: every one on the phone (Older conversations), at
 * most 200. busy: app ids with a turn running or waiting now; the newest
 * conversation of such an app is running.
 */
/**
 * groupConversations of one app's chat.jsonl, parsed again only when the file
 * changed (size or mtime). Opening the sheet asks for every app's list; each
 * read parsed every line of every chat on hatchd's one thread (Mac, 20 apps
 * with 7.6 MB of chat: 27 ms per request, 0.4 ms when unchanged).
 * Copies, so a caller can mark one running.
 */
const grouped = new Map();
function groupedChat(id, name) {
  let stat = null;
  try {
    stat = fs.statSync(path.join(hatchDir(id), 'chat.jsonl'));
  } catch {}
  const key = stat ? `${stat.size}:${stat.mtimeMs}:${name}` : null;
  let hit = grouped.get(id);
  if (!hit || hit.key !== key) {
    hit = { key, list: key ? groupConversations(readChat(id, 20000), { appId: id, name }) : [] };
    grouped.set(id, hit);
  }
  return hit.list.map((c) => ({ ...c }));
}

export function conversations({ now = Date.now(), busy = new Set(), appId = null, all = false } = {}) {
  let ids = [];
  try {
    ids = fs.readdirSync(config.apps).filter((n) => ID_RE.test(n) && (n === 'home' || fs.existsSync(path.join(appDir(n), 'app.json'))));
  } catch {}
  // One app's own list (its sheet's earlier conversations): every one it has, not only the last week.
  if (appId) ids = ids.filter((n) => n === appId);
  const since = appId || all ? 0 : now - CONVERSATION_DAYS * 24 * 60 * 60 * 1000;
  const found = [];
  for (const id of ids) {
    const m = readManifest(id) || {};
    // An app from someone else: its chat is not the owner's conversation.
    if (isReceived(id)) continue;
    const list = groupedChat(id, id === 'home' ? S.homeName : m.name || id);
    if (busy.has(id) && list.length) {
      const sid = currentSid(id);
      const mine = list.find((c) => c.sid && c.sid === sid);
      (mine ?? list.reduce((a, b) => (b.last > a.last ? b : a))).running = true;
    }
    found.push(...list.filter((c) => c.last >= since));
  }
  return found.sort((a, b) => b.last - a.last).slice(0, all ? CONVERSATIONS_ALL_MAX : CONVERSATIONS_MAX);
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
  // A removed app keeps its id, so Undo or Bring back never lands on a new app.
  for (let n = 2; fs.existsSync(appDir(id)) || fs.existsSync(removedDir(id)) || idTaken(id) || taken(id); n++) id = `${base}-${n}`;
  return id;
}

// ---- removed apps (Remove, or Claude asked to remove one) -------------------
// The app's files go in a git commit (so Undo, Go back or Bring back puts them
// back). What git does not keep (.hatch/: chat, session, grants, pictures;
// dist/; node_modules/) waits in <root>/removed/<id>/ until the app comes back.
// What the app saved (its records, useData) is in Hatch's data engine, under
// the app id, and is never touched here.

export const removedDir = (id) => path.join(config.root, 'removed', id);

/** Deletes the app's own files (git keeps them in the next commit); .hatch/, dist/ and node_modules/ stay for stashLeftovers. */
export function deleteAppFiles(id) {
  const dir = appDir(id);
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (KEEP_ON_REMOVE.has(e.name)) continue;
    fs.rmSync(path.join(dir, e.name), { recursive: true, force: true });
  }
}
const KEEP_ON_REMOVE = new Set(['.hatch', 'dist', 'node_modules']);

/** Moves what is left of a removed app's folder out of apps/ (home stops listing it). */
export function stashLeftovers(id) {
  const from = appDir(id);
  if (!fs.existsSync(from)) return;
  const to = removedDir(id);
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
}

/** After the app's files came back: its chat, session and bundle come back too. True when there was something to bring. */
export function unstashLeftovers(id) {
  const from = removedDir(id);
  if (!fs.existsSync(from) || !fs.existsSync(appDir(id))) return false;
  // Merged: what was written into the folder since (a restore line in the chat) stays.
  const merge = (src, dest) => {
    for (const name of fs.readdirSync(src)) {
      const a = path.join(src, name);
      const b = path.join(dest, name);
      if (!fs.existsSync(b)) fs.renameSync(a, b);
      else if (fs.statSync(a).isDirectory() && fs.statSync(b).isDirectory()) merge(a, b);
      else if (name === 'chat.jsonl') fs.writeFileSync(b, Buffer.concat([fs.readFileSync(a), fs.readFileSync(b)]));
    }
  };
  merge(from, appDir(id));
  fs.rmSync(from, { recursive: true, force: true });
  return true;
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
