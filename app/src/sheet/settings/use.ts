// Something Android or the engine knows, read when a page opens and again when the person comes back from Android's settings.
import React from 'react';
import { AppState } from 'react-native';
import { createLauncher, type Launcher } from '../../runtime/launcher';

export function useRead<T>(read: () => T | Promise<T>, first: T): [T, () => void, (v: T) => void] {
  const [value, setValue] = React.useState<T>(first);
  const latest = React.useRef(read);
  latest.current = read;
  const live = React.useRef(true);
  const again = React.useCallback(() => {
    void (async () => latest.current())().then((v) => live.current && setValue(v), () => {});
  }, []);
  React.useEffect(() => {
    live.current = true;
    again();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && again());
    return () => {
      live.current = false;
      sub.remove();
    };
  }, [again]);
  return [value, again, setValue];
}
export const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/** A time that stands by itself: "Today, 03:12". */
export const first = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

let made: Launcher | null = null;
/** What home itself uses to reach Android and the engine. */
export const host = () => (made ??= createLauncher());
