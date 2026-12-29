// A home screen someone sent (SPEC 6.5, malleability rule). Hatch (Share.kt)
// asked the owner first ("Sam sent you their home screen. Try it?"), checked
// the package like any received app, cleared home's saved permission answers,
// and put it in <root>/.incoming/home with offer.json {from, keepLayout}.
//
// Here the owner's home becomes theirs as one change in home's history
// ("Use Sam's home screen"), so Changes shows a card and Go back puts the old
// home back. Never touched: .hatch/ (sessions, chat, stamp), node_modules/,
// and layout.json unless the owner chose their layout too. Owner-added files
// that are not code stay; the owner's code files that are not in theirs go,
// so their home builds as they made it.
//
// lookOnly: Hatch could not check who sent it. A home's code can do what the owner's own
// can, so then only ui.json (icons, colours, the bar) and, if chosen, layout.json are taken.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { blobHash, shippedVersion } from './defaults.mjs';
import * as git from './git.mjs';
import * as upstream from './upstream.mjs';

export const incomingHome = () => path.join(config.root, '.incoming', 'home');

const SKIP_DIRS = new Set(['.hatch', 'node_modules', '.git']);
const LOOK = new Set(['ui.json', 'layout.json']);
const CODE_RE = /\.(tsx?|jsx?|mjs|cjs)$/;

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

/** Files under dir, relative with forward slashes, without SKIP_DIRS. */
function listFiles(dir, rel = '') {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...listFiles(dir, r));
    } else if (e.isFile()) out.push(r);
  }
  return out;
}

/** Is the staged package a home screen Hatch can run? Returns a reason, or null. */
export function checkPackage(dir) {
  const manifest = readJson(path.join(dir, 'app.json'));
  if (!manifest || manifest.id !== 'home') return 'not a home screen';
  const entry = typeof manifest.entry === 'string' ? manifest.entry : 'index.tsx';
  if (!/^[\w.-]+$/.test(entry) || !fs.existsSync(path.join(dir, entry))) return 'no entry file';
  if (!fs.existsSync(path.join(dir, 'dist', 'app.js'))) return 'no built bundle';
  return null;
}

const say = (from) => (from ? `Use ${from}'s home screen` : 'Use the shared home screen');

/**
 * Applies a waiting shared home, if there is one. Returns
 * {result: 'none'|'applied'|'rejected', commit?, from?, reason?}.
 */
export async function applySharedHome({ log = () => {} } = {}) {
  const src = incomingHome();
  const offer = readJson(path.join(src, 'offer.json'));
  if (!offer) return { result: 'none' };
  const from = typeof offer.from === 'string' ? offer.from.slice(0, 60) : '';
  const keepLayout = offer.keepLayout !== false;
  const lookOnly = offer.lookOnly === true;
  const reason = checkPackage(src);
  if (reason) {
    fs.rmSync(src, { recursive: true, force: true });
    log(`shared home not used: ${reason}`);
    return { result: 'rejected', reason, from };
  }
  const home = path.join(config.apps, 'home');
  fs.mkdirSync(home, { recursive: true });
  await git.ensureRepo();
  // The owner's layout as it is now, so Go back after "use their layout too" brings it back.
  if (!keepLayout) await git.commitPaths(['home/layout.json'], 'Your home layout\n\nHatch-Summary: Your home layout as it was');
  // A home git never tracked: keep its state first, so Go back has something to go back to.
  const tracked = await git.git(['ls-tree', '-r', '--name-only', 'HEAD', '--', 'home/'], { allowFail: true });
  if (!tracked.ok || !tracked.stdout.trim()) await git.commitPaths(['home/'], 'Home before the shared home screen');

  const theirs = listFiles(src).filter((f) => (lookOnly ? LOOK.has(f) && readJson(path.join(src, f)) !== null : f !== 'offer.json' && !f.startsWith('dist/')));
  const ours = lookOnly ? [] : listFiles(home).filter((f) => !f.startsWith('dist/'));
  const take = (f) => f !== 'layout.json' || !keepLayout;
  const written = [];
  const removed = [];
  for (const f of ours) {
    if (theirs.includes(f) || f === 'layout.json') continue;
    if (CODE_RE.test(f) || f === 'package.json' || f === 'ui.json') {
      fs.rmSync(path.join(home, f), { force: true });
      removed.push(f);
    }
  }
  for (const f of theirs) {
    if (!take(f)) continue;
    let data = fs.readFileSync(path.join(src, f));
    if (f === 'app.json') {
      // It is the owner's home now: local, not "from" anyone.
      const m = JSON.parse(String(data));
      m.id = 'home';
      m.origin = 'local';
      delete m.from;
      data = Buffer.from(JSON.stringify(m, null, 2) + '\n');
    }
    const dest = path.join(home, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    written.push(f);
  }
  // Their built bundle, so home runs at once; app.js last so the reload sees a whole bundle.
  const dist = lookOnly ? [] : listFiles(path.join(src, 'dist')).sort((a, b) => (a === 'app.js') - (b === 'app.js'));
  for (const f of dist) {
    const dest = path.join(home, 'dist', f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = dest + '.incoming';
    fs.copyFileSync(path.join(src, 'dist', f), tmp);
    fs.renameSync(tmp, dest);
  }
  const message = lookOnly ? 'Use the look of a shared home screen' : say(from);
  const commit = await git.commitPaths(
    [...written, ...removed].map((f) => `home/${f}`),
    `${message}\n\nHatch-Summary: ${message}\nHatch-Shared-From: ${from || 'a file'}`
  );
  const now = Object.fromEntries(listFiles(home).filter((f) => !f.startsWith('dist/')).map((f) => [f, blobHash(fs.readFileSync(path.join(home, f)))]));
  if (!lookOnly) await upstream.replaced('home', now, shippedVersion('home')?.known ?? {});
  fs.rmSync(src, { recursive: true, force: true });
  log(`shared home applied${from ? ` from ${from}` : ''}: ${written.length} files, ${removed.length} removed, ${keepLayout ? 'your layout kept' : 'their layout'}${commit ? `, commit ${commit}` : ''}`);
  return { result: 'applied', commit, from, keepLayout, written, removed };
}
