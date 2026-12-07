// The visual history's card line (SPEC 4.4): a short plain summary of a change.
// Claude is asked to end each reply with "SUMMARY: ..." (claude.mjs and the turn
// prompt). When it does not, one small tool-less call writes it from the diff,
// after the commit, so Done is never slower. Kept in <app>/.hatch/summaries.json
// ({commit: line}); git.mjs history() reads it next to the Hatch-Summary trailer.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';
import * as git from './git.mjs';

const file = (appId) => path.join(config.apps, appId, '.hatch', 'summaries.json');

export function readSummaries(appId) {
  try {
    return JSON.parse(fs.readFileSync(file(appId), 'utf8')) || {};
  } catch {
    return {};
  }
}

function save(appId, commit, line) {
  // Never brings back the folder of a removed app (home would list it).
  if (!fs.existsSync(path.join(config.apps, appId))) return;
  const all = readSummaries(appId);
  all[commit] = line;
  fs.mkdirSync(path.dirname(file(appId)), { recursive: true });
  fs.writeFileSync(file(appId), JSON.stringify(all, null, 1));
}

const SCHEMA = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] };

/** Resolves the line (also saved), or null. Never rejects. */
export async function summarizeChange(appId, commit, request) {
  try {
    const diff = (await git.git(['show', '--format=', '--stat', '-p', '-U1', commit, '--', `${appId}/`], { allowFail: true })).stdout.slice(0, 8000);
    const prompt =
      `A person asked their phone's app maker:\n"${request}"\n\nThis is the change that was made:\n${diff}\n\n` +
      `Write what changed for the person, in under 8 plain words, no full stop. Say what they will notice, e.g. "Weekly chart of your glasses" or "Bigger add button".`;
    const r = await claudeOnce(
      config.apps,
      ['-p', '--model', config.classifyModel, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--tools', '', '--no-session-persistence', prompt],
      { timeoutMs: 45000 }
    );
    const j = JSON.parse(r.stdout);
    if (j.is_error) return null;
    const out = j.structured_output ?? (typeof j.result === 'string' ? JSON.parse(j.result) : null);
    const line = String(out?.summary || '').replace(/\s+/g, ' ').replace(/[.]$/, '').trim().slice(0, 100);
    if (!line) return null;
    save(appId, commit, line);
    return line;
  } catch {
    return null;
  }
}

/**
 * Card lines for changes made before there were any (older builds kept only
 * the request): when the history is opened, the newest changes with no line
 * get one, one small call at a time, after the history has been sent. Each
 * commit is tried once per hatchd run, so a failing call never loops.
 * Overnight changes carry their own line (Hatch-Auto, Hatch-Why); "Go back"
 * and "Remove" commits are Hatch's own and need none.
 */
export const BACKFILL_MAX = 10;
const tried = new Set();
const running = new Set();

export function needsLine(item) {
  return !!item && !item.summary && !item.auto && !!item.commit && !!String(item.message || '').trim() && !/^(Go back to [0-9a-f]+|Remove [a-z0-9-]+)$/.test(item.message);
}

/** Resolves when done; `onLine(commit, line)` for each line written. Never rejects. */
export async function backfill(appId, items, onLine, { blocked = () => false, summarize = summarizeChange } = {}) {
  if (running.has(appId)) return;
  const todo = items.filter((it) => needsLine(it) && !tried.has(`${appId}:${it.commit}`)).slice(0, BACKFILL_MAX);
  if (!todo.length) return;
  running.add(appId);
  try {
    for (const it of todo) {
      if (blocked()) break;
      tried.add(`${appId}:${it.commit}`);
      const line = await summarize(appId, it.commit, it.message);
      if (line) onLine(it.commit, line);
    }
  } finally {
    running.delete(appId);
  }
}
