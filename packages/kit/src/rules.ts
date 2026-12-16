// Rules (SPEC 6.9): hatch.automations, Tasker for every app. Rules run in
// Android with no screen (modules/hatch-engine Rules.kt); this is the JS face:
//  - an app's own rules from code (set), its live triggers while open (on,
//    useTrigger), events for other apps' rules (emit), what is true now (state);
//  - every app's rules, the run log and places, for the Automations app
//    (listAll, runs({all}), savePlace): "auto:manage", asked once.
// Rules in rules.json (written by Claude) are the other way in; both end up in
// the same engine and the same list.
import React from 'react';
import { requireOptionalNativeModule } from 'expo';
import { validateRules, whenLine } from '../../../hatchd/src/rules/core.mjs';
import { scratchSource, useAppId } from './app';

export type RuleTrigger = { type: string; [k: string]: unknown };
export type RuleState = { type: string; [k: string]: unknown };
export type RuleStep = { type: string; [k: string]: unknown };
export type Rule = { id: string; name: string; when: RuleTrigger; if?: RuleState[]; do: RuleStep[]; on?: boolean; cooldown?: number };

/** A rule as the engine has it: key "<app>/<id>" (rules.json) or "<app>/~<id>" (set from code). */
export type RuleInfo = Rule & {
  key: string;
  app: string;
  appName: string;
  source: 'code' | 'runtime';
  /** On, after the switch in Automations and the bar. */
  on: boolean;
  /** Permissions it still needs (askPending asks). */
  missing: string[];
  /** Android settings it needs that the phone does not allow (openSettings shows each). */
  access: RuleNeed[];
  /** Next time it runs (time-like triggers), ms. */
  next?: number;
  /** When it runs, in a few words: "every day at 21:00". */
  whenText: string;
};

/** One line of the run log. */
export type RuleRun = {
  t: number;
  key: string;
  app: string;
  name?: string;
  /** What started it: the trigger type, "manual", "button", "switch". */
  why?: string;
  ok?: boolean;
  /** Why it did not run: "state", "cooldown", "needs permission", "missed", ... */
  skipped?: string;
  state?: string;
  needs?: string[];
  switched?: 'on' | 'off';
  steps?: { type: string; ok: boolean; error?: string; route?: string }[];
  error?: string;
  ms?: number;
};

/** What is true now. `places` only with the places permission. */
export type PhoneState = {
  charging: boolean;
  battery: number | null;
  wifi: string | null;
  bluetooth: string[];
  headphones: boolean;
  screen: boolean;
  dnd: boolean;
  places?: string[];
  time: string;
};

/** Android settings rules may need; openSettings shows the owner the switch. */
export type RuleNeed = 'notifications' | 'notificationAccess' | 'usageAccess' | 'backgroundLocation' | 'location' | 'exactAlarm' | 'dndAccess' | 'calendar' | 'bluetooth' | 'photos' | 'phone';

export type HatchAutomations = {
  /** Replaces this app's rules from code (not those in rules.json). Throws with the problems if one is invalid. */
  set(rules: Rule[]): Promise<void>;
  /** This app's rules, from rules.json and from set. */
  list(): Promise<RuleInfo[]>;
  /** Every app's rules (asks for "auto:manage" once). */
  listAll(): Promise<RuleInfo[]>;
  setEnabled(key: string, on: boolean): Promise<void>;
  /** Runs it now (its "if" states still apply). */
  runNow(key: string): Promise<void>;
  /** The run log, newest last: one rule, this app's, or every app's with all. */
  runs(opts?: { key?: string; all?: boolean; limit?: number }): Promise<RuleRun[]>;
  /** Called after each run (any app's, while this app is open). */
  onRun(fn: (run: RuleRun) => void): () => void;
  /** A live trigger while this app is open (events, not times). Returns an unsubscribe function. */
  on(trigger: RuleTrigger, fn: (event: Record<string, string>) => void): () => void;
  /** An event rules can start on: {type: "event", name, app}. */
  emit(name: string, data?: Record<string, string | number | boolean>): void;
  state(): Promise<PhoneState>;
  /** Saved place names (for place triggers). */
  places(): Promise<string[]>;
  /** Saved places with where they are (auto:manage). */
  placesFull(): Promise<{ name: string; lat: number; lon: number; radius: number }[]>;
  savePlace(name: string, where: { lat: number; lon: number; radius?: number }): Promise<void>;
  removePlace(name: string): Promise<void>;
  /** Asks now for what this app's rules (or one rule) need. Resolves what is still missing. */
  askPending(key?: string): Promise<string[]>;
  /** Android settings the rules on the phone need and Hatch does not have. */
  needs(): RuleNeed[];
  /** True when the phone allows one of those settings now. */
  has(need: RuleNeed): boolean;
  /** Shows the owner the Android switch or prompt for one need. */
  openSettings(need: RuleNeed): boolean;
  /** "every day at 21:00" for a trigger. */
  describe(trigger: RuleTrigger): string;
};

