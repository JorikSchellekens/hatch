// What the built-in app update (hatchd/src/defaults.mjs) would do to an app
// folder copied off a phone, against this checkout's version. Read only.
//   adb pull /sdcard/Hatch/apps/home /tmp/phone-home
//   node scripts/default-update-dryrun.mjs /tmp/phone-home [home]
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planUpdate } from '../hatchd/src/defaults.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { appVersion } = createRequire(import.meta.url)('../app/plugins/shippedVersions.js');
const dir = process.argv[2];
const id = process.argv[3] || path.basename(dir);
if (!dir) {
  console.error('usage: node scripts/default-update-dryrun.mjs <app folder> [id]');
  process.exit(2);
}
const rel = ['apps-default', 'examples'].map((d) => `${d}/${id}`).find((r) => {
  try {
    return appVersion(path.join(repo, r), null, null) && true;
  } catch {
    return false;
  }
});
if (!rel) {
  console.error(`${id} is not a built-in app in this checkout`);
  process.exit(2);
}
const v = appVersion(path.join(repo, rel), repo, rel);
const plan = planUpdate(dir, v);
console.log(JSON.stringify({ id, version: v.version, ...plan }, null, 2));
