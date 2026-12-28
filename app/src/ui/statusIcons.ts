// The status bar's clock and icons, dark on a light screen and light on a dark one.
// Android keeps the choice per window and Hatch's windows start with light icons, so a
// light app showed white on white. React Native sets whichever window is in front, so
// this waits until this app's window is, and speaks again only when the theme changed:
// an app that sets its own <StatusBar> keeps it.
import React from 'react';
import { StatusBar } from 'react-native';
import HatchRuntime from '../../../modules/hatch-runtime';
import { trackAppVisible } from '../runtime/appVisibility';

export function useStatusIcons(appId: string, dark: boolean) {
  const [front, setFront] = React.useState(false);
  const set = React.useRef<boolean | null>(null);
  React.useEffect(() => trackAppVisible(appId, HatchRuntime, setFront), [appId]);
  React.useEffect(() => {
    if (!front || set.current === dark) return;
    set.current = dark;
    StatusBar.setBarStyle(dark ? 'light-content' : 'dark-content');
  }, [front, dark]);
}
