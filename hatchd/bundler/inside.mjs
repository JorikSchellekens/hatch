// An app's files, and nothing around them. What the engine reads for an app ends
// up in its bundle, its icon or a message, so a path an app chose (an import, a
// package.json field, a symlink) is followed only while the file it really is
// lies in the app's own folder.
import fs from 'node:fs';
import path from 'node:path';

export const OUTSIDE = "is outside this app's folder. An app can use only its own files, @hatch/kit and the libraries Hatch has";

const within = (dir, p) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

function outside(what) {
  return Object.assign(new Error(`"${what}" ${OUTSIDE}`), { outside: true });
}

/** Every spelling of the folder itself: as given, and resolved (/sdcard on the phone, /var on the Mac). */
export function folder(dir) {
  const given = path.resolve(dir);
  let real = given;
  try {
    real = fs.realpathSync(given);
  } catch {}
  return { given, real };
}

/** The path as written stays in the folder (nothing is looked up). */
export const written = (root, p) => within(root.given, path.resolve(p)) || within(root.real, path.resolve(p));

/** True when no part of `file` below `dir` is a symlink; throws when it does not exist. */
function plain(dir, file) {
  let at = dir;
  for (const part of path.relative(dir, file).split(path.sep)) {
    if (!part) continue;
    at = path.join(at, part);
    if (fs.lstatSync(at).isSymbolicLink()) return false;
  }
  return true;
}

/** Where `file` really is, when that is inside `root` (from folder()); throws when it is not, or is not there. */
export function realInside(root, file, what = path.basename(file)) {
  const p = path.resolve(file);
  // No symlink on the way: it is where it says it is. (Asks nothing of the folders above the app, which Android may not let Hatch list.)
  for (const dir of [root.given, root.real]) if (within(dir, p) && plain(dir, p)) return p;
  const real = fs.realpathSync(p);
  if (!within(root.real, real)) throw outside(what);
  return real;
}

/**
 * The bytes of a file in the app's folder. The file that was checked is the one
 * that is read: the resolved path is opened without following a link, and looked
 * at again afterwards, so a link put there in between gives an error, not a file.
 */
export function readInside(root, file, what = path.basename(file)) {
  const r = typeof root === 'string' ? folder(root) : root;
  const real = realInside(r, file, what);
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  const fd = fs.openSync(real, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`"${what}" is not a file`);
    const data = fs.readFileSync(fd);
    if (realInside(r, real, what) !== real) throw outside(what);
    return data;
  } finally {
    fs.closeSync(fd);
  }
}
