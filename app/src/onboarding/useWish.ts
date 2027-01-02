// What a person wants made, from the first letter to the moment home sends it. Kept in Hatch's private
// storage at every step (store.ts), so Android may end Hatch at any of them.
import React from 'react';
import { AppState } from 'react-native';
import { newWish, type Goal } from './flow';
import { IDEAS } from './ideas';
import { draft, goal as keptGoal, setDraft, setGoal as keepGoal } from './store';

export function useWish() {
  const [goal, setGoalHere] = React.useState<Goal | null>(keptGoal);
  const [words, setWordsHere] = React.useState(draft);
  /** Goes up when the words came back to be changed. */
  const [ask, setAsk] = React.useState(0);
  const setGoal = (g: Goal | null) => {
    keepGoal(g);
    setGoalHere(g);
  };
  const unsaved = React.useRef<{ words: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const save = React.useCallback(() => {
    if (!unsaved.current) return;
    clearTimeout(unsaved.current.timer);
    setDraft(unsaved.current.words);
    unsaved.current = null;
  }, []);
  // A moment after the last letter, and at once when Hatch leaves the screen.
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => a !== 'active' && save());
    return () => {
      sub.remove();
      save();
    };
  }, [save]);
  const setWords = (w: string) => {
    if (unsaved.current) clearTimeout(unsaved.current.timer);
    unsaved.current = { words: w, timer: setTimeout(save, 250) };
    setWordsHere(w);
  };
  return {
    goal,
    setGoal,
    words,
    setWords,
    ask,
    say: (text: string) => {
      setGoal(newWish(text, IDEAS.some((i) => i.text === text)));
      setWords('');
      save();
    },
    change: () => {
      if (goal?.kind === 'wish') {
        setWords(goal.text);
        save(); // before the wish goes: one of the two is always kept
        setAsk((n) => n + 1);
      }
      setGoal(null);
    },
  };
}
