// Personal data for mini-apps (owner decision 2026-12-06): hatch.health,
// hatch.calendar, hatch.contacts, hatch.photos and hatch.notifications.
// Built per app. Every call goes to modules/hatch-personal, which checks the
// app's grant natively and asks the owner on first use, once per app (for
// their own apps too). Nothing here can skip that check: this file only
// shapes arguments and results. sdk/hatch.d.ts must match these types.
import type { PersonalNatives } from '../../../modules/hatch-personal';
import { fromBase64 } from './bytes';
import { onRelease } from './resources';

export type TimeRange = {
  /** Start, as a Date or epoch milliseconds. */
  from: Date | number;
  /** End (default: now). */
  to?: Date | number;
};

// ---- health ----

export type HealthStatus = 'available' | 'needsUpdate' | 'unavailable';
export type StepsBucket = { start: number; end: number; count: number };
export type SleepStage = 'awake' | 'outOfBed' | 'light' | 'deep' | 'rem' | 'asleep' | 'unknown';
export type SleepSession = {
  start: number;
  end: number;
  title: string | null;
  stages: { start: number; end: number; stage: SleepStage }[];
  /** Package of the app that recorded it (Samsung Health, a watch app, ...). */
  source: string;
};
export type HeartRateSample = { time: number; bpm: number };
export type WorkoutType =
  | 'running' | 'walking' | 'hiking' | 'cycling' | 'swimming' | 'strength' | 'yoga' | 'pilates'
  | 'hiit' | 'elliptical' | 'rowing' | 'stairs' | 'dancing' | 'tennis' | 'other';
export type Workout = { start: number; end: number; type: WorkoutType; title: string | null; source: string };

export type HatchHealth = {
  /** Whether Health Connect is on this phone. "needsUpdate": it must be installed or updated first. */
  status(): HealthStatus;
  /** True if this app may read health data already (no prompt). */
  isAllowed(): Promise<boolean>;
  /** Opens Health Connect, where the person connects Samsung Health or a watch. */
  openSettings(): boolean;
  /** Step totals per local day (default), per hour, or one total. */
  steps(range: TimeRange & { by?: 'day' | 'hour' | 'total' }): Promise<StepsBucket[]>;
  /** Steps since local midnight. 0 also when nothing on the phone records steps: see hasStepData. */
  stepsToday(): Promise<number>;
  /**
   * False when no app on this phone has written any steps to Health Connect in
   * the last 30 days (no step source: connect Samsung Health or a watch), so
   * an app can say so instead of showing 0.
   */
  hasStepData(): Promise<boolean>;
  /** Sleep sessions overlapping the range, with stages when the tracker records them. */
  sleep(range: TimeRange): Promise<SleepSession[]>;
  /** Heart rate samples, oldest first. */
  heartRate(range: TimeRange): Promise<HeartRateSample[]>;
  /** Workouts overlapping the range. */
  exercise(range: TimeRange): Promise<Workout[]>;
};

// ---- calendar ----

export type Calendar = {
  id: string;
  name: string;
  account: string;
  color: string | null;
  /** New events can go here. */
  writable: boolean;
  primary: boolean;
  visible: boolean;
};
export type CalendarEvent = {
  /** The event's id. A repeating event shows once per occurrence, with the same id. */
  id: string;
  start: number;
  end: number;
  title: string;
  /** All-day events start and end at local midnight. */
  allDay: boolean;
  location: string | null;
  notes: string | null;
  calendarId: string;
  calendar: string;
  repeats: boolean;
};
export type NewCalendarEvent = {
  title: string;
  start: Date | number;
  /** Default: an hour after start (the next day for all-day events). */
  end?: Date | number;
  allDay?: boolean;
  location?: string;
  notes?: string;
  /** Default: the phone's main calendar. */
  calendarId?: string;
};

export type HatchCalendar = {
  /** May this app read the calendar now? Never asks the person. */
  allowed(): boolean;
  calendars(): Promise<Calendar[]>;
  /**
   * Event occurrences in the range, by start time. The same event in two
   * calendars (a Google account and the phone's own copy) shows once.
   */
  events(range: TimeRange & { calendarIds?: string[] }): Promise<CalendarEvent[]>;
  /** Adds an event (asks for "add events" first). Resolves with its id. */
  addEvent(event: NewCalendarEvent): Promise<string>;
  /** Changes an event this app added. */
  updateEvent(id: string, patch: Partial<NewCalendarEvent>): Promise<void>;
  /** Deletes an event this app added. */
  deleteEvent(id: string): Promise<void>;
};

