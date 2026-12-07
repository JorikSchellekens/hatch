#!/usr/bin/env node
// version.json for the rolling "latest" release (SPEC 10, self-update). CI
// uploads it next to hatch.apk; the phone's updater (SelfUpdate.kt) reads it,
// downloads the APK it names and checks the sha256 before anything else.
//
//   node scripts/release/version-json.mjs <apk> <versionCode> <versionName> <commit> > version.json
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The file's sha256 as lowercase hex, streamed (the APK is well over 100 MB). */
export async function sha256File(file) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

export function versionJson({ versionCode, versionName, commit, apk, sha256, size, builtAt }) {
  const code = Number(versionCode);
  if (!Number.isInteger(code) || code <= 0) throw new Error(`bad versionCode: ${versionCode}`);
  if (!/^[A-Za-z0-9._-]+\.apk$/.test(apk)) throw new Error(`bad APK file name: ${apk}`);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`bad sha256: ${sha256}`);
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new Error(`bad commit: ${commit}`);
  if (!Number.isInteger(size) || size <= 0) throw new Error(`bad size: ${size}`);
  return { versionCode: code, versionName: String(versionName), commit, apk, sha256, size, builtAt };
}

async function main([apkPath, versionCode, versionName, commit]) {
  if (!apkPath || !versionCode || !versionName || !commit) {
    console.error('usage: version-json.mjs <apk> <versionCode> <versionName> <commit>');
    process.exit(2);
  }
  const info = versionJson({
    versionCode,
    versionName,
    commit,
    apk: path.basename(apkPath),
    sha256: await sha256File(apkPath),
    size: fs.statSync(apkPath).size,
    builtAt: new Date().toISOString(),
  });
  process.stdout.write(JSON.stringify(info, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
