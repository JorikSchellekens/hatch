// Overnight improvements (SPEC 4.4): one app per night, one focused change,
// landed as a normal history entry with Undo, marked "Overnight".
//
// Started by the phone's NightlyWorker (WorkManager: charging, unmetered,
// idle, 02:00 to 06:00) with {type:"nightly"}; hatchd answers {type:"nightlyDone"}
// with one result line per app for the morning notification.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as apps from './apps.mjs';
import * as usage from './usage.mjs';
import { describeReport } from './selftest.mjs';

const DAY = 24 * 60 * 60 * 1000;
/** An app improved more recently than this is left alone. */
export const REST_DAYS = 3;
/** Usage window for picking the app. */
export const PICK_DAYS = 7;

/**
 * Tonight's app: the most used (sessions, then time) in the last PICK_DAYS
 * days, switched on, not improved in the last REST_DAYS days. Home and apps
 * with no use are never picked. Returns {appId, why} or {skipped}.
 */
export function pickApp(now = Date.now()) {
  const candidates = apps
    .listApps()
    .map((a) => ({ ...a, ...usage.usageStats(a.appId, PICK_DAYS, now), settings: usage.appSettings(a.appId) }))
    .filter((a) => a.appId !== 'home' && a.sessions > 0);
  if (!candidates.length) return { skipped: 'no app was used this week' };
  const allowed = candidates.filter((a) => a.settings.enabled);
  if (!allowed.length) return { skipped: 'every used app is switched off' };
  const rested = allowed.filter((a) => now - a.settings.lastImproved >= REST_DAYS * DAY);
  if (!rested.length) return { skipped: 'every used app was improved in the last 3 days' };
  rested.sort((a, b) => b.sessions - a.sessions || b.ms - a.ms);
  return { appId: rested[0].appId, name: rested[0].name };
}

export function improvePrompt({ name, digest, before }) {
  return [
    `This is an overnight improvement pass for ${name}. The person is asleep; nobody can answer questions.`,
    '',
    `How the person used ${name} in the last ${PICK_DAYS} days (recorded on their phone):`,
    ...(digest.length ? digest.map((l) => `- ${l}`) : ['- Nothing recorded.']),
    '',
    describeReport(before, 'A test run of the app as it is now'),
    '',
    'Read NOTES.md and the code. Think about what the person is trying to do with this app, judging by how they use it; ' +
      'the numbers are clues to intent, not targets. Then make ONE focused improvement that would help them most: ' +
      'faster, clearer, easier to use, or a small feature they clearly want. If the test run found errors, fix those first.',
    '',
    'Rules:',
    '- One change only, small enough to describe in a few words.',
    "- Never delete or reset the person's data. Do not change how stored data is shaped: keep every useShared and useStore key and the shape of its values, and do not rename, move or delete files the app writes.",
    '- Keep everything that works today working.',
    '- Add one line to NOTES.md about what you changed and why.',
    '',
    'End your reply with exactly one line like this:',
    'SUMMARY: <what changed, under 6 words>: <why, from how they use it, under 10 words>',
    'For example: SUMMARY: Bigger add button: you tap it 40 times a week',
  ].join('\n');
}

/**
 * Pictures for the visual history: the after-test's opening picture as the
 * commit's snap, the before-test's as its "before", and the after-test's
 * element rectangles so the card can zoom to the changed part.
 */
function keepPictures(appId, commit, before, after) {
  const snaps = path.join(apps.appDir(appId), '.hatch', 'snaps');
  const first = (r) => r?.shots?.find((s) => s.file && fs.existsSync(s.file))?.file ?? null;
  try {
    fs.mkdirSync(snaps, { recursive: true });
    const a = first(after);
    const b = first(before);
    if (a) fs.copyFileSync(a, path.join(snaps, `${commit}.jpg`));
    if (b) fs.copyFileSync(b, path.join(snaps, `${commit}.before.jpg`));
    if (after?.tags && after.width && after.density) {
      const d = after.density;
      fs.writeFileSync(path.join(snaps, `${commit}.json`), JSON.stringify({ w: after.width / d, h: after.height / d, tags: after.tags }));
    }
  } catch {
    // Pictures are a nicety; the change itself has landed.
  }
}

/**
 * One night's pass. `force` (the adb trigger) ignores the global switch; `appId`
 * picks the app directly (tests). Resolves {results: [{appId, name, commit, line}], skipped?}.
 */
export async function runNightly(engine, { force = false, appId = null, now = Date.now() } = {}) {
  const g = usage.globalSettings();
  if (!g.nightly && !force) return { results: [], skipped: 'switched off' };
  if (!g.autoApply) return { results: [], skipped: 'autoApply is off and "propose, then approve" is not built yet' };
  if (Date.now() < engine.limitedUntil) return { results: [], skipped: 'usage limit' };
  const pick = appId ? { appId, name: apps.readManifest(appId)?.name ?? appId } : pickApp(now);
  if (pick.skipped) return { results: [], skipped: pick.skipped };
  const { appId: id, name } = pick;

  const before = engine.tester.available() ? await engine.tester.run(id, { taps: 6, tag: 'before' }) : null;
  const requestId = `night-${crypto.randomUUID()}`;
  const r = await engine.improve({
    appId: id,
    requestId,
    text: 'Overnight',
    claudeText: improvePrompt({ name, digest: usage.digest(id, { days: PICK_DAYS, now }), before }),
  });
  usage.setAppSettings(id, { lastTried: Date.now() });
  if (r.needs === 'limit') return { results: [], skipped: 'usage limit' };
  if (!r.commit) return { results: [{ appId: id, name, commit: null, line: null, error: String(r.error || 'no change').slice(0, 300) }] };
  usage.setAppSettings(id, { lastImproved: Date.now() });
  keepPictures(id, r.commit, before, r.afterTest);
  const line = r.summary?.why ? `${r.summary.what}: ${r.summary.why}` : r.summary?.what ?? 'A small improvement';
  return { results: [{ appId: id, name, commit: r.commit, line }] };
}

