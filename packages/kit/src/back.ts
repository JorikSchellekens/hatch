// `useBack(fn)`: Android Back (the gesture or the button) runs `fn` instead of
// leaving the app, for in-app screens such as a group opened from a list.
// Pass null when there is nothing to go back to: Back then leaves as usual.
// Only fires for the app in front (backGate.ts).
import React from 'react';
import { BackHandler } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useAppIdOrNull } from './app';
import { isOverlayOpen } from './overlays';
import { takesBack } from './backGate';

type RuntimeNative = { isInFront?(id: string): boolean };

export function useBack(onBack: (() => void) | null | undefined) {
  const appId = useAppIdOrNull();
  const fn = React.useRef(onBack);
  fn.current = onBack;
  const on = !!onBack;
  React.useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const run = fn.current;
      if (!run) return false;
      const rt = requireOptionalNativeModule<RuntimeNative>('HatchRuntime');
      const inFront = rt && typeof rt.isInFront === 'function' ? (id: string) => rt.isInFront!(id) : undefined;
      if (!takesBack(appId, inFront, isOverlayOpen)) return false;
      run();
      return true;
    });
    return () => sub.remove();
  }, [on, appId]);
}
