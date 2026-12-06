// What Hatch learns from each app (SPEC 4.4 "Usage"), hatchd's side: read the
// usage file the host writes (app/src/runtime/usageCore.ts), turn it into a
// short plain digest for that app's improve prompt and for the "What Hatch
// learns" view, and the per-app and global improve settings.
//
// The digest is the only form in which usage leaves the phone, and only inside
// that app's own improve prompt to Claude.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import * as apps from './apps.mjs';

const DAY = 24 * 60 * 60 * 1000;

const hatchFile = (appId, name) => path.join(apps.appDir(appId), '.hatch', name);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

export function readUsage(appId) {
  const f = readJson(hatchFile(appId, 'usage.json'), null);
  return f && f.v === 1 && f.days ? f : { v: 1, days: {}, labels: {}, raw: [] };
}

export function clearUsage(appId) {
  fs.rmSync(hatchFile(appId, 'usage.json'), { force: true });
}

const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The last `days` days of aggregates, summed. */
export function window(appId, days = 7, now = Date.now()) {
  const f = readUsage(appId);
  const from = dayKey(now - (days - 1) * DAY);
  const sum = { s: 0, ms: 0, lens: [], quick: 0, taps: {}, dead: {}, screens: {}, scroll: {}, input: {}, err: {}, slow: {}, open: [], days: 0 };
  for (const [k, d] of Object.entries(f.days)) {
    if (k < from) continue;
    sum.days++;
    sum.s += d.s || 0;
    sum.ms += d.ms || 0;
    sum.quick += d.quick || 0;
    sum.lens.push(...(d.lens || []));
    sum.open.push(...(d.open || []));
    for (const m of ['taps', 'dead', 'err', 'slow']) for (const [x, n] of Object.entries(d[m] || {})) sum[m][x] = (sum[m][x] || 0) + n;
    for (const m of ['screens', 'scroll', 'input'])
      for (const [x, [a, b]] of Object.entries(d[m] || {})) {
        const v = (sum[m][x] ||= [0, 0]);
        v[0] += a;
        v[1] += b;
      }
  }
  return { ...sum, labels: f.labels || {} };
}

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const secs = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);

/**
 * The digest: a few plain lines (a few hundred tokens), e.g.
 *   "Add" (index.tsx:12): 41 taps
 * Empty array when there is nothing to say.
 */
export function digest(appId, { days = 7, now = Date.now() } = {}) {
  const w = window(appId, days, now);
  if (!w.s && !Object.keys(w.taps).length) return [];
  const label = (k) => {
    const l = w.labels[k];
    const where = /^[^:]+:\d+:\d+$/.test(k) ? k.replace(/:\d+$/, '') : null;
    return l ? `"${l}"${where && !l.includes(where) ? ` (${where})` : ''}` : where || k;
  };
  const out = [];
  out.push(`Last ${days} days: ${count(w.s, 'session')}, ${secs(w.ms)} in total, a typical session ${secs(median(w.lens))}.`);
  if (w.quick) out.push(`Closed within 5 seconds without a tap: ${w.quick} of ${count(w.s, 'session')}.`);
  const taps = top(w.taps, 8);
  if (taps.length) out.push(`Taps: ${taps.map(([k, n]) => `${label(k)} ${count(n, 'time')}`).join('; ')}. Nothing else was tapped.`);
  else out.push('No taps yet.');
  const dead = top(w.dead, 4);
  if (dead.length) out.push(`Tapped where nothing happens: ${dead.map(([k, n]) => `${label(k)} ${count(n, 'time')}`).join('; ')}.`);
  const screens = Object.entries(w.screens).sort((a, b) => b[1][1] - a[1][1]).slice(0, 6);
  if (screens.length) out.push(`Screens: ${screens.map(([k, [opens, ms]]) => `"${k}" opened ${count(opens, 'time')}, ${secs(ms)} in total`).join('; ')}.`);
  const scroll = Object.entries(w.scroll).filter(([, [, n]]) => n > 0).slice(0, 4);
  if (scroll.length) out.push(`Scrolled down, on average: ${scroll.map(([k, [sum, n]]) => `${k === 'main' ? 'main screen' : `"${k}"`} ${Math.round((100 * sum) / n)}%`).join('; ')}.`);
  const input = Object.entries(w.input).slice(0, 4);
  if (input.length) out.push(`Typing: ${input.map(([k, [uses, chars]]) => `${label(k)} ${count(uses, 'time')}, about ${count(Math.round(chars / Math.max(1, uses)), 'character')} each`).join('; ')}.`);
  const slow = top(w.slow, 3);
  if (slow.length) out.push(`Slow to respond (over 100 ms): ${slow.map(([k, n]) => `${label(k)} ${count(n, 'time')}`).join('; ')}.`);
  if (w.open.length) out.push(`Opens in about ${median(w.open)} ms.`);
  const errs = top(w.err, 3);
  if (errs.length) out.push(`Errors: ${errs.map(([k, n]) => `${k} (${count(n, 'time')})`).join('; ')}.`);
  // Keep it to a few hundred tokens.
  let text = '';
  const kept = [];
  for (const l of out) {
    if ((text + l).length > 1400) break;
    kept.push(l);
    text += l + '\n';
  }
  return kept;
}

/** For picking tonight's app: sessions and time in the last `days` days. */
export function usageStats(appId, days = 7, now = Date.now()) {
  const w = window(appId, days, now);
  return { sessions: w.s, ms: w.ms };
}

// ---- improve settings ---------------------------------------------------

/** Per app: {enabled (default true), lastImproved (ms or 0)} in <id>/.hatch/improve.json. */
export function appSettings(appId) {
  const s = readJson(hatchFile(appId, 'improve.json'), {});
  return { enabled: s.enabled !== false, lastImproved: Number(s.lastImproved) || 0 };
}

export function setAppSettings(appId, patch) {
  const s = { ...readJson(hatchFile(appId, 'improve.json'), {}), ...patch };
  writeJson(hatchFile(appId, 'improve.json'), s);
  return appSettings(appId);
}

const globalFile = () => path.join(config.root, 'improve.json');

/**
 * Global: {nightly (default true), autoApply (default true)} in
 * /sdcard/Hatch/improve.json; the nightly worker (NightlyWorker.kt) reads it too.
 */
export function globalSettings() {
  const s = readJson(globalFile(), {});
  return { nightly: s.nightly !== false, autoApply: s.autoApply !== false };
}

export function setGlobalSettings(patch) {
  const s = { ...readJson(globalFile(), {}) };
  if (typeof patch?.nightly === 'boolean') s.nightly = patch.nightly;
  if (typeof patch?.autoApply === 'boolean') s.autoApply = patch.autoApply;
  writeJson(globalFile(), s);
  return globalSettings();
}
