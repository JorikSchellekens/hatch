// Every test that runs hatchd ends with this: each error it sent and each journal line
// that failed has a code and a reason, and a line's phases add up to its total.
import fs from 'node:fs';
import path from 'node:path';

const CODE = /^[a-z][a-z-]*$/;
const explained = (x) => CODE.test(x.code ?? '') && x.code !== 'unknown' && typeof x.reason === 'string' && x.reason.trim() !== '';

/** {lines, bad}: the journal under `root`, and what is wrong with it or with `msgs`, in words. */
export function journalProblems(root, msgs = []) {
  const file = path.join(root, 'logs', 'journal.jsonl');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const bad = [];
  for (const m of msgs) if (m.type === 'error' && !explained(m)) bad.push(`error without code or reason: ${JSON.stringify(m).slice(0, 300)}`);
  for (const l of lines) {
    if (['failed', 'waiting'].includes(l.outcome) && !explained(l)) bad.push(`journal line without code or reason: ${JSON.stringify(l).slice(0, 300)}`);
    if (l.phases && Object.values(l.phases).reduce((a, b) => a + b, 0) !== l.ms) bad.push(`phases do not add up: ${JSON.stringify(l)}`);
  }
  // Every request that was announced has its line.
  const noted = new Set(lines.map((l) => l.id));
  for (const m of msgs) if (m.type === 'done' && m.requestId && !noted.has(m.requestId)) bad.push(`done without a journal line: ${m.requestId}`);
  return { lines, bad };
}
