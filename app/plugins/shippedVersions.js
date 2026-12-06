// apps-default-versions.json for the APK (read by DefaultApps.kt and
// hatchd/src/defaults.mjs): per built-in app, this build's files as git blob
// hashes, a version id over them, and every version of each file the repo has
// ever shipped (from git history), so a phone can tell "unchanged old copy"
// from "the owner changed it". dist/, node_modules/ and .hatch/ are left out.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SKIP = new Set(['dist', 'node_modules', '.hatch', '.git']);

function blobHash(buf) {
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function listFiles(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) out.push(...listFiles(dir, r));
    } else if (e.isFile()) out.push(r);
  }
  return out.sort();
}

/** Blob hashes of every file under `rel` in every commit that touched it. Empty without git. */
function history(repoRoot, rel) {
  const known = {};
  const run = (args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  let commits = [];
  try {
    commits = run(['log', '--format=%H', '--', `${rel}/`]).split('\n').filter(Boolean);
  } catch {
    return known;
  }
  for (const c of commits) {
    let tree = '';
    try {
      tree = run(['ls-tree', '-r', c, '--', `${rel}/`]);
    } catch {
      continue;
    }
    for (const line of tree.split('\n')) {
      const m = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
      if (!m) continue;
      const f = m[2].slice(rel.length + 1);
      if (f.split('/').some((p) => SKIP.has(p) || p.startsWith('.'))) continue;
      (known[f] ??= []).includes(m[1]) || known[f].push(m[1]);
    }
  }
  return known;
}

/** One app's entry. `dir` is the app's folder, `rel` its path in the repo (for history). */
function appVersion(dir, repoRoot, rel) {
  const files = {};
  for (const f of listFiles(dir)) files[f] = blobHash(fs.readFileSync(path.join(dir, f)));
  const known = repoRoot && rel ? history(repoRoot, rel) : {};
  for (const [f, h] of Object.entries(files)) (known[f] ??= []).includes(h) || known[f].push(h);
  const version = crypto
    .createHash('sha1')
    .update(Object.keys(files).map((f) => `${f} ${files[f]}\n`).join(''))
    .digest('hex');
  return { version, files, known };
}

module.exports = { appVersion, blobHash };
