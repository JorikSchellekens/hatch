// What a row of the bar can use. The bar (HatchBar.tsx) makes it once per render; every file in rows/
// draws one state from it. Rows are functions, not components, on purpose: the view they start with stays
// the same Android view from one state to the next (HatchBar.tsx says why).
import type React from 'react';
import type { TextInput } from 'react-native';
import { useAnimatedStyle } from 'react-native-reanimated';
import type { LauncherItem, useHaptics, useTheme } from '@hatch/kit';
import type * as engine from '../../engine/client';
import type { useHatchUi } from '../../ui/useHatchUi';
import type { useSheetInk } from '../../sheet/ink';
import type { Found } from '../../sheet/find';
import type { AwayLine } from '../awayLine';
import type { Dictation } from '../Dictate';
import type { Pill } from '../usePill';
import type { Talk } from '../useTalk';
import type { BarView } from '../view';

export type Row = {
  t: ReturnType<typeof useTheme>;
  h: ReturnType<typeof useHaptics>;
  ui: ReturnType<typeof useHatchUi>;
  paper: ReturnType<typeof useSheetInk>;
  look: Pill;
  voice: Talk;
  view: BarView;
  appId: string | null;
  onWall: boolean;
  onSheet: boolean;
  fieldOpen: boolean;
  /** The line of a state, each status held long enough to read, and cut to what fits. */
  line: string;
  clip(s: string): string;
  // typing
  typing: false | 'plain' | 'point';
  text: string;
  input: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  dict: Dictation;
  prefilled: boolean;
  fieldNote: string | null;
  openTypingKept(): void;
  // the sheet
  searched: string;
  found: Found<LauncherItem> | null;
  /** What the open sheet's field says: home's words, or the page's. */
  placeholder: string;
  yours: boolean;
  /** The whole list is up: "Yours" shows. */
  listUp: boolean;
  /** Signed out: a wish signs in first. */
  signFirst: boolean;
  signingIn: boolean;
  // what else stands in the idle bar
  undoFor: { turn: engine.Turn; until: number } | null;
  takeUndo(): void;
  drainStyle: ReturnType<typeof useAnimatedStyle>;
  /** The usage limit was said and is still on: its dot. */
  limitDot: boolean;
  away: AwayLine | null;
  awayShown: 'line' | 'dot' | 'none';
  lineOn: boolean;
  visible: boolean;
  dismissAway(): void;
  openAway(): void;
  // a turn
  stopShown: boolean;
  retry(turn: engine.Turn, how: 'again' | 'reword'): void;
  openSheet(mode?: 'chat' | 'recent'): void;
};
/** The same, for the states a row draws. */
export type RowOf<K extends BarView['kind']> = Row & { view: Extract<BarView, { kind: K }> };
