// Hatch's self-update (SPEC 10): the rules shared with UpdatePolicy.kt, the
// rescue screen's version row, and CI's version.json.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decide, foregroundCheckDue, isNewer, mayDownload, parseVersion, updateRow, type UpdateStatus } from '../../rescue/update';
// @ts-expect-error plain .mjs script, no types
import { sha256File, versionJson } from '../../../../scripts/release/version-json.mjs';

const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../modules/hatch-engine/selfUpdate.vectors.json'), 'utf8'));

test('isNewer: only a higher versionCode', () => {
  for (const v of vectors.isNewer) expect(isNewer(v.available, v.installed)).toBe(v.want);
});

test('decide: a running change always waits; screen off is enough; Update now skips the screen', () => {
  for (const v of vectors.decide) expect([v, decide(v.busy, v.screenOn, v.manual)]).toEqual([v, v.want]);
});

test('foreground check at most once an hour', () => {
  for (const v of vectors.foregroundCheckDue) expect([v, foregroundCheckDue(v.lastCheckAt, v.now)]).toEqual([v, v.want]);
});

test('automatic downloads wait for an unmetered network', () => {
  for (const v of vectors.mayDownload) expect(mayDownload(v.metered, v.manual)).toBe(v.want);
});

test('version.json is checked before use', () => {
  for (const v of vectors.parse) {
    const got = parseVersion(v.text);
    if (v.want === null) expect([v.text, got]).toEqual([v.text, null]);
    else expect(got).toMatchObject(v.want);
  }
});

test("CI's version.json parses, with the APK's real sha256 and size", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-vj-'));
  const apk = path.join(dir, 'hatch.apk');
  fs.writeFileSync(apk, Buffer.alloc(300000, 7));
  const sha = await sha256File(apk);
  const info = versionJson({ versionCode: '212', versionName: '0.1.0', commit: 'aeeae9d0', apk: 'hatch.apk', sha256: sha, size: fs.statSync(apk).size, builtAt: '2026-12-07T00:00:00Z' });
  expect(parseVersion(JSON.stringify(info))).toEqual({ versionCode: 212, versionName: '0.1.0', commit: 'aeeae9d0', apk: 'hatch.apk', sha256: sha, size: 300000, builtAt: '2026-12-07T00:00:00Z' });
  expect(() => versionJson({ ...info, apk: '../x.apk' })).toThrow();
  expect(() => versionJson({ ...info, versionCode: 'x' })).toThrow();
  fs.rmSync(dir, { recursive: true, force: true });
});

const st = (s: Partial<UpdateStatus>): UpdateStatus => ({ installed: 207, available: null, state: 'idle', ...s });

test('rescue row: up to date, an update out, waiting, permission', () => {
  expect(updateRow(st({}))).toEqual({ title: 'Hatch version 207', line: 'Up to date.', action: 'check', actionLabel: 'Check for an update' });
  // An older or equal "available" is not an update.
  expect(updateRow(st({ available: 207 })).line).toBe('Up to date.');
  expect(updateRow(st({ available: 210 }))).toMatchObject({ line: 'Version 210 is out.', action: 'update', actionLabel: 'Update to 210' });
  expect(updateRow(st({ available: 210, state: 'waiting-for-idle' }))).toMatchObject({ line: 'Version 210 is ready. It installs when Claude is done and your screen is off.', action: 'update' });
  expect(updateRow(st({ available: 210, state: 'ready', needsTap: true })).line).toBe('Version 210 is ready. Tap the notification to install it.');
  expect(updateRow(st({ available: 210, state: 'needs-permission' }))).toMatchObject({ action: 'allow', actionLabel: 'Allow' });
  expect(updateRow(st({ available: 210, state: 'downloading', progress: 0.426 })).line).toBe('Getting version 210… 43%');
  expect(updateRow(st({ available: 210, state: 'installing' }))).toMatchObject({ action: null });
  expect(updateRow(st({ state: 'checking' }))).toMatchObject({ action: null });
  expect(updateRow(st({ state: 'error' }))).toMatchObject({ line: "Couldn't check for an update. Try again later.", action: 'check' });
  expect(updateRow(st({ available: 210, state: 'error' }))).toMatchObject({ line: "The update didn't work. Try again.", action: 'update' });
});
