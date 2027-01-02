// The sheet and the field are one thing: what moves one tells the other.
import React from 'react';
import { Keyboard } from 'react-native';
import { on } from '../runtime/bus';
import type { AppSheetProps } from '../../../packages/kit/src/appSheet';
import type { LauncherItem } from '@hatch/kit';
import type { Dictation } from '../bar/Dictate';
import { foundFor } from './apps';
import type { Found } from './find';
import { useInside } from './inside';
import { leavePage, pages, usePageField } from './page';
import type { Height } from './motion';
import { go, onSheet as onSheetMoved, setSaid, sheetHeight } from './state';

export function useFieldOnSheet({ onSheet, homeApps, stands, typing, setTyping, textRef, setText, dict, setLines }: {
  onSheet: boolean;
  homeApps: AppSheetProps | null;
  stands: Height;
  typing: unknown;
  setTyping(on: false): void;
  textRef: React.RefObject<string>;
  setText(words: string): void;
  dict: Dictation;
  setLines(n: number): void;
}) {
  const searched = dict.value;
  const field = usePageField();
  useInside(onSheet && !field?.say ? searched : '');
  // Words that are not for the page find and make, as always.
  React.useEffect(() => {
    if (onSheet && searched && !field?.say) leavePage();
  }, [onSheet, searched, field?.say]);
  React.useEffect(() => {
    if (!onSheet) return;
    if (typing && sheetHeight() === 'rest') go('half');
    // A page stands at Half without a keyboard.
    if (!typing && sheetHeight() === 'half' && !pages().length) go('rest');
  }, [onSheet, typing]);
  React.useEffect(
    () =>
      onSheet
        ? onSheetMoved((now, was) => {
            // Pulled up from the keyboard, or down: the keyboard goes. It only ever comes for a tap on the field.
            if (now === 'rest' || (now === 'full' && was === 'half')) {
              Keyboard.dismiss();
              setTyping(false);
            }
          })
        : undefined,
    [onSheet]
  );
  React.useEffect(() => {
    if (!onSheet) return;
    if (stands !== 'rest') return setSaid({ text: searched });
    // Down: a search is over, a wish that was not sent stays in the field.
    const id = setTimeout(() => {
      setSaid({ text: '' });
      if (foundFor(homeApps, textRef.current).apps.length) setText('');
    }, 300);
    return () => clearTimeout(id);
  }, [onSheet, stands, searched, homeApps]);
  React.useEffect(() => {
    if (!searched) setLines(1);
  }, [searched]);
  const enter = React.useRef(dict.send);
  enter.current = dict.send;
  React.useEffect(() => on('bar:enter', () => onSheet && enter.current()), [onSheet]);
  const found: Found<LauncherItem> | null = !onSheet ? null : field?.say ? { apps: [], wish: null, inside: [], verb: searched.trim() ? field.verb : null, rest: '' } : foundFor(homeApps, searched);
  return { searched, found, field };
}
