// Pages with made-up contents, for test builds and the stage: `adb shell setprop debug.hatch.state <name>`.
// Add a line for yours. Loaded only by testState.ts.
import { openPage } from '../sheet/page';
import example from '../sheet/pages/example';

export const TEST_PAGES: Record<string, () => void> = {
  page: () => openPage(example, { name: 'Films' }),
};
