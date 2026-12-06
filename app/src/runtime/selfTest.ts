// Self-test (SPEC 4.4): the host side of a test run. Native (SelfTest.kt)
// shows the app on a private virtual display as a surface with
// initialProps {appId, selfTest: "1"}; MiniAppHost then runs it under
// "<appId>.selftest" with scratch data and side effects off, and reports here:
//   - ready: after the build settles, with the elements a test may tap;
//   - event: any error after that (a tap that throws).
// Native taps an element, waits, takes a picture and asks for a reset
// (onSelfTest {action:"reset"}), which remounts the app from fresh data.
import { compactTags } from '../bar/snaps';
import type { SnapTag } from '../bar/historyFocus';
import HatchRuntime from '../../../modules/hatch-runtime';
import { measureTags, type TagRect } from '../../../packages/kit/src/registry';
import { BLOCKED_FOR_RECEIVED, GATED_MODULES } from './gates';
import { isTestRunBlocked } from './testRun';

export const SELFTEST_SUFFIX = '.selftest';
export const selfTestId = (appId: string) => `${appId}${SELFTEST_SUFFIX}`;

/** Libraries a test run must not use: they reach outside the app or write data of their own. */
export const SELFTEST_DENIED = new Set<string>([
  ...BLOCKED_FOR_RECEIVED,
  ...Object.keys(GATED_MODULES),
  'expo-notifications',
  'expo-sms',
  'expo-mail-composer',
  'expo-sharing',
  'expo-web-browser',
  'expo-print',
  'expo-image-picker',
  'expo-document-picker',
  'expo-local-authentication',
  'expo-secure-store',
  'expo-sqlite',
]);

export type SelfTestTarget = { x: number; y: number; w: number; h: number; label: string; kind: string; source: string | null };

const TAPPABLE = new Set(['button', 'switch', 'icon', 'card', 'row', 'circle']);

/** A readable name for an element: its title or label, else what it is. */
export function labelOf(t: Pick<TagRect, 'props' | 'component' | 'kind'>): string {
  const p = t.props || {};
  for (const k of ['title', 'label', 'accessibilityLabel', 'text', 'placeholder', 'name', 'icon']) {
    const v = p[k];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 40);
  }
  return `${t.component} (${t.kind})`;
}

function sourceOf(t: TagRect): string | null {
  const s = t.source;
  if (!s?.fileName) return null;
  return `${String(s.fileName).split('/').pop()}:${s.lineNumber ?? 0}:${s.columnNumber ?? 0}`;
}

/** The elements a test run taps, top to bottom, at most `max`. */
export async function tapTargets(testId: string, max = 12): Promise<SelfTestTarget[]> {
  let rects: TagRect[] = [];
  try {
    rects = await measureTags(testId);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  return rects
    .filter((r) => TAPPABLE.has(r.kind) && r.width >= 8 && r.height >= 8)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .filter((r) => (seen.has(r.hatchId) ? false : (seen.add(r.hatchId), true)))
    .slice(0, max)
    .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height, label: labelOf(r), kind: r.kind, source: sourceOf(r) }));
}

const errorText = (e: unknown) => String((e as Error)?.stack || e).slice(0, 1500);

export function isBlockedInTest(e: unknown) {
  return isTestRunBlocked(e);
}

export async function reportReady(testId: string, ok: boolean, error?: unknown) {
  const targets = ok ? await tapTargets(testId) : [];
  // Every element with its source, for the visual history's zoom (SPEC 4.4).
  let tags: SnapTag[] = [];
  try {
    if (ok) tags = compactTags(await measureTags(testId));
  } catch {}
  try {
    HatchRuntime.selfTestReady(testId, JSON.stringify({ ok, error: error ? errorText(error) : undefined, blocked: error ? isBlockedInTest(error) : undefined, targets, tags }));
  } catch {}
}

export function reportEvent(testId: string, error: unknown) {
  try {
    HatchRuntime.selfTestEvent(testId, JSON.stringify({ error: errorText(error), blocked: isBlockedInTest(error) }));
  } catch {}
}
