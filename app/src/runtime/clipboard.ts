// expo-clipboard for mini-apps: reading what the person copied is a grant
// ("Shelf wants to read what you copied. Allow?"), asked once per app, for the
// owner's own apps too (personal, like contacts). Copying stays open, and so do
// hasStringAsync / hasUrlAsync / hasImageAsync and the change listener, which
// say only that something is there (on Android the event carries content types,
// never the content). The answer comes from Hatch's native ask (Grants.kt,
// "clipboard"); this file only routes the reads through it. Pure, for bun tests.

/** The calls that return what was copied. */
export const CLIPBOARD_READS = ['getStringAsync', 'getUrlAsync', 'getImageAsync'] as const;

const EMPTY: Record<(typeof CLIPBOARD_READS)[number], unknown> = { getStringAsync: '', getUrlAsync: null, getImageAsync: null };

/**
 * `check` asks the owner (or answers from a saved "Always"); "No" rejects
 * with code ERR_HATCH_NOT_ALLOWED. `testRun`: a self-test never asks and reads
 * nothing (an empty clipboard).
 */
export function gateClipboard<T extends Record<string, unknown>>(real: T, check: () => Promise<boolean>, testRun = false): T {
  const out: Record<string, unknown> = { ...real };
  for (const k of CLIPBOARD_READS) {
    const fn = real[k];
    if (typeof fn !== 'function') continue;
    out[k] = async (...args: unknown[]) => {
      if (testRun) return EMPTY[k];
      if (!(await check())) {
        const e = new Error('Not allowed: reading the clipboard. The owner said no to this app reading what they copied.') as Error & { code: string };
        e.code = 'ERR_HATCH_NOT_ALLOWED';
        throw e;
      }
      return (fn as (...a: unknown[]) => unknown).apply(real, args);
    };
  }
  return out as T;
}
