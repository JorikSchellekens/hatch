// A small start-up cache (owner feedback 2026-12-06: home took 0.65 s to fill
// in after a cold start, icons popping in last). Values are JSON files in the
// app's cache folder, read synchronously the first time they are asked for,
// so the first render can draw what was on screen last time. Writes are
// batched and asynchronous. It is a cache: anything may be missing, and the
// live data always replaces it.
import type { File as FileType } from 'expo-file-system';

// Loaded when first used: an app from someone else has no file library until it is allowed one,
// and then there is no cache.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = () => require('expo-file-system') as typeof import('expo-file-system');

const mem = new Map<string, unknown>();
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Writes wait this long, so a burst of changes is one write. */
const WRITE_DELAY_MS = 500;

function file(key: string): FileType {
  const { File, Paths } = fs();
  return new File(Paths.cache, `hatch-boot-${key.replace(/[^\w.-]/g, '_')}.json`);
}

function flush() {
  timer = null;
  for (const key of [...dirty]) {
    dirty.delete(key);
    try {
      file(key)
        .write(JSON.stringify(mem.get(key) ?? null))
        .catch(() => {});
    } catch {}
  }
}

export const bootCache = {
  /** The last saved value, read from disk once (synchronously), or null. */
  get<T>(key: string): T | null {
    if (mem.has(key)) return mem.get(key) as T | null;
    let value: T | null = null;
    try {
      const f = file(key);
      if (f.exists) value = JSON.parse(f.textSync()) as T;
    } catch {}
    mem.set(key, value);
    return value;
  },
  /** Saves a value for the next start (written a moment later). */
  set(key: string, value: unknown) {
    mem.set(key, value);
    dirty.add(key);
    if (!timer) timer = setTimeout(flush, WRITE_DELAY_MS);
  },
};

/** True when a cached file:// URI still points at a file. */
export function fileStillThere(uri: string): boolean {
  try {
    return new (fs().File)(uri).exists;
  } catch {
    return false;
  }
}