type NativeRules = {
  set(app: string, json: string): Promise<void>;
  list(app: string, all: boolean): Promise<string>;
  setEnabled(app: string, key: string, on: boolean): Promise<void>;
  runNow(app: string, key: string): Promise<void>;
  runs(app: string, key: string | null, all: boolean, limit: number): Promise<string>;
  subscribe(app: string, json: string): Promise<number>;
  unsubscribe(id: number): void;
  emit(app: string, name: string, json: string | null): void;
  state(app: string): Promise<string>;
  places(): string;
  placesFull(app: string): Promise<string>;
  savePlace(app: string, name: string, lat: number, lon: number, radius: number): Promise<void>;
  removePlace(app: string, name: string): Promise<void>;
  askPending(app: string, key: string | null): Promise<string>;
  needs(): RuleNeed[];
  has(kind: string): boolean;
  openSettings(kind: string): boolean;
  addListener(event: 'onSignal', fn: (e: { id: number; app: string; json: string }) => void): { remove(): void };
  addListener(event: 'onRun', fn: (e: { json: string }) => void): { remove(): void };
  addListener(event: 'onChanged', fn: () => void): { remove(): void };
};

let native: NativeRules | null | undefined;
function rules(): NativeRules {
  if (native === undefined) native = requireOptionalNativeModule<NativeRules>('HatchRules');
  if (!native) throw new Error('Automations need the Hatch app on Android');
  return native;
}

// One native listener for every subscription in this React instance.
const handlers = new Map<number, (e: Record<string, string>) => void>();
let signalSub: { remove(): void } | null = null;
function listen() {
  if (signalSub) return;
  signalSub = rules().addListener('onSignal', (e) => {
    const fn = handlers.get(Number(e.id));
    if (!fn) return;
    let vars: Record<string, string> = {};
    try {
      vars = JSON.parse(e.json);
    } catch {}
    try {
      fn(vars);
    } catch {}
  });
}

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function infos(json: string): RuleInfo[] {
  const list = JSON.parse(json) as Omit<RuleInfo, 'whenText'>[];
  return list.map((r) => ({ ...r, whenText: whenLine(r.when, { today: today() }) }));
}

/**
 * hatch.automations for one app. `release` (the host's onRelease) drops the
 * app's live triggers when it closes or reloads.
 */
