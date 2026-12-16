// The words of NeedsAccess (access.tsx), kept apart so they are tested off the
// phone. kit.needsAccess.* in design/COPY.md.

/** Android settings a card or rule can need (the same names as hatch.automations.needs()). */
export type AccessKind = 'notifications' | 'notificationAccess' | 'usageAccess' | 'backgroundLocation' | 'location' | 'exactAlarm' | 'dndAccess' | 'calendar' | 'bluetooth' | 'photos' | 'phone';

const SETTING: Record<AccessKind, string> = {
  notifications: 'notifications', // kit.needsAccess.notifications
  notificationAccess: 'notification access', // kit.needsAccess.notificationAccess
  usageAccess: 'usage access', // kit.needsAccess.usageAccess
  backgroundLocation: 'location all the time', // kit.needsAccess.backgroundLocation
  location: 'location', // kit.needsAccess.location
  exactAlarm: 'alarms', // kit.needsAccess.exactAlarm
  dndAccess: 'Do Not Disturb access', // kit.needsAccess.dndAccess
  calendar: 'the calendar', // kit.needsAccess.calendar
  bluetooth: 'nearby devices', // kit.needsAccess.bluetooth
  photos: 'photos', // kit.needsAccess.photos
  phone: 'phone state', // kit.needsAccess.phone
};

/** "Allow notification access to show WhatsApp messages here" (`what` optional: "to show this here"). */
export function accessLine(kind: AccessKind, what?: string): string {
  const setting = SETTING[kind] ?? 'access';
  const thing = what && what.trim() ? what.trim() : 'this';
  return `Allow ${setting} to show ${thing} here`; // kit.needsAccess.line
}

/** The button. */
export const ALLOW = 'Allow'; // kit.needsAccess.allow
