// Self-test (SPEC 4.4): asks the phone to render an app off screen, tap its
// main controls and take pictures (native SelfTest.kt). hatchd sends
// {type:"selfTest", testId, appId, dir, taps, timeoutMs} to one client that
// offered caps.selfTest in its hello, and waits for
// {type:"selfTestResult", testId, report}.
//
// report: {ok, shots:[{file, what}], taps:[{label, kind, source}],
//          errors:[{error, afterTap, blocked?, opening?}], error?, skipped?}
import crypto from 'node:crypto';
import path from 'node:path';
import * as apps from './apps.mjs';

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
    if (!send) return Promise.resolve(null);
    const testId = crypto.randomUUID();
    const dir = path.join(apps.appDir(appId), '.hatch', 'selftest', tag);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waits.delete(testId);
        resolve(null);
      }, timeoutMs + 10000);
      this.waits.set(testId, (report) => {
        clearTimeout(timer);
        this.waits.delete(testId);
        resolve(report && typeof report === 'object' ? report : null);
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

/** Errors that are the app's own (not calls a test run blocks on purpose). */
export function realErrors(report) {
  return (report?.errors || []).filter((e) => !e.blocked);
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
  if (report.error) lines.push(`Note: ${report.error}`);
  return lines.join('\n');
}
