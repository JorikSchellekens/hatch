// Connects the action runner (actions.ts) to this React instance: bundles
// come from native, are evaluated without mounting (loader.evaluateHeadless),
// and apps from other people are refused (SPEC 6.8, 13).
import HatchRuntime from '../../../modules/hatch-runtime';
import { HatchGrants } from '../../../modules/hatch-runtime/sharing';
import { setActionRunner } from '../engine/client';
import { createActionRunner } from './actions';
import { evaluateHeadless, makeAppConsole } from './loader';

let installed = false;

export function installActions() {
  if (installed) return;
  installed = true;
  const runner = createActionRunner({
    readBundle: (id) => HatchRuntime.readBundle(id),
    evaluate: (id, code) => evaluateHeadless(id, code),
    isReceived: (id) => {
      try {
        return HatchGrants.receivedInfo(id) != null;
      } catch {
        return true; // unsure: refuse
      }
    },
    log: (id, line) => makeAppConsole(id).write('warn', [line]),
  });
  setActionRunner(runner.run);
}
