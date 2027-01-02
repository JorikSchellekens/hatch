// What a row of the bar can use. The bar (HatchBar.tsx) makes it once per render; every file in rows/
// draws one state from it. Rows are functions, not components, on purpose: the view they start with stays
// the same Android view from one state to the next (HatchBar.tsx says why).
import type React from 'react';
import type { TextInput, View } from 'react-native';
import type { useTheme } from '@hatch/kit';
import type { useSheetInk } from '../../sheet/ink';
import type { Fitted } from '../../sheet/fit';
import type { AwayLine } from '../awayLine';
import type { Dictation } from '../Dictate';
import type { Act, Saying } from '../say';
import type { Pill } from '../usePill';
import type { Talk } from '../useTalk';
import type { BarView } from '../view';

export type Row = {
  t: ReturnType<typeof useTheme>;
  paper: ReturnType<typeof useSheetInk>;
  look: Pill;
  voice: Talk;
  view: BarView;
  onSheet: boolean;
  fieldOpen: boolean;
  visible: boolean;
  // the field
  typing: false | 'plain' | 'point';
  input: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  dict: Dictation;
  prefilled: boolean;
  fieldNote: string | null;
  /** The field as TalkBack meets it. */
  fieldRef: React.RefObject<React.ComponentRef<typeof View> | null>;
  openTypingKept(): void;
  /** What is in it: typed, or heard so far. */
  searched: string;
  /** The same while nobody types: a wish that was not sent stays in it. */
  words: string;
  /** What Enter does, said on the button; null: the microphone stands there. */
  verb: string | null;
  /** How the name goes on that Enter would open. */
  rest: string;
  placeholder: string;
  /** Said instead where the whole does not fit. */
  short?: string;
  yours: boolean;
  /** The whole list is up: "Yours" shows. */
  listUp: boolean;
  /** A page stands on the sheet: there is no list for "Yours", and the words have its room. */
  paged: boolean;
  /** In the mark's place: the app the words are for, or the picture that goes with them. */
  lead: React.ReactNode;
  /** Choose a picture to go with the words; undefined where none can go along. */
  pick?: () => void;
  openTalks(): void;
  // what Hatch says
  saying: Saying | null;
  /** How its words stand in the field. */
  saidFit: Fitted;
  act(what: Act): void;
  /** Said to screen readers instead of the button's word. */
  actLabel?: string;
  /** A touch on the words themselves. */
  press?: () => void;
  away: AwayLine | null;
  awayShown: 'line' | 'dot' | 'none';
  lineOn: boolean;
  dismissAway(): void;
  dismissLabel: string;
  /** The usage limit was said and is still on: its dot. */
  limitDot: boolean;
  // talking
  voiceWord: string;
  sendLabel: string;
};
