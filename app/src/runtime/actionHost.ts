// Connects the action runner (actions.ts) to this React instance: bundles
// come from native, are evaluated without mounting (loader.evaluateHeadless),
// and apps from other people are refused (SPEC 6.8, 13).
import HatchRuntime from '../../../modules/hatch-runtime';
import { HatchGrants } from '../../../modules/hatch-runtime/sharing';
import { setActionRunner } from '../engine/client';
import { createActionRunner } from './actions';
import { setAppsDeps } from './appsApi';
import { evaluateHeadless, makeAppConsole } from './loader';

let installed = false;
let shared: ReturnType<typeof createActionRunner> | null = null;

/** One runner per React instance: the bar's actions and the automations' headless task share its cache. */
export function actionRunner() {
  if (!shared) shared = makeRunner();
  return shared;
}

export function installActions() {
  if (installed) return;
  installed = true;
  setActionRunner(actionRunner().run);
}

// hatch.apps.action (a home screen button that runs another app's action) uses the same runner.
setAppsDeps({
  run: (appId, action, params) => actionRunner().run(appId, action, params, { via: 'app' }),
  isReceived: (id) => {
    try {
      return HatchGrants.receivedInfo(id) != null;
    } catch {
      return true; // unsure: refuse
    }
  },
});

function makeRunner() {
  return createActionRunner({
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
}
