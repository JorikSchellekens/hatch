// Home's field goes up at the tap, to where the keyboard stood last time, and does not wait to be told where it is:
// that word comes through JS, which is busiest at the first tap (the sheet is made then), and the keyboard was there
// seconds before the field (found on a slow emulator).
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { bootCache } from '../../../packages/kit/src/bootCache';
import { standsOn } from '../sheet/motion';

/** No keyboard after this long: there is none (real keys, a floating one). The field goes down and does not guess again until one was seen. */
export const COMES_MS = 5000;

export function useKeyboardSoon(kb: number, typing: boolean, home: boolean): number {
  const key = `keyboard.${Math.round(useWindowDimensions().width)}`;
  const seen = React.useRef(false);
  const since = React.useRef(0);
  const [late, setLate] = React.useState(false);
  if (!typing) seen.current = false;
  else if (kb > 0) seen.current = true;
  const last = home ? bootCache.get<number>(key) ?? 0 : 0;
  React.useEffect(() => {
    if (!home || !typing) return;
    since.current = Date.now();
    const id = setTimeout(() => {
      if (seen.current) return;
      bootCache.set(key, 0);
      setLate(true);
    }, COMES_MS);
    return () => (clearTimeout(id), setLate(false));
  }, [home, typing, key]);
  React.useEffect(() => {
    if (!home || !typing || !kb) return;
    console.log(`[hatch] field: keyboard ${Math.round(kb)} dp, ${Date.now() - since.current} ms after the tap; it waited at ${Math.round(last)} dp`);
    if (kb !== last) bootCache.set(key, kb);
  }, [home, typing, kb]); // eslint-disable-line react-hooks/exhaustive-deps
  return standsOn({ kb, typing: home && typing, seen: seen.current, late, last });
}
