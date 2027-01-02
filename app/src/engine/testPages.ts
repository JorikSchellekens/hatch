// Pages with made-up contents, for test builds and the stage: `adb shell setprop debug.hatch.state <name>`.
// Add a line for yours. Loaded only by testState.ts.
import { openPage } from '../sheet/page';
import { openSettings } from '../sheet/settings';
import example from '../sheet/pages/example';
import place from '../sheet/place/Place';
import type { Patch } from './testState';
import hear, { setHeard } from '../sheet/talk/Hear';
import { S } from '../strings';

const made = { appId: null, name: 'Films', from: null };
/** What the phone does while the page is up, from testState.ts; nothing: as it is. */
export const TEST_PAGES: Record<string, (states: Record<string, Patch>) => Patch | void> = {
  page: () => openPage(example, { name: 'Films' }),
  settings: openSettings,
  place: () => openPage(place, { appId: 'trip-split', name: 'Trip split', from: null }),
  making: (s) => {
    openPage(place, { ...made, requestId: s.working.turns![0].requestId });
    return s.working;
  },
  snag: (s) => {
    openPage(place, { ...made, requestId: s.error.turns![0].requestId });
    return s.error;
  },
  hear: () => (setHeard({ words: 'A list of films my friends', hint: null, small: S.voiceTapToSend }), openPage(hear, {})),
};
