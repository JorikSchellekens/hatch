// The journal (SPEC 4.5): one line for everything Hatch did and how it ended, in
// <root>/logs/journal.jsonl: every turn, Hatch update, merge, sent app, rule and Go back.
// A line that failed always says why, with a code a program can count and a reason a
// person can read. It never holds what the person asked or what Claude said, only which
// app, how it ended and how long each part took, so it can be sent along with a problem.
import fs from 'node:fs';
import path from 'node:path';
import { config, VERSION } from './config.mjs';

/** Bounded: past MAX_BYTES the oldest half goes. */
export const MAX_BYTES = 512 * 1024;
const file = () => path.join(config.logs, 'journal.jsonl');

/**
 * How things end. done: it landed. answered: only an answer, nothing changed. same:
 * nothing to do. waiting: kept as it was, and it can be tried again. stopped: the person
 * stopped it. failed: put back, or not done.
 */
export const OUTCOMES = ['done', 'answered', 'same', 'waiting', 'stopped', 'failed'];
const WITH_REASON = new Set(['waiting', 'failed']);

/** `HATCH_STRICT=1` (the tests): a failure without its code and reason throws instead of being written as "unknown". */
const strict = () => process.env.HATCH_STRICT === '1';

/** {code, reason} of a failure, checked: both have to be there. */
export function why(code, reason, what = 'a failure') {
  const c = String(code || '');
  const r = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (/^[a-z][a-z-]*$/.test(c) && r) return { code: c, reason: r };
  if (strict()) throw new Error(`${what} has no code or no reason: ${JSON.stringify({ code, reason })}`);
  return { code: c || 'unknown', reason: r || 'Hatch did not say why' };
}

/** One line. kind: turn, update, merge, share, rule, restore, remove, start, check, shown (a build that waited for a calm moment came in). */
export function note({ kind, app = null, id = null, outcome, code, reason, ...rest }) {
  if (!OUTCOMES.includes(outcome)) {
    if (strict()) throw new Error(`journal: "${outcome}" is not an outcome`);
    [outcome, code, reason] = ['failed', 'unknown', `it ended as "${outcome}"`];
  }
  const line = { t: Date.now(), v: VERSION, kind, app, ...(id ? { id } : null), outcome, ...(WITH_REASON.has(outcome) ? why(code, reason, `${kind} ${app}`) : null), ...rest };
  try {
    fs.mkdirSync(config.logs, { recursive: true });
    fs.appendFileSync(file(), JSON.stringify(line) + '\n');
    if (fs.statSync(file()).size > MAX_BYTES) trim();
  } catch (e) {
    console.error('journal not written:', e?.message || e);
  }
  return line;
}

function trim() {
  const lines = fs.readFileSync(file(), 'utf8').trim().split('\n');
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, lines.slice(Math.ceil(lines.length / 2)).join('\n') + '\n');
  fs.renameSync(tmp, file());
}

/** The last `limit` lines, oldest first; a line cut off by a stop is left out. */
export function read(limit = 200) {
  let text;
  try {
    text = fs.readFileSync(file(), 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    })
    .slice(-limit);
}

/**
 * Where a turn's time goes. One phase runs at a time and every moment belongs to one, so
 * the phases add up to the total. queue: behind another turn. prepare: Hatch's own work
 * before and after Claude. files: finding out which files changed. start: the claude program starting. claude: Claude working.
 * asking: waiting for the person's answer. checks: build, types, smoke check, test run.
 * reload: the phone showing the new build. fix: a fix round, its checks included. review:
 * the look-over, its checks included. commit: writing it into history. calm: the new
 * build is ready and the person is in the middle of something: nobody's work.
 */
export const PHASES = ['queue', 'prepare', 'files', 'start', 'claude', 'asking', 'checks', 'reload', 'fix', 'review', 'commit', 'calm'];

export class Phases {
  constructor(first = 'queue', now = () => performance.now()) {
    this.now = now;
    this.began = now();
    this.at = this.began;
    this.phase = first;
    this.spent = {};
    this.whole = null; // inside a fix round or the look-over: all of it counts as that
  }

  #add() {
    const t = this.now();
    this.spent[this.phase] = (this.spent[this.phase] ?? 0) + (t - this.at);
    this.at = t;
  }

  /** The time from now on is `phase`. Returns the phase before, to go back to. */
  enter(phase) {
    const was = this.phase;
    if (this.whole || phase === was) return was;
    this.#add();
    this.phase = phase;
    return was;
  }

  /** All of `job` is `phase`, whatever it enters meanwhile. */
  async during(phase, job) {
    const was = this.enter(phase);
    const outer = this.whole;
    this.whole ??= phase;
    try {
      return await job();
    } finally {
      this.whole = outer;
      this.enter(was);
    }
  }

  /** `ms` of the phase running now were `phase` instead, found out afterwards. */
  move(phase, ms) {
    this.#add();
    const from = this.phase;
    const n = Math.min(ms, this.spent[from]);
    this.spent[from] -= n;
    this.spent[phase] = (this.spent[phase] ?? 0) + n;
  }

  /** Milliseconds since it began. */
  get elapsed() {
    return Math.round(this.now() - this.began);
  }

  /** {phases: {name: ms}, ms}: whole milliseconds, and `ms` is their sum. */
  result() {
    this.#add();
    const phases = Object.fromEntries(PHASES.filter((p) => this.spent[p] >= 0.5).map((p) => [p, Math.round(this.spent[p])]));
    return { phases, ms: Object.values(phases).reduce((a, b) => a + b, 0) };
  }
}
