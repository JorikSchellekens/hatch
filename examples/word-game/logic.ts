// Word Game: take turns making words from the same letters; longer words score more.
// Pure, shared by the app and its sync test.
import type { GroupRecord } from 'hatch';

export type Game = { letters: string; players: string[]; rounds: number };
/** Move n of a game: id = `${game}_${n}`. Only the player whose turn it is counts. */
export type Move = { game: string; n: number; word: string };

export const moveId = (game: string, n: number) => `${game.slice(0, 50)}_${n}`;

export function newLetters(rand: () => number = Math.random): string {
  const vowels = 'AEIOU';
  const cons = 'BCDFGHJKLMNPRSTVWY';
  const pick = (s: string) => s[Math.floor(rand() * s.length)];
  const out = [pick(vowels), pick(vowels), pick(vowels)];
  while (out.length < 9) out.push(pick(cons));
  return out.sort(() => rand() - 0.5).join('');
}

/** A word is fine if it is 3+ letters and uses each letter of the set at most as often as it appears. */
export function fits(word: string, letters: string): boolean {
  const w = word.trim().toUpperCase();
  if (w.length < 3 || !/^[A-Z]+$/.test(w)) return false;
  const left = letters.toUpperCase().split('');
  for (const ch of w) {
    const i = left.indexOf(ch);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

export const points = (word: string) => {
  const n = word.trim().length;
  return n <= 3 ? 1 : n === 4 ? 2 : n === 5 ? 4 : n * 2 - 4;
};

export type GameState = {
  game: GroupRecord<Game>;
  /** Valid moves in order (one per turn). */
  moves: GroupRecord<Move>[];
  /** Whose turn, or null when the game is over. */
  turn: string | null;
  scores: Record<string, number>;
  over: boolean;
};

/**
 * Replays a game. Move n is valid if it was made by players[n % players.length],
 * every earlier move exists, and the word fits and was not used before.
 * Two phones offline may both write move n: the group keeps one, the same on every phone.
 */
export function replay(game: GroupRecord<Game>, all: GroupRecord<Move>[]): GameState {
  const byN = new Map<number, GroupRecord<Move>>();
  for (const m of all) if (m.game === game.id) byN.set(m.n, m);
  const scores: Record<string, number> = {};
  for (const p of game.players) scores[p] = 0;
  const moves: GroupRecord<Move>[] = [];
  const used = new Set<string>();
  const total = game.rounds * game.players.length;
  for (let n = 0; n < total; n++) {
    const m = byN.get(n);
    if (!m) break;
    const who = game.players[n % game.players.length];
    const w = m.word.trim().toUpperCase();
    if (m.by !== who || !fits(w, game.letters) || used.has(w)) break;
    used.add(w);
    moves.push(m);
    scores[who] += points(w);
  }
  const over = moves.length >= total;
  return { game, moves, turn: over ? null : game.players[moves.length % game.players.length], scores, over };
}

/** Wins across finished games, then total points. */
export function leaderboard(states: GameState[]): { member: string; wins: number; points: number }[] {
  const t = new Map<string, { wins: number; points: number }>();
  for (const s of states) {
    for (const [m, p] of Object.entries(s.scores)) {
      const e = t.get(m) ?? { wins: 0, points: 0 };
      e.points += p;
      t.set(m, e);
    }
    if (s.over) {
      const best = Math.max(...Object.values(s.scores));
      for (const [m, p] of Object.entries(s.scores)) if (p === best) t.get(m)!.wins += 1;
    }
  }
  return [...t.entries()].map(([member, v]) => ({ member, ...v })).sort((a, b) => b.wins - a.wins || b.points - a.points || (a.member < b.member ? -1 : 1));
}
