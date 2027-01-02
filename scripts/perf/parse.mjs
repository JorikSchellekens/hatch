// Reads numbers out of what adb prints, for table.mjs. Only numbers and Hatch's own process
// roles leave this file: no app names, no window titles, no process arguments.

const num = (s) => (s == null ? null : Number(String(s).replace(/,/g, '')));
const find = (text, re) => num(re.exec(text)?.[1]);

/** Sorted percentile, nearest rank. Null for nothing. */
export const at = (xs, q) => (xs.length ? xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.max(0, Math.ceil(q * xs.length) - 1))] : null);
export const median = (xs) => at(xs, 0.5);

/** `ps -A -o PID,PPID,USER,RSS,NAME`: Hatch's processes with what each one is. */
export function processes(ps, pkg) {
  const rows = ps.split('\n').flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.+?)\s*$/.exec(l);
    return m ? [{ pid: +m[1], ppid: +m[2], user: m[3], rssKib: +m[4], name: m[5] }] : [];
  });
  const main = rows.find((r) => r.name === pkg);
  if (!main) return [];
  const mine = rows.filter((r) => r.user === main.user);
  const base = (r) => r.name.split('/').at(-1);
  const role = (r) => {
    const n = base(r);
    if (r === main) return 'main';
    if (r.name.startsWith(`${pkg}:`)) return r.name.slice(pkg.length);
    if (/claude/.test(n)) return 'claude';
    if (/bare/.test(n)) return 'bare';
    if (/esbuild/.test(n)) return 'esbuild';
    if (/bun/.test(n)) {
      // hatchd itself hangs under :engine; under Claude it is that session's tool server.
      const parent = mine.find((p) => p.pid === r.ppid);
      if (parent && /claude/.test(base(parent))) return 'bun (Claude tools)';
      if (parent && /bun/.test(base(parent))) return 'bun (check)';
      return 'bun (hatchd)';
    }
    if (/^git/.test(n) || /libgit/.test(n)) return 'git';
    return 'other';
  };
  return mine.map((r) => ({ pid: r.pid, rssKib: r.rssKib, role: role(r) }));
}

/** `dumpsys meminfo <pid>` of one Android process, in KiB. */
export function meminfo(text) {
  const summary = text.slice(Math.max(0, text.indexOf('App Summary')));
  const row = (name) => find(summary, new RegExp(`^\\s*${name}:\\s+([\\d,]+)`, 'm'));
  const object = (name) => find(text, new RegExp(`\\b${name}:\\s+([\\d,]+)`));
  // Detail rows: Pss Total, Private Dirty, Private Clean, SwapPss Dirty, ...
  const detail = (name) => {
    const m = new RegExp(`^\\s*${name}\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`, 'm').exec(text);
    return m ? { pss: +m[1], swap: +m[4] } : null;
  };
  const bitmap = /Bitmap \(malloced\):\s+(\d+)\s+(\d+)/.exec(text);
  return {
    pss: find(summary, /TOTAL PSS:\s+([\d,]+)/),
    rss: find(summary, /TOTAL RSS:\s+([\d,]+)/),
    swap: find(summary, /TOTAL SWAP(?: PSS| \(KB\))?:\s+([\d,]+)/),
    java: row('Java Heap'),
    native: row('Native Heap'),
    code: row('Code'),
    graphics: row('Graphics'),
    other: row('Private Other'),
    system: row('System'),
    detail: Object.fromEntries(
      Object.entries({ nativeHeap: 'Native Heap', dalvikHeap: 'Dalvik Heap', gfxDev: 'Gfx dev', eglTrack: 'EGL mtrack', glTrack: 'GL mtrack', soMap: '\\.so mmap', dexMap: '\\.dex mmap', apkMap: '\\.apk mmap', ashmem: 'Ashmem', otherMap: 'Other mmap', unknown: 'Unknown' })
        .map(([k, n]) => [k, detail(n)])
        .filter(([, v]) => v),
    ),
    views: object('Views'),
    viewRoots: object('ViewRootImpl'),
    activities: object('Activities'),
    bitmaps: bitmap ? +bitmap[1] : null,
    bitmapsKib: bitmap ? +bitmap[2] : null,
  };
}

/** The "by process" list of `dumpsys meminfo`: PSS of native children too. {pid: {pss, swap}} in KiB. */
export function pssByPid(text, pids) {
  const out = {};
  const from = text.indexOf('Total PSS by process'); // the RSS list comes first and looks the same
  if (from < 0) return out;
  text = text.slice(from);
  for (const pid of pids) {
    const m = new RegExp(`^\\s*([\\d,]+)K: .*\\(pid ${pid}(?: / activities)?\\)(?:\\s*\\(\\s*([\\d,]+)K in swap\\))?`, 'm').exec(text);
    if (m) out[pid] = { pss: num(m[1]), swap: num(m[2]) };
  }
  return out;
}

