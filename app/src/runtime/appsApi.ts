// `hatch.apps` (owner 2026-12-07): one app uses another of the person's apps
// without opening it. The home screen's "log a puff" button runs the vaping
// app's `logPuff` action exactly as the Hatch bar does (SPEC 6.8), in this
// React instance, headless. To show that app's data, read its records with
// useList('glasses', {app: 'water'}) (home may read the owner's own apps'
// records without asking).
//
// The fixed grant rules (SPEC 13) hold here:
//   - an app from someone else may not run other apps' actions (it is locked);
//   - an app from someone else never has its actions run (its code must not
//     run in a trusted instance): the action runner refuses it too.
// Pure apart from the registered runner, so bun tests can run it.

export type AppActionResult =
  | { ok: true; text: string; undo: (() => Promise<void>) | null }
  | { ok: false; error: 'received' | 'missing' | 'timeout' | 'failed' | 'notAllowed'; detail?: string };

export type HatchApps = {
  action(appId: string, action: string, params?: Record<string, unknown>): Promise<AppActionResult>;
};

type Outcome =
  | { ok: true; text: string; undo: (() => void | Promise<void>) | null }
  | { ok: false; error: 'received' | 'missing' | 'timeout' | 'failed'; detail?: string };

export type AppsDeps = {
  /** The headless action runner of this instance (actionHost.ts registers it). */
  run(appId: string, action: string, params: Record<string, unknown>): Promise<Outcome>;
  /** True for an app from someone else (Hatch's private received list); unsure means true. */
  isReceived(appId: string): boolean;
};

let registered: AppsDeps | null = null;

/** actionHost.ts: where hatch.apps runs actions in this instance. */
export function setAppsDeps(d: AppsDeps | null) {
  registered = d;
}

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const ACTION_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function createApps(callerId: string, deps?: AppsDeps): HatchApps {
  return {
    action: async (appId, action, params = {}) => {
      const d = deps ?? registered;
      if (!d) return { ok: false, error: 'failed', detail: 'Running other apps is not available here' };
      if (!ID_RE.test(String(appId)) || !ACTION_RE.test(String(action))) return { ok: false, error: 'missing' };
      // A locked app from someone else may not reach into the owner's apps.
      if (d.isReceived(callerId)) return { ok: false, error: 'notAllowed' };
      if (d.isReceived(appId)) return { ok: false, error: 'received' };
      const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
      const r = await d.run(appId, action, p);
      if (!r.ok) return { ok: false, error: r.error, ...(r.detail ? { detail: r.detail } : {}) };
      const undo = r.undo;
      return { ok: true, text: r.text, undo: undo ? async () => void (await undo()) : null };
    },
  };
}
