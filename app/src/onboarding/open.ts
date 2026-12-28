// Opens "What Hatch may do" (SetupScreen.tsx) in MainActivity, the place of the first run,
// so it does not depend on home or theme.json. Settings and the rescue do; Grid.tsx reads the request.
import * as Application from 'expo-application';
import HatchLauncher from '../../../modules/hatch-launcher';
import { requestSetup } from './store';

/** Hatch's own window in front, whatever is over it (a browser tab, Android's settings). */
export function toFront(): boolean {
  try {
    return !!HatchLauncher?.launch(Application.applicationId ?? 'dev.hatch');
  } catch {
    return false;
  }
}

export function openSetup(): boolean {
  requestSetup(true);
  if (toFront()) return true;
  requestSetup(false);
  return false;
}
