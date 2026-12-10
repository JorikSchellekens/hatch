// Apps that expire (SPEC 6.2, 2026-12-10): "A live map for Saturday's pub
// crawl. Self-destructs on Sunday." app.json "expires" is a local date and
// time ("2026-12-14T00:00", or a date alone: its midnight) or ms. Claude sets
// it when asked in the bar; the app itself with hatch.app.expire(at). At that
// time hatchd puts the app away exactly like Remove from home (a commit, so
// "Bring back" in Recently removed returns it with its chat; its saved records
// are never touched) and posts one quiet note. The app comes back without its
// expiry, so it does not go away again at once.

/** At most this far ahead (a typo like 2062 would mean never). */
export const MAX_AHEAD_MS = 366 * 86400000;
/** hatchd looks again at least this often, so a clock change or a sleep cannot skip one for long. */
export const RECHECK_MS = 60 * 60 * 1000;

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?$/;

/** "expires" as ms, or null when absent or not a date. Strings are the phone's local time. */
export function parseExpiry(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const m = LOCAL_RE.exec(String(v ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h = '0', mi = '0'] = m.slice(1);
  const t = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)).getTime();
  // new Date rolls 2026-02-31 over to March: refuse what is not a real date.
  const back = new Date(t);
  if (back.getFullYear() !== Number(y) || back.getMonth() !== Number(mo) - 1 || back.getDate() !== Number(d)) return null;
  return Number.isFinite(t) ? t : null;
}

/** ms as the local "YYYY-MM-DDTHH:MM" app.json keeps. */
export function formatExpiry(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A problem with app.json "expires" for the turn's checks, or null. */
export function expiryProblem(manifest) {
  if (manifest?.expires == null) return null;
  if (parseExpiry(manifest.expires) == null) return 'app.json "expires" must be a local date and time like "2026-12-14T00:00"';
  return null;
}

/**
 * The apps to put away now and the next time to look: `list` is
 * [{appId, manifest}]. Home and the reserved ids never expire.
 */
export function plan(list, now = Date.now()) {
  const due = [];
  let next = null;
  for (const { appId, manifest } of list) {
    if (appId === 'home' || appId === 'theme') continue;
    const at = parseExpiry(manifest?.expires);
    if (at == null) continue;
    if (at <= now) due.push(appId);
    else if (next == null || at < next) next = at;
  }
  return { due, next };
}

/** The value to save for hatch.app.expire(at): {expires} (null clears) or {error}. */
export function checkSet(at, now = Date.now()) {
  if (at == null) return { expires: null };
  const ms = typeof at === 'number' ? at : parseExpiry(at);
  if (ms == null || !Number.isFinite(ms)) return { error: 'expire needs a time (ms) or a local date like "2026-12-14T00:00"' };
  if (ms <= now) return { error: 'that time has passed' };
  if (ms > now + MAX_AHEAD_MS) return { error: 'at most a year ahead' };
  // app.json keeps minutes: round up, so "in 30 seconds" never lands in the past.
  return { expires: formatExpiry(Math.ceil(ms / 60000) * 60000) };
}

/**
 * Keeps one timer for the soonest expiry. `list()` gives the apps,
 * `putAway(appId)` removes one (a promise). Call poke() after anything that
 * may have changed an app.json.
 */
export class ExpiryClock {
  constructor({ list, putAway, now = Date.now, log = () => {} }) {
    this.list = list;
    this.putAway = putAway;
    this.now = now;
    this.log = log;
    this.timer = null;
    this.running = false;
  }

  poke() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), 1000);
    this.timer.unref?.();
  }

  async run() {
    if (this.running) return this.poke();
    this.running = true;
    try {
      const { due } = plan(this.list(), this.now());
      for (const id of due) {
        try {
          await this.putAway(id);
        } catch (e) {
          this.log('expiry: could not put away', id, String(e?.message || e));
        }
      }
    } finally {
      this.running = false;
    }
    const { next } = plan(this.list(), this.now());
    clearTimeout(this.timer);
    const wait = next == null ? RECHECK_MS : Math.max(1000, Math.min(next - this.now(), RECHECK_MS));
    this.timer = setTimeout(() => this.run(), wait);
    this.timer.unref?.();
  }

  stop() {
    clearTimeout(this.timer);
  }
}
