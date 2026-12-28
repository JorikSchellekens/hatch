// How often "Also change <app>?" would have come up, from the history of an apps folder:
//   node scripts/count-taps.mjs /sdcard/Hatch/apps
// Reads git only and prints counts only: no request text, no app names. The rule is the
// engine's own (hatchd/src/scope.mjs namedIn).
import { execFileSync } from 'node:child_process';
import { namedIn } from '../hatchd/src/scope.mjs';

const repo = process.argv[2];
if (!repo) {
  console.error('usage: node scripts/count-taps.mjs <apps folder>');
  process.exit(2);
}
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
/** An app's name as it was at a commit, so a rename since does not change the answer. */
const nameAt = (commit, id) => {
  try {
    return String(JSON.parse(git('show', `${commit}:${id}/app.json`)).name || id);
  } catch {
    return id;
  }
};

let requests = 0;
let several = 0;
let homeOnly = 0;
let asks = 0;
let removals = 0;
for (const rec of git('log', '--format=%x1e%H%x1f%s%x1f%b').split('\x1e').filter((x) => x.trim())) {
  const [commit, subject = '', body = ''] = rec.split('\x1f');
  if (/^Hatch-(Auto|Update|Merged|Reset|Rule):/m.test(body) || /^(Go back to|Remove |Keep |Reset )/.test(subject)) continue;
  requests++;
  const linked = /^Hatch-Apps:\s*(.+)$/m.exec(body)?.[1].trim().split(/[,\s]+/) ?? [];
  if (linked.length < 2) continue;
  several++;
  const [own, ...others] = linked;
  const before = others.filter((id) => {
    try {
      git('cat-file', '-e', `${commit}^:${id}`);
      return true;
    } catch {
      return false; // made by this change: never a question
    }
  });
  const list = before.map((id) => ({ id, name: nameAt(`${commit}^`, id) }));
  const named = new Set(namedIn(subject, list));
  const left = before.filter((id) => !named.has(id) && !(own === 'home' && id === 'automations'));
  if (!left.length) continue;
  asks++;
  if (left.join() === 'home') homeOnly++;
  if (/^Hatch-Summary: Removed /m.test(body)) removals++;
}
console.log(`${requests} requests changed something; ${several} of them changed several apps.`);
console.log(`${asks} would ask first (${homeOnly} of those only about the home screen, ${removals} to remove an app).`);
