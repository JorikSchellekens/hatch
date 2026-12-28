// What Hatch last gave each built-in app: refs/upstream/<id> in the apps repo.
//
// The ref is a chain of commits, newest first. Each one's tree is the version of the app
// that Hatch shipped and this phone took (the files themselves, as the merge needs their
// text), and its message says from where in the app's history it holds (Hatch-At: the
// commit on the main branch). So the base of any point in history can be found:
//   - an update, a merge or a reset adds an entry once it has landed;
//   - Go back adds the entry of the point it went back to, so the files and their base move
//     together. Without that a recorded base is worse than none (design/PLAN.md, step 7).
// Files the person deleted stay in the base: in the base and not in the app means deleted.
//
// An app from before this record gets its first entry from its history (fromHistory).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from './git.mjs';

const ref = (id) => `refs/upstream/${id}`;
/** Commits of history looked at for a first entry. */
const DEPTH = 500;

const line = async (...a) => String(await git.gitBytes(...a)).trim();

/** The file's bytes by blob hash. */
export const blob = (hash) => git.gitBytes(['cat-file', 'blob', hash]);

/** Every entry, newest first: [{commit, tree, at}]. */
async function entries(id) {
  const r = await git.git(['log', '--format=%H%x1f%T%x1f%b%x1e', ref(id)], { allowFail: true });
  if (!r.ok) return [];
  return r.stdout
    .split('\x1e')
    .filter((x) => x.trim())
    .map((rec) => {
      const [commit, tree, body] = rec.trim().split('\x1f');
      return { commit, tree, at: /^Hatch-At: ([0-9a-f]{40})$/m.exec(body)?.[1] ?? null };
    });
}

/** {path: blob hash} of a tree. */
async function files(tree) {
  const out = {};
  for (const rec of String(await git.gitBytes(['ls-tree', '-r', '-z', tree])).split('\0').filter(Boolean)) {
    const m = /^\d+ blob ([0-9a-f]{40})\t([\s\S]+)$/.exec(rec);
    if (m) out[m[2]] = m[1];
  }
  return out;
}

/** The version the app holds now as {path: blob hash}, or null when nothing is recorded. */
export async function base(id) {
  const [tip] = await entries(id);
  return tip ? files(tip.tree) : null;
}

/** Adds an entry: `list` is {path: blob hash}, `at` the commit it holds from (default: now). */
async function add(id, list, { at = 'HEAD', say }) {
  const index = path.join(os.tmpdir(), `hatch-upstream-${crypto.randomUUID()}`);
  try {
    const env = { GIT_INDEX_FILE: index };
    await git.gitBytes(['update-index', '-z', '--index-info'], { env, input: Object.entries(list).map(([f, h]) => `100644 ${h}\t${f}\0`).join('') });
    const tree = await line(['write-tree'], { env });
    return await addTree(id, tree, { at, say });
  } finally {
    fs.rmSync(index, { force: true });
  }
}

async function addTree(id, tree, { at = 'HEAD', say }) {
  const on = await line(['rev-parse', '--verify', `${at}^{commit}`]);
  const [tip] = await entries(id);
  if (tip?.tree === tree) return false;
  const who = { GIT_AUTHOR_NAME: 'Hatch', GIT_AUTHOR_EMAIL: 'hatch@localhost', GIT_COMMITTER_NAME: 'Hatch', GIT_COMMITTER_EMAIL: 'hatch@localhost' };
  const made = await line(['commit-tree', tree, ...(tip ? ['-p', tip.commit] : []), '-m', `${say}\n\nHatch-At: ${on}`], { env: who });
  await git.gitBytes(['update-ref', ref(id), made, ...(tip ? [tip.commit] : [])]);
  return true;
}

