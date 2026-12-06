// Hatch's Bare processes (SPEC 6.10): the groups engine and apps' own workers.
// - jniLibs: libbare.so (the runtime) and every native addon the bundle links,
//   named lib<addon>.<version>.so, from build/bare (packages/bare/scripts/pack-android.sh).
//   They run from nativeLibraryDir like the engine's binaries (W^X), extracted on
//   install (withHatchEngine sets useLegacyPackaging).
// - assets/bare/hatch-bare.bundle: packages/bare/src/main.js and its imports.
// - assets/bare/libs/<name>.cjs: libraries app workers can require (webtorrent).
// Called from withHatchEngine's mod right after it refills jniLibs (it clears the
// folder first, and the order of two dangerous mods is not something to rely on).
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BARE = path.join(REPO_ROOT, 'build/bare');

function copyBare(root) {
  const assets = path.join(root, 'app/src/main/assets/bare');
  fs.rmSync(assets, { recursive: true, force: true });
  if (!fs.existsSync(path.join(BARE, 'hatch-bare.bundle'))) {
    if (process.env.HATCH_BARE === 'skip') {
      console.warn('withHatchBare: no build/bare (HATCH_BARE=skip); groups and workers will say they are unavailable.');
      return;
    }
    throw new Error('withHatchBare: build/bare missing. Run packages/bare/scripts/pack-android.sh (or set HATCH_BARE=skip).');
  }
  const libs = path.join(root, 'app/src/main/jniLibs/arm64-v8a');
  fs.mkdirSync(libs, { recursive: true });
  for (const f of fs.readdirSync(path.join(BARE, 'lib'))) fs.copyFileSync(path.join(BARE, 'lib', f), path.join(libs, f));
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(BARE, 'hatch-bare.bundle'), path.join(assets, 'hatch-bare.bundle'));
  // Libraries app workers load on first require (webtorrent).
  const wl = path.join(BARE, 'libs');
  if (fs.existsSync(wl)) {
    fs.mkdirSync(path.join(assets, 'libs'), { recursive: true });
    for (const f of fs.readdirSync(wl)) fs.copyFileSync(path.join(wl, f), path.join(assets, 'libs', f));
  }
}

module.exports = { copyBare };
