// "open gym" in the Hatch bar opens the app at once, with no Claude turn (SPEC 3.2).
//
// The rule: the words are "open|launch|start|go to|show me" + an optional "the" or "my"
// + a name + an optional "app", and the name confidently names one app:
//   1. exactly one app whose name (or Hatch app id) is the name, case ignored
//      (when a Hatch app and an Android app share it, the Hatch app);
//   2. else exactly one app whose name starts with it (3 letters or more);
//   3. else exactly one app whose name contains it (3 letters or more).
// Anything else goes to the agent unchanged. A name that starts with "a", "an" or "some"
// ("start a pomodoro", "show me some ideas") asks for something new, not an app: never an open.

export type OpenTarget = { kind: 'hatch'; id: string; label: string } | { kind: 'android'; key: string; package: string; activity: string; user: number; label: string };

const OPEN_RE = /^(open|launch|start|go to|show me)\s+(?:(?:the|my)\s+)?(.+?)(\s+app)?[.!?]*$/i;

/** The app name in "open the gym app", or null when the words are not an open. */
export function openName(text: string): string | null {
  const m = OPEN_RE.exec(text.trim().replace(/\s+/g, ' '));
  if (!m) return null;
  const name = m[2].replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!name || /^(a|an|some)\b/i.test(name)) return null;
  return name;
}

const lower = (s: string) => s.trim().toLocaleLowerCase();

/** The one app the name confidently names, or null (then the agent decides). */
export function pickApp(name: string, apps: OpenTarget[]): OpenTarget | null {
  const q = lower(name);
  if (!q) return null;
  const exact = apps.filter((a) => lower(a.label) === q || (a.kind === 'hatch' && a.id === q));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const hatch = exact.filter((a) => a.kind === 'hatch');
    return hatch.length === 1 ? hatch[0] : null;
  }
  if (q.length < 3) return null;
  const starts = apps.filter((a) => lower(a.label).startsWith(q));
  if (starts.length) return starts.length === 1 ? starts[0] : null;
  const has = apps.filter((a) => lower(a.label).includes(q));
  return has.length === 1 ? has[0] : null;
}

/** The app "open ..." names, or null. `list` is only called when the words are an open. */
export async function openTarget(text: string, list: () => Promise<OpenTarget[]>): Promise<OpenTarget | null> {
  const name = openName(text);
  if (!name) return null;
  const apps = await list().catch(() => [] as OpenTarget[]);
  return pickApp(name, apps);
}