/** `dumpsys gfxinfo <pkg>`: frames since the process started, and what the GPU caches hold. */
export function gfxinfo(text) {
  const head = text.split('View hierarchy')[0];
  const histogram = {};
  const line = /^HISTOGRAM: (.*)$/m.exec(head)?.[1] ?? '';
  for (const [, ms, n] of line.matchAll(/(\d+)ms=(\d+)/g)) histogram[ms] = (histogram[ms] ?? 0) + +n;
  return {
    frames: find(head, /Total frames rendered: (\d+)/),
    janky: find(head, /Janky frames: (\d+)/),
    missedVsync: find(head, /Number Missed Vsync: (\d+)/),
    slowUi: find(head, /Number Slow UI thread: (\d+)/),
    slowUpload: find(head, /Number Slow bitmap uploads: (\d+)/),
    slowDraw: find(head, /Number Slow issue draw commands: (\d+)/),
    histogram,
    gpuCacheBytes: find(head, /Total GPU memory usage:\s*\n\s*(\d+) bytes/),
    cpuCacheBytes: find(head, /Total CPU memory usage:\s*\n\s*(\d+) bytes/),
  };
}

/** `dumpsys gpu --gpuwork` (Android 13+): GPU time an app has used since start, ms. Null when the phone does not count it. */
export function gpuBusyMs(text, uid) {
  const rows = [...text.matchAll(/^(?:\[errors:\d+\])?\d+ (\d+) (\d+) \d+$/gm)].filter((m) => +m[1] === uid);
  return rows.length ? rows.reduce((n, m) => n + Number(m[2]) / 1e6, 0) : null;
}

/** Frames between two gfxinfo reads of the same process. Nothing on the phone is reset. */
export function frameDelta(a, b) {
  if (a.frames == null || b.frames == null || b.frames < a.frames) return null;
  const histogram = {};
  for (const [ms, n] of Object.entries(b.histogram)) {
    const d = n - (a.histogram[ms] ?? 0);
    if (d > 0) histogram[ms] = d;
  }
  return { frames: b.frames - a.frames, janky: b.janky - a.janky, histogram };
}

/** Adds frame deltas up into one row. */
export function frameRow(deltas) {
  const ds = deltas.filter(Boolean);
  const histogram = {};
  for (const d of ds) for (const [ms, n] of Object.entries(d.histogram)) histogram[ms] = (histogram[ms] ?? 0) + n;
  const frames = ds.reduce((n, d) => n + d.frames, 0);
  if (!frames) return { frames: 0, jankyPct: null, p50: null, p90: null, p99: null, worst: null };
  const keys = Object.keys(histogram).map(Number).sort((a, b) => a - b);
  const total = keys.reduce((n, k) => n + histogram[k], 0);
  const pct = (q) => {
    let seen = 0;
    for (const k of keys) if ((seen += histogram[k]) >= total * q) return k;
    return null;
  };
  return { frames, jankyPct: Math.round((1000 * ds.reduce((n, d) => n + d.janky, 0)) / frames) / 10, p50: pct(0.5), p90: pct(0.9), p99: pct(0.99), worst: keys.at(-1) ?? null };
}

/** `/proc/<pid>/stat` lines: CPU ticks (user + system) by pid. The name in brackets may hold spaces. */
export function cpuTicks(text) {
  const out = {};
  for (const l of text.split('\n')) {
    const m = /^(\d+) \(.*\) (.*)$/.exec(l);
    if (!m) continue;
    const f = m[2].split(' ');
    out[m[1]] = +f[11] + +f[12];
  }
  return out;
}

/** Open times from logcat (tags HatchOpen and ActivityTaskManager), without the app's id. */
export function openTimes(log, pkg) {
  const shown = new RegExp(`Displayed ${pkg.replace(/\./g, '\\.')}/\\S*MiniApp\\S* .*?\\+(?:(\\d+)s)?(\\d+)ms`, 'g');
  return {
    displayed: [...log.matchAll(shown)].map((m) => +(m[1] ?? 0) * 1000 + +m[2]),
    held: [...log.matchAll(/HatchOpen\s*(?:\(\s*\d+\))?: \S+ held (\d+) ms/g)].map((m) => +m[1]),
    ready: [...log.matchAll(/HatchOpen\s*(?:\(\s*\d+\))?: \S+ ready (\d+) ms/g)].map((m) => +m[1]),
  };
}

/** One package's sizes from `dumpsys diskstats` (Android refreshes these about once a day). Bytes. */
export function diskstats(text, pkg) {
  const list = (name) => {
    try {
      return JSON.parse(new RegExp(`^${name}: (\\[.*\\])$`, 'm').exec(text)?.[1] ?? '[]');
    } catch {
      return [];
    }
  };
  const i = list('Package Names').indexOf(pkg);
  if (i < 0) return null;
  return { app: list('App Sizes')[i] ?? null, data: list('App Data Sizes')[i] ?? null, cache: list('Cache Sizes')[i] ?? null };
}

/** The wake locks Hatch holds now (`dumpsys power`), by its own two tags. */
export const wakeLocks = (text) => [...text.matchAll(/PARTIAL_WAKE_LOCK\s+'(hatch:(?:engine|background))'/g)].map((m) => m[1]);

/** Hatch's start-up and turn times from journal lines: kinds and milliseconds only. */
export function journalTimes(text) {
  const lines = text.split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  const of = (kind) => lines.filter((l) => l.kind === kind && Number.isFinite(l.ms)).map((l) => l.ms);
  const phases = {};
  for (const l of lines) if (l.kind === 'turn') for (const [p, ms] of Object.entries(l.phases ?? {})) if (/^[a-z]+$/i.test(p) && Number.isFinite(ms)) (phases[p] ??= []).push(ms);
  return { start: of('start'), check: of('check'), turn: of('turn'), phases };
}
