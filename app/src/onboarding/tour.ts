// "Show the tour again": from the rescue screen, home's Settings
// (hatch.launcher.system.showTour) and the one-time "See what's new" card.
// The tour is compiled into the APK and runs in MainActivity (Grid.tsx), the
// same place as the first run, so it never depends on home or theme.json. This
// sets the flag and opens Hatch's own entry; Grid sees the flag and shows the
// tour instead of handing over to home. No native changes needed: MainActivity
// is Hatch's launcher activity, opened like any app.
import * as Application from 'expo-application';
import HatchLauncher from '../../../modules/hatch-launcher';
import { setTourOffered, setTourRequested } from './store';

export function showTour(): boolean {
  setTourRequested(true);
  setTourOffered();
  try {
    const pkg = Application.applicationId ?? 'dev.hatch';
    if (HatchLauncher?.launch(pkg)) return true;
  } catch {}
  setTourRequested(false);
  return false;
}
