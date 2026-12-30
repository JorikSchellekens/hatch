// Which apps a person opens most, for the few that stand ready before they type. A count that fades:
// each opening adds one and takes 3 % off the rest, so last month's app makes room for this week's.
// It stays on this phone, in Hatch's cache (bootCache).
import { bootCache } from './bootCache';

const KEY = 'home.used';
const all = () => bootCache.get<Record<string, number>>(KEY) ?? {};

export function noteUsed(key: string) {
  const next: Record<string, number> = {};
  for (const [k, n] of Object.entries(all())) if (n > 0.05) next[k] = n * 0.97;
  next[key] = (next[key] ?? 0) + 1;
  bootCache.set(KEY, next);
}

export const usedScore = (key: string) => all()[key] ?? 0;