// ---- contacts ----

export type Contact = {
  id: string;
  name: string;
  starred: boolean;
  phones: { number: string; label: string }[];
  emails: { address: string; label: string }[];
  /** "1990-04-12", or "--04-12" when the year is not known. */
  birthday: string | null;
};

export type HatchContacts = {
  /** Contacts sorted by name; `query` matches names. Default limit 500. */
  list(opts?: { query?: string; limit?: number }): Promise<Contact[]>;
  get(id: string): Promise<Contact | null>;
};

// ---- photos ----

export type Photo = {
  /** content:// URI: pass it to <Image source={{ uri }} /> or expo-image. */
  uri: string;
  name: string | null;
  mimeType: string | null;
  width: number;
  height: number;
  /** Bytes. */
  size: number | null;
  /** When it was taken (from the photo), if known. */
  takenAt: number | null;
};

export type HatchPhotos = {
  /** Opens the phone's photo picker. Resolves with the photos picked ([] if none). */
  pick(opts?: { max?: number }): Promise<Photo[]>;
  /** The bytes of a photo this app picked (up to 20 MB). */
  read(uri: string): Promise<Uint8Array>;
  /** Stops keeping access to a picked photo. */
  forget(uri: string): Promise<void>;
};

// ---- notifications ----

export type PhoneNotification = {
  key: string;
  /** The app that posted it, e.g. "com.whatsapp". */
  package: string;
  /** That app's name. */
  app: string;
  title: string | null;
  text: string | null;
  postedAt: number;
  category: string | null;
  ongoing: boolean;
};

export type HatchNotifications = {
  /** True if Hatch has notification access (the same switch as the home screen's dots). */
  hasAccess(): boolean;
  /** True if this app may read notifications from `source` already (no prompt). */
  isAllowed(source: string): boolean;
  /** Notifications from `source` (a package name) showing now, newest first. */
  list(source: string): Promise<PhoneNotification[]>;
  /** What `source` said in the last day (newest first, gone ones too), kept on this phone from the first call. Asks like list. */
  history(source: string, opts?: { since?: number }): Promise<PhoneNotification[]>;
  /**
   * New notifications from `source` as they arrive. Asks on first use. Returns
   * an unsubscribe function; Hatch also stops it when the app closes.
   */
  on(
    source: string,
    fn: (n: PhoneNotification) => void,
    opts?: { onRemoved?: (key: string) => void; onError?: (e: Error) => void }
  ): () => void;
};

// ---- implementation ----

/** How far back hasStepData looks (Health Connect itself reaches 30 days before Hatch was allowed). */
const STEP_SOURCE_WINDOW_MS = 30 * 86400000;

/**
 * One event per (title, start, end): Android lists an event once per calendar
 * that holds it, so a Google calendar and a Samsung or local copy of the same
 * meeting came out twice (owner's S22, build 89). Keeps the first, in order.
 */
