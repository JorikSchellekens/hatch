// What Hatch says in the field's place, and the one thing you can do about it: a name, a few words, one button.
// Pure; tested in runtime/test/say.test.ts. How it looks is rows/said.tsx, what the button does HatchBar.tsx.
import { S } from '../strings';
import type { AwayLine } from './awayLine';
import type { BarView } from './view';
import type { Turn } from '../engine/client';

export type Act = 'stop' | 'undo' | 'allow' | 'again' | 'answer' | 'away' | 'remind' | 'press';
export type Saying = { /** The name it is about, first and strong. */ name: string | null; text: string; act: Act | null; word: string | null };

/** Steps and answers name the thing first: "Films drawing the list". */
export function after(name: string | null | undefined, text: string): Pick<Saying, 'name' | 'text'> {
  if (!name) return { name: null, text };
  if (text.startsWith(name)) return { name, text: text.slice(name.length).trim() };
  // A name of its own stays as it is written.
  const plain = /^[A-Z][a-z']/.test(text) && !/^(Claude|Hatch|Android|Home)\b/.test(text);
  return { name, text: (plain ? text[0].toLowerCase() + text.slice(1) : text).replace(/…$/, '') };
}
const say = (words: Pick<Saying, 'name' | 'text'>, act: Act | null = null, word: string | null = null): Saying => ({ ...words, act, word });
const plain = (text: string) => ({ name: null, text });

/** What a finished turn says. */
export const doneLine = (tn: Turn) =>
  tn.doneText ?? (tn.isNew && tn.name ? S.doneNewApp(tn.name) : tn.answer && tn.answer.length <= 60 ? tn.answer : tn.commit && tn.name ? S.doneChanged(tn.name) : S.done);

/** Null: nothing to say, the field is a field. */
export function sayingOf(view: BarView, now: { undo: Turn | null; away: AwayLine | null }): Saying | null {
  switch (view.kind) {
    case 'working': {
      const { kind, name } = view.turn;
      // Going back takes a moment and cannot be left half way.
      const stop = kind !== 'undo' && kind !== 'goBack' && kind !== 'action';
      return say(after(name, view.status), stop ? 'stop' : null, stop ? S.stop : null);
    }
    case 'done':
      if (view.allow) return say(plain(view.text), 'allow', S.barAllow);
      return say(after(view.name, view.text), now.undo ? 'undo' : null, now.undo ? S.undo : null);
    case 'flash':
      return say(plain(view.text));
    case 'note':
      if (view.undo) return say(after(view.name, view.text), 'undo', S.undo);
      return say(plain(view.text), view.onPress ? 'press' : null, view.onPress ? view.word ?? S.barAllow : null);
    case 'needs':
      if (view.limit) return say(plain(view.text), 'remind', S.barRemind);
      return say(plain(view.text), view.onPress ? 'press' : null, view.onPress ? view.word ?? S.barTryAgain : null);
    case 'error':
      return say(plain(view.text), view.retry ? 'again' : null, view.retry ? S.barTryAgain : null);
    case 'choosing':
      return say(plain(view.question), 'answer', S.barAnswer);
    case 'idle':
      if (now.undo) return say(after(now.undo.name, doneLine(now.undo)), 'undo', S.undo);
      if (now.away) return say(now.away.name && now.away.text.startsWith(now.away.name) ? after(now.away.name, now.away.text) : plain(now.away.text), now.away.actionLabel ? 'away' : null, now.away.actionLabel);
      return null;
    default:
      return null;
  }
}

/** It needs two lines beside its button: in a field of 372 the mark takes 54, a letter 7.6 (its size as the phone sets it). */
export function isLong(s: Saying, fontScale = 1): boolean {
  const end = !s.act ? 14 : s.act === 'stop' ? 56 : 44 + 8 * fontScale * (s.word?.length ?? 0);
  return (s.name ? s.name.length + 1 : 0) + s.text.length > (372 - 54 - end) / (7.6 * fontScale);
}
