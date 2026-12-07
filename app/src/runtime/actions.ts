// Runs a mini-app's action without opening it (SPEC 6.8): the Hatch bar's
// "add a glass", and hatchd's runAction (automations). The app's bundle is
// evaluated in this React instance without mounting anything (cached per
// build), and `export const actions[id](params)` is called with a time limit.
//
// A result is a string ("6 glasses today") or {text, undo}. Undo closures are
// kept here for the bar's 10 s Undo.

export type ActionOutcome =
  | { ok: true; text: string; undo: (() => void | Promise<void>) | null; ms: number }
  | { ok: false; error: 'received' | 'missing' | 'timeout' | 'failed'; detail?: string; ms: number };

export type RunnerDeps = {
  readBundle(appId: string): Promise<string>;
  evaluate(appId: string, code: string): { exports: any };
  /** True for an app from someone else (Hatch's private received list). */
  isReceived(appId: string): boolean;
  log?(appId: string, line: string): void;
};

export const ACTION_TIME_LIMIT_MS = 5000;
const MAX_TEXT = 80;

/** A result as the bar shows it. */
export function normalizeResult(r: unknown): { text: string; undo: (() => void | Promise<void>) | null } {
  if (typeof r === 'string') return { text: clip(r), undo: null };
  if (typeof r === 'number') return { text: String(r), undo: null };
  if (r && typeof r === 'object') {
    const o = r as { text?: unknown; undo?: unknown };
    return {
      text: typeof o.text === 'string' ? clip(o.text) : '',
      undo: typeof o.undo === 'function' ? (o.undo as () => void | Promise<void>) : null,
    };
  }
  return { text: '', undo: null };
}

const clip = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > MAX_TEXT ? `${one.slice(0, MAX_TEXT - 1)}…` : one;
};

/** The second argument of an action: who asked. */
export type ActionContext = { via: 'bar' | 'rule' | 'app'; rule?: string; event?: Record<string, string> };

export function createActionRunner(deps: RunnerDeps, limitMs = ACTION_TIME_LIMIT_MS) {
  // appId -> the bundle text it was evaluated from, and its exports.
  const cache = new Map<string, { code: string; exports: any }>();

  async function exportsOf(appId: string) {
    const code = await deps.readBundle(appId);
    const have = cache.get(appId);
    if (have && have.code === code) return have.exports;
    const { exports } = deps.evaluate(appId, code);
    cache.set(appId, { code, exports });
    return exports;
  }

  /**
   * `context`: why it runs, for an action a rule started (SPEC 6.9): the
   * rule's key and the event's values ({title, text, n, ...}). The action gets
   * it as its second argument; from the bar it is {via: "bar"}.
   */
  async function run(appId: string, actionId: string, params: Record<string, unknown> = {}, context: ActionContext = { via: 'bar' }): Promise<ActionOutcome> {
    const t0 = Date.now();
    const ms = () => Date.now() - t0;
    // Checked here too, not only in hatchd: a received app's code must never run in this instance.
    if (deps.isReceived(appId)) return { ok: false, error: 'received', ms: ms() };
    let fn: unknown;
    try {
      const exp = await exportsOf(appId);
      fn = exp?.actions?.[actionId];
    } catch (e) {
      deps.log?.(appId, `action ${actionId}: could not load the app: ${String((e as Error)?.message ?? e)}`);
      return { ok: false, error: 'failed', detail: String((e as Error)?.message ?? e), ms: ms() };
    }
    if (typeof fn !== 'function') return { ok: false, error: 'missing', ms: ms() };
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => (fn as (p: Record<string, unknown>, c: ActionContext) => unknown)(params, context)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new TimeoutError()), limitMs);
        }),
      ]);
      const r = normalizeResult(result);
      return { ok: true, ...r, ms: ms() };
    } catch (e) {
      const timeout = e instanceof TimeoutError;
      deps.log?.(appId, `action ${actionId} ${timeout ? `took longer than ${limitMs} ms` : `failed: ${String((e as Error)?.stack ?? e)}`}`);
      return { ok: false, error: timeout ? 'timeout' : 'failed', detail: timeout ? undefined : String((e as Error)?.message ?? e), ms: ms() };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { run, forget: (appId: string) => cache.delete(appId) };
}

class TimeoutError extends Error {}