export function appRules(appId: string, opts?: { release?: (fn: () => void) => void }): HatchAutomations {
  const mine = new Set<number>();
  opts?.release?.(() => {
    for (const id of mine) {
      handlers.delete(id);
      try {
        rules().unsubscribe(id);
      } catch {}
    }
    mine.clear();
  });
  return {
    async set(list) {
      const v = validateRules({ rules: list }, { app: appId });
      if (v.errors.length) throw new Error(`Invalid automations:\n- ${v.errors.join('\n- ')}`);
      await rules().set(appId, JSON.stringify(v.rules));
    },
    list: async () => infos(await rules().list(appId, false)),
    listAll: async () => infos(await rules().list(appId, true)),
    setEnabled: (key, on) => rules().setEnabled(appId, key, on),
    runNow: (key) => rules().runNow(appId, key),
    runs: async (o) => JSON.parse(await rules().runs(appId, o?.key ?? null, !!o?.all, o?.limit ?? 50)) as RuleRun[],
    onRun(fn) {
      const sub = rules().addListener('onRun', (e) => {
        try {
          fn(JSON.parse(e.json) as RuleRun);
        } catch {}
      });
      return () => sub.remove();
    },
    on(trigger, fn) {
      listen();
      let id: number | null = null;
      let gone = false;
      rules()
        .subscribe(appId, JSON.stringify(trigger))
        .then(
          (n) => {
            if (gone) return rules().unsubscribe(n);
            id = n;
            mine.add(n);
            handlers.set(n, fn);
          },
          (e) => console.warn(`hatch.automations.on: ${String(e?.message ?? e)}`)
        );
      return () => {
        gone = true;
        if (id == null) return;
        handlers.delete(id);
        mine.delete(id);
        try {
          rules().unsubscribe(id);
        } catch {}
      };
    },
    emit: (name, data) => rules().emit(appId, name, data ? JSON.stringify(data) : null),
    state: async () => JSON.parse(await rules().state(appId)) as PhoneState,
    places: async () => JSON.parse(rules().places()) as string[],
    placesFull: async () => JSON.parse(await rules().placesFull(appId)),
    savePlace: (name, w) => rules().savePlace(appId, name, w.lat, w.lon, w.radius ?? 150),
    removePlace: (name) => rules().removePlace(appId, name),
    askPending: async (key) => JSON.parse(await rules().askPending(appId, key ?? null)) as string[],
    needs: () => rules().needs(),
    has: (need) => rules().has(need),
    openSettings: (need) => rules().openSettings(need),
    describe: (t) => whenLine(t, { today: today() }),
  };
}

/** Runs `fn` on a live trigger while the component is shown: useTrigger({type: "charging", on: true}, () => ...). */
export function useTrigger(trigger: RuleTrigger, fn: (event: Record<string, string>) => void) {
  const appId = useAppId();
  const ref = React.useRef(fn);
  ref.current = fn;
  const key = JSON.stringify(trigger);
  React.useEffect(() => {
    // A self-test copy (SPEC 4.4) never asks for grants or hears the real phone.
    if (scratchSource(appId)) return;
    return appRules(appId).on(JSON.parse(key) as RuleTrigger, (e) => ref.current(e));
  }, [appId, key]);
}

/** This app's rules (or every app's with all), kept fresh after runs and changes. */
export function useRules(opts?: { all?: boolean }): { rules: RuleInfo[]; ready: boolean; error: string | null; reload(): void } {
  const appId = useAppId();
  const all = !!opts?.all;
  const [state, setState] = React.useState<{ rules: RuleInfo[]; ready: boolean; error: string | null }>({ rules: [], ready: false, error: null });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    // A self-test copy (SPEC 4.4): no rules, no grant asks from a hidden screen.
    if (scratchSource(appId)) {
      setState({ rules: [], ready: true, error: null });
      return;
    }
    let live = true;
    const api = appRules(appId);
    (all ? api.listAll() : api.list()).then(
      (rules) => live && setState({ rules, ready: true, error: null }),
      (e) => live && setState({ rules: [], ready: true, error: String(e?.message ?? e) })
    );
    let off = () => {};
    let offChanged = () => {};
    try {
      off = api.onRun(() => setTick((t) => t + 1));
    } catch {}
    // Rules added, removed or switched (by the bar, another app, Undo): Android syncs and says so.
    try {
      const sub = rules().addListener('onChanged', () => setTick((t) => t + 1));
      offChanged = () => sub.remove();
    } catch {}
    return () => {
      live = false;
      off();
      offChanged();
    };
  }, [appId, all, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
