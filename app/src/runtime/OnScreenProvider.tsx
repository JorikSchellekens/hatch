// Tells drawing that moves by itself whether this app's window is in front (kit onScreen.ts).
// Its own component, so a change redraws only what asks for it and not the app.
import React from 'react';
import HatchRuntime from '../../../modules/hatch-runtime';
import { OnScreen } from '../../../packages/kit/src/onScreen';
import { trackAppVisible } from './appVisibility';

/** `received`: an app from someone else has a React instance of its own, which Android pauses with its window. */
export default function OnScreenProvider({ appId, received, children }: { appId: string; received: boolean; children: React.ReactNode }) {
  const [on, setOn] = React.useState(true);
  React.useEffect(() => (received ? undefined : trackAppVisible(appId, HatchRuntime, setOn)), [appId, received]);
  return <OnScreen.Provider value={on}>{children}</OnScreen.Provider>;
}
