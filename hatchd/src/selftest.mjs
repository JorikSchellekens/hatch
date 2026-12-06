// Self-test (SPEC 4.4): asks the phone to render an app off screen, tap its
// main controls and take pictures (native SelfTest.kt). hatchd sends
// {type:"selfTest", testId, appId, dir, taps, timeoutMs} to one client that
// offered caps.selfTest in its hello, and waits for
// {type:"selfTestResult", testId, report}.
//
// report: {ok, shots:[{file, what}], taps:[{label, kind, source}],
//          errors:[{error, afterTap, blocked?, opening?}], error?, skipped?}
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as apps from './apps.mjs';
import { config } from './config.mjs';

export class SelfTester {
  /** `pick()` returns a send function for a client that can run tests, or null. */
  constructor(pick) {
    this.pick = pick;
    this.waits = new Map();
  }

  available() {
    return !!this.pick();
  }

  /** Resolves the report, or null when no client can test or it timed out. Never rejects. */
  run(appId, { taps = 6, tag = 'check', timeoutMs = 60000 } = {}) {
    const send = this.pick();
    if (!send) {
      appLog(appId, `test run (${tag}): no Hatch window can run it`);
      return Promise.resolve(null);
    }
    const testId = crypto.randomUUID();
    const dir = path.join(apps.appDir(appId), '.hatch', 'selftest', tag);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waits.delete(testId);
        appLog(appId, `test run (${tag}): no answer from the phone in ${Math.round((timeoutMs + 10000) / 1000)} s`);
        resolve(null);
      }, timeoutMs + 10000);
      this.waits.set(testId, (report) => {
        clearTimeout(timer);
        this.waits.delete(testId);
        const r = report && typeof report === 'object' ? report : null;
        const shots = (r?.shots || []).filter((x) => x.file).length;
        appLog(
          appId,
          `test run (${tag}): ${!r ? 'empty report' : r.skipped ? `skipped (${r.skipped})` : `${shots} pictures, ${(r.taps || []).length} taps, ${realErrors(r).length} errors`}` +
            `${r?.error ? `; ${String(r.error).slice(0, 200)}` : ''}` +
            `${(r?.shots || []).filter((x) => !x.file).length ? `; missing pictures: ${(r.shots || []).filter((x) => !x.file).map((x) => x.error || 'no frame').join(', ')}` : ''}`
        );
        resolve(r);
      });
      try {
        send({ type: 'selfTest', testId, appId, dir, taps, timeoutMs });
      } catch {
        clearTimeout(timer);
        this.waits.delete(testId);
        resolve(null);
      }
    });
  }

  result({ testId, report }) {
    this.waits.get(testId)?.(report);
  }
}

/**
 * Pictures for the visual history: the after-test's opening picture as the
 * commit's snap, the before-test's as its "before", and the after-test's
 * element rectangles so the card can zoom to the changed part.
 */
export function keepPictures(appId, commit, before, after) {
  const snaps = path.join(apps.appDir(appId), '.hatch', 'snaps');
  const first = (r) => r?.shots?.find((s) => s.file && fs.existsSync(s.file))?.file ?? null;
  try {
    fs.mkdirSync(snaps, { recursive: true });
    const a = first(after);
    const b = first(before);
    if (a) fs.copyFileSync(a, path.join(snaps, `${commit}.jpg`));
    else appLog(appId, `history picture for ${commit}: the test run took no picture`);
    if (b) fs.copyFileSync(b, path.join(snaps, `${commit}.before.jpg`));
    if (after?.tags && after.width && after.density) {
      const d = after.density;
      fs.writeFileSync(path.join(snaps, `${commit}.json`), JSON.stringify({ w: after.width / d, h: after.height / d, tags: after.tags }));
    }
  } catch (e) {
    // Pictures are a nicety; the change itself has landed.
    appLog(appId, `history picture for ${commit} not kept: ${e?.message || e}`);
  }
}

/** One line in the app's log (/sdcard/Hatch/logs/<id>.log), next to the phone's own lines. */
export function appLog(appId, line) {
  try {
    fs.mkdirSync(config.logs, { recursive: true });
    fs.appendFileSync(path.join(config.logs, `${appId}.log`), `${new Date().toISOString()} [hatchd] ${line}\n`);
  } catch {}
}

/** What the phone's test run says when it leaves a call out (app/src/runtime/testRun.ts TEST_RUN_BLOCKED). */
export const TEST_RUN_BLOCKED = 'Not used in a test run';

/**
 * A call the test run leaves out on purpose, not a fault in the app. Older
 * APKs did not mark errors while opening as blocked (owner's home, build 101:
 * "Not used in a test run: launcher.on" threw the change away), so the text
 * counts too.
 */
export function isBlocked(e) {
  if (e?.blocked) return true;
  const text = String(e?.error ?? '');
  return text.startsWith(TEST_RUN_BLOCKED) || text.includes(`Error: ${TEST_RUN_BLOCKED}`);
}

/** Errors that are the app's own (not calls a test run blocks on purpose). */
export function realErrors(report) {
  return (report?.errors || []).filter((e) => !isBlocked(e));
}

/** Calls the test run left out, e.g. ["launcher.on"], for the note to Claude. */
export function leftOut(report) {
  const out = new Set();
  for (const e of report?.errors || []) {
    if (!isBlocked(e)) continue;
    const m = new RegExp(`${TEST_RUN_BLOCKED}: ([\\w.$-]+)`).exec(String(e.error ?? ''));
    out.add(m ? m[1] : 'a phone feature');
  }
  return [...out];
}

/** What Claude is told about a test run: pictures to look at, taps, errors. */
export function describeReport(report, title = 'Test run') {
  if (!report) return `${title}: not available (no phone window could run it).`;
  if (report.skipped) return `${title}: skipped (${report.skipped}).`;
  const lines = [`${title} (the app on a hidden screen, with a copy of its data; nothing it did was saved):`];
  const shots = (report.shots || []).filter((s) => s.file);
  if (shots.length) {
    lines.push('Pictures (read them with the Read tool):');
    for (const s of shots) lines.push(`- ${s.file}: ${s.what}`);
  }
  if (report.taps?.length) lines.push(`Tapped: ${report.taps.map((t) => `"${t.label}"${t.source ? ` (${t.source})` : ''}`).join(', ')}.`);
  const errs = realErrors(report);
  if (errs.length) {
    lines.push('Errors:');
    for (const e of errs.slice(0, 6)) {
      const when = e.opening ? 'while opening' : e.afterTap ? `after tapping "${report.taps?.[e.afterTap - 1]?.label ?? e.afterTap}"` : 'while opening';
      lines.push(`- ${when}: ${String(e.error).split('\n').slice(0, 4).join(' | ')}`);
    }
  } else lines.push('No errors.');
  const skipped = leftOut(report);
  if (skipped.length) {
    lines.push(
      `Left out by the test run (not errors, the app is fine to use them; do not change code because of them): ${skipped.slice(0, 8).join(', ')}.` +
        (report.errors.some((e) => isBlocked(e) && e.opening) ? ' The app could not open past one of them, so the pictures may not show the change.' : '')
    );
  }
  if (report.error) lines.push(`Note: ${report.error}`);
  return lines.join('\n');
}