export function dedupeEvents<E extends { title: string; start: number; end: number }>(events: E[]): E[] {
  const seen = new Set<string>();
  const out: E[] = [];
  for (const e of events) {
    const key = `${(e.title ?? '').trim()}\u0000${e.start}\u0000${e.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

function ms(t: Date | number | undefined, fallback: number): number {
  if (t == null) return fallback;
  const v = t instanceof Date ? t.getTime() : Number(t);
  if (!Number.isFinite(v)) throw Object.assign(new Error('Times are Dates or epoch milliseconds'), { code: 'ERR_BAD_TIME' });
  return v;
}

function span(r: TimeRange): [number, number] {
  if (!r || r.from == null) throw Object.assign(new Error('Pass { from, to? }'), { code: 'ERR_BAD_TIME' });
  const to = ms(r.to, Date.now());
  const from = ms(r.from, to);
  return from <= to ? [from, to] : [to, from];
}

function need<T>(m: T | null | undefined, what: string): T {
  if (!m) {
    throw Object.assign(new Error(`hatch.${what} needs a newer Hatch`), { code: 'ERR_NOT_AVAILABLE' });
  }
  return m;
}

/** Leaves out undefined and null, turns Dates into ms. */
function eventArgs(e: Partial<NewCalendarEvent>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if (v == null) continue;
    out[k] = v instanceof Date ? v.getTime() : v;
  }
  return out;
}

export function createPersonal(
  n: PersonalNatives,
  appId: string,
  register: (appId: string, fn: () => void) => () => void = onRelease
) {
  const health: HatchHealth = {
    status: () => (n.health ? n.health.status() : 'unavailable'),
    isAllowed: () => (n.health ? n.health.isAllowed(appId) : Promise.resolve(false)),
    openSettings: () => (n.health ? n.health.openSettings() : false),
    steps: (r) => {
      const [from, to] = span(r);
      return need(n.health, 'health').steps(appId, from, to, r.by ?? 'day');
    },
    stepsToday: async () => {
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      const r = await need(n.health, 'health').steps(appId, midnight.getTime(), Date.now(), 'total');
      return r[0]?.count ?? 0;
    },
    hasStepData: async () => {
      // A phone that records steps never has a 30-day total of 0.
      const now = Date.now();
      const r = await need(n.health, 'health').steps(appId, now - STEP_SOURCE_WINDOW_MS, now, 'total');
      return (r[0]?.count ?? 0) > 0;
    },
    sleep: (r) => {
      const [from, to] = span(r);
      return need(n.health, 'health').sleep(appId, from, to);
    },
    heartRate: (r) => {
      const [from, to] = span(r);
      return need(n.health, 'health').heartRate(appId, from, to);
    },
    exercise: (r) => {
      const [from, to] = span(r);
      return need(n.health, 'health').exercise(appId, from, to);
    },
  };

  const calendar: HatchCalendar = {
    allowed: () => n.calendar?.allowed?.(appId) ?? false,
    calendars: () => need(n.calendar, 'calendar').calendars(appId),
    events: async (r) => {
      const [from, to] = span(r);
      return dedupeEvents(await need(n.calendar, 'calendar').events(appId, from, to, r.calendarIds ?? null));
    },
    addEvent: (e) => {
      if (!e || typeof e.title !== 'string' || e.start == null) {
        return Promise.reject(Object.assign(new Error('addEvent needs { title, start }'), { code: 'ERR_CALENDAR_EVENT' }));
      }
      return need(n.calendar, 'calendar').addEvent(appId, eventArgs(e));
    },
    updateEvent: async (id, patch) => {
      await need(n.calendar, 'calendar').updateEvent(appId, String(id), eventArgs(patch ?? {}));
    },
    deleteEvent: async (id) => {
      await need(n.calendar, 'calendar').deleteEvent(appId, String(id));
    },
  };

  const contacts: HatchContacts = {
    list: (opts) => need(n.contacts, 'contacts').list(appId, opts?.query ?? null, Math.max(1, Math.floor(opts?.limit ?? 500))),
    get: (id) => need(n.contacts, 'contacts').get(appId, String(id)),
  };

  const photos: HatchPhotos = {
    pick: (opts) => need(n.photos, 'photos').pick(appId, Math.max(1, Math.floor(opts?.max ?? 1))),
    read: async (uri) => fromBase64(await need(n.photos, 'photos').read(appId, uri)),
    forget: async (uri) => {
      await need(n.photos, 'photos').forget(appId, uri);
    },
  };

  // Subscriptions per source: native unwatches only when the last one stops.
  const watching = new Map<string, number>();
  const notifications: HatchNotifications = {
    hasAccess: () => (n.notifications ? n.notifications.hasAccess() : false),
    isAllowed: (source) => (n.notifications ? n.notifications.isAllowed(appId, source) : false),
    list: (source) => need(n.notifications, 'notifications').list(appId, source),
    history: (source, opts) => need(n.notifications, 'notifications').history(appId, source, opts?.since ?? null),
    on: (source, fn, opts) => {
      const native = need(n.notifications, 'notifications');
      let live = true;
      // Events carry the app id: in the shared instance every app's facade
      // hears the same native events and keeps only its own.
      const subs = [
        native.addListener('notification', (e) => {
          if (live && e.appId === appId && e.package === source) {
            const { appId: _a, ...rest } = e;
            fn(rest as PhoneNotification);
          }
        }),
        native.addListener('notificationRemoved', (e) => {
          if (live && e.appId === appId && e.package === source) opts?.onRemoved?.(e.key);
        }),
      ];
      watching.set(source, (watching.get(source) ?? 0) + 1);
      const stop = () => {
        if (!live) return;
        live = false;
        subs.forEach((s) => s.remove());
        const left = (watching.get(source) ?? 1) - 1;
        if (left > 0) {
          watching.set(source, left);
          return;
        }
        watching.delete(source);
        try {
          native.unwatch(appId, source);
        } catch {}
      };
      const untrack = register(appId, stop);
      native.watch(appId, source).catch((e: Error) => {
        stop();
        if (opts?.onError) opts.onError(e);
      });
      return () => {
        stop();
        untrack();
      };
    },
  };

  return { health, calendar, contacts, photos, notifications };
}