/** The app took the shipped version in `dir` ({path: hash} in v.files). */
export async function took(id, dir, v) {
  const names = Object.keys(v.files || {});
  const hashes = (await line(['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: names.map((f) => `${path.join(dir, f)}\n`).join('') })).split('\n');
  const list = Object.fromEntries(names.map((f, i) => [f, hashes[i]]));
  return add(id, list, { say: `${id} ${v.version}` });
}

/**
 * A home someone sent replaced this one. Which version theirs came from is not known: a file
 * that is byte for byte one Hatch shipped is its own base, the others keep the one they had.
 */
export async function replaced(id, current, known) {
  const had = await base(id);
  if (!had) return false;
  const list = { ...had };
  for (const [f, h] of Object.entries(current)) if (known[f]?.includes(h)) list[f] = h;
  return add(id, list, { say: `${id} replaced` });
}

/** Go back to `commit` landed as the newest commit: the base goes back with the files. */
export async function wentBack(id, commit, known) {
  const all = await entries(id);
  if (!all.length) return false;
  for (const e of all) {
    if (e.at && (await git.git(['merge-base', '--is-ancestor', e.at, commit], { allowFail: true })).ok) return addTree(id, e.tree, { say: `${id} back to ${commit}` });
  }
  // Older than the record.
  const list = await fromHistory(id, known, commit);
  return Object.keys(list).length ? add(id, list, { say: `${id} back to ${commit}, from its history` }) : false;
}

/** The app's history from `commit` back, following each "Go back to" to the point it went to. */
async function lineage(id, commit) {
  const out = [];
  let from = commit;
  const seen = new Set();
  while (from && !seen.has(from) && out.length < DEPTH) {
    seen.add(from);
    const r = await git.git(['-c', 'core.quotePath=false', 'log', `-n${DEPTH}`, '--raw', '--no-abbrev', '--no-renames', '--format=%x1e%s%x1f%b%x1f', from, '--', `${id}/`], { allowFail: true });
    from = null;
    if (!r.ok) break;
    for (const rec of r.stdout.split('\x1e').filter((x) => x.trim())) {
      const [subject, body = '', changes = ''] = rec.split('\x1f');
      const linked = /^Hatch-Apps:\s*(.+)$/m.exec(body)?.[1].trim().split(/[,\s]+/) ?? [id];
      const back = /^Go back to ([0-9a-f]{4,40}\^?)$/.exec(subject)?.[1];
      // Only this app's own Go back put all of it at that point; for a linked app it may have been a part.
      if (back && linked[0] === id) {
        from = back;
        break;
      }
      for (const l of changes.split('\n')) {
        const m = /^:\d+ \d+ ([0-9a-f]{40}) ([0-9a-f]{40}) \w+\t(.+)$/.exec(l);
        if (m) out.push({ f: m[3].slice(id.length + 1), hashes: [m[2], m[1]] });
      }
    }
  }
  return out;
}

/**
 * The best that history can say about the version the app holds: for each file the newest
 * one Hatch ever shipped (`known`: {path: [hash]}). Exact until the first merged update after
 * it, and behind by those updates after that, because a merge commits only the merged file.
 */
export async function fromHistory(id, known, commit = 'HEAD') {
  const list = {};
  for (const { f, hashes } of await lineage(id, commit)) {
    const h = list[f] ?? hashes.find((x) => known[f]?.includes(x));
    if (h) list[f] = h;
  }
  return list;
}

/**
 * The first entry of an app from before this record. When the app is at the version this
 * APK ships (`current`) and nobody went back since it arrived, that version is exact.
 */
export async function begin(id, { dir, v, current, log = () => {} }) {
  if ((await entries(id)).length) return false;
  if (!(await git.git(['rev-parse', '--verify', 'HEAD'], { allowFail: true })).ok) return false;
  if (current) {
    const r = await git.git(['log', '--format=%s%x1f%b%x1e', '--', `${id}/`], { allowFail: true });
    const recs = r.stdout.split('\x1e').map((x) => x.trim()).filter(Boolean);
    const arrived = recs.findIndex((x) => x.includes(`Hatch-Update: ${v.version}`) || x.includes(`Hatch-Reset: ${v.version}`));
    const back = recs.findIndex((x) => /^Go back to /.test(x));
    if (back < 0 || (arrived >= 0 && arrived < back)) {
      await took(id, dir, v);
      log(id, `recorded what Hatch shipped: version ${v.version.slice(0, 8)}`);
      return true;
    }
  }
  const list = await fromHistory(id, v.known || {});
  if (!Object.keys(list).length) return false;
  await add(id, list, { say: `${id} from its history` });
  log(id, `recorded what Hatch shipped, from this app's history: ${Object.keys(list).length} files`);
  return true;
}
