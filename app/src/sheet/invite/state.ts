// The invitation native keeps (Invites.kt), as this window sees it.
import React from 'react';
import { HatchShare, type Invite } from '../../../../modules/hatch-runtime/sharing';
import { asked } from '../../onboarding/store';
import { isOn } from '../../onboarding/permissions';

const read = (): Invite | null => {
  try {
    const json = HatchShare.invite();
    return json ? (JSON.parse(json) as Invite) : null;
  } catch {
    return null;
  }
};

let now: Invite | null | undefined;
const listeners = new Set<() => void>();
export const invite = () => (now === undefined ? (now = read()) : now);
const refresh = () => {
  now = read();
  listeners.forEach((l) => l());
};
let native: { remove(): void } | null = null;
function subscribe(l: () => void) {
  native ??= HatchShare.addListener('onInvite', refresh);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (listeners.size) return;
    native?.remove();
    native = null;
    now = undefined;
  };
}
export const useInvite = () => React.useSyncExternalStore(subscribe, invite);

/** Notifications are on, or this person already said what they think of them. */
export const notifies = async () => asked().answered.includes('notifications') || (await isOn('notifications'));
