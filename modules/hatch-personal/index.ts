// Native modules for personal data (modules/hatch-personal, Kotlin): Health
// Connect, calendar, contacts, the photo picker and notifications from other
// apps. Every call checks the app's grant natively (Access.kt); the first
// argument is the calling app's id, which native code ignores for apps from
// other people (their own instance decides).
import { NativeModule, requireOptionalNativeModule } from 'expo';

export type HealthStatus = 'available' | 'needsUpdate' | 'unavailable';

declare class HatchHealthNative extends NativeModule {
  status(): HealthStatus;
  isAllowed(appId: string): Promise<boolean>;
  openSettings(): boolean;
  steps(appId: string, from: number, to: number, bucket: string): Promise<{ start: number; end: number; count: number }[]>;
  sleep(appId: string, from: number, to: number): Promise<any[]>;
  heartRate(appId: string, from: number, to: number): Promise<{ time: number; bpm: number }[]>;
  exercise(appId: string, from: number, to: number): Promise<any[]>;
}

declare class HatchCalendarNative extends NativeModule {
  /** Newer shells only. Never asks. */
  allowed?(appId: string): boolean;
  calendars(appId: string): Promise<any[]>;
  events(appId: string, from: number, to: number, calendarIds: string[] | null): Promise<any[]>;
  addEvent(appId: string, event: Record<string, unknown>): Promise<string>;
  updateEvent(appId: string, id: string, patch: Record<string, unknown>): Promise<boolean>;
  deleteEvent(appId: string, id: string): Promise<boolean>;
}

declare class HatchContactsNative extends NativeModule {
  list(appId: string, query: string | null, limit: number): Promise<any[]>;
  get(appId: string, id: string): Promise<any | null>;
}

declare class HatchPhotosNative extends NativeModule {
  pick(appId: string, max: number): Promise<any[]>;
  /** base64 */
  read(appId: string, uri: string): Promise<string>;
  forget(appId: string, uri: string): Promise<boolean>;
}

export type NotificationEvents = {
  notification(e: Record<string, any> & { appId: string }): void;
  notificationRemoved(e: { key: string; package: string; appId: string }): void;
};

declare class HatchNotificationsNative extends NativeModule<NotificationEvents> {
  hasAccess(): boolean;
  isAllowed(appId: string, pkg: string): boolean;
  list(appId: string, pkg: string): Promise<any[]>;
  watch(appId: string, pkg: string): Promise<boolean>;
  unwatch(appId: string, pkg: string): boolean;
  history(appId: string, pkg: string, since: number | null): Promise<any[]>;
}

// Optional: unit tests and older builds without the module get null, and the
// facade throws a clear error instead of crashing at import.
export const HatchHealth = requireOptionalNativeModule<HatchHealthNative>('HatchHealth');
export const HatchCalendar = requireOptionalNativeModule<HatchCalendarNative>('HatchCalendar');
export const HatchContacts = requireOptionalNativeModule<HatchContactsNative>('HatchContacts');
export const HatchPhotos = requireOptionalNativeModule<HatchPhotosNative>('HatchPhotos');
export const HatchNotifications = requireOptionalNativeModule<HatchNotificationsNative>('HatchNotifications');

export type PersonalNatives = {
  health: typeof HatchHealth;
  calendar: typeof HatchCalendar;
  contacts: typeof HatchContacts;
  photos: typeof HatchPhotos;
  notifications: typeof HatchNotifications;
};
