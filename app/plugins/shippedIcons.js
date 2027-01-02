// Built-in apps ship their checked icon (hatchd/src/glyph.mjs) in the APK, so a
// new built-in app has its real icon on the first draw instead of the symbol
// until hatchd has started and checked icon.svg (minutes after an upgrade).
// Only what the phone draws from is kept: glyph.json and the pictures it names.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const KEEP = new Set(['glyph.json', 'glyph-mask.png', 'icon-full.png', 'lens-mask.png']);
/**
 * The APK leaves out asset folders whose name starts with a dot, so .hatch/ ships
 * as this name and DefaultApps.kt (ASSET_HATCH) copies it back to .hatch/.
 */
const ASSET_HATCH = 'hatch-dot';

/**
 * Writes <appDir>/hatch-dot/glyph.json (and its pictures) for the app's icon.svg,
 * as hatchd writes .hatch/. Returns hatchd's result, or null with no icon.svg.
 */
async function shipIcon(appDir) {
  if (!fs.existsSync(path.join(appDir, 'icon.svg'))) return null;
  const { refreshGlyph } = await import(pathToFileURL(path.join(REPO_ROOT, 'hatchd/src/glyph.mjs')).href);
  // The default icon style: an empty root has no home/ui.json (only the preview uses it).
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-icons-'));
  try {
    const result = await refreshGlyph(appDir, root, 'lens'); // Hatch's own apps are lenses
    const hatch = path.join(appDir, '.hatch');
    for (const f of fs.existsSync(hatch) ? fs.readdirSync(hatch) : []) if (!KEEP.has(f)) fs.rmSync(path.join(hatch, f), { force: true });
    if (fs.existsSync(hatch)) fs.renameSync(hatch, path.join(appDir, ASSET_HATCH));
    return result;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = { shipIcon, ASSET_HATCH };
