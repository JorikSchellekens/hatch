// Native modules for hatch.nearby, the grants check and sharing apps
// (SPEC 6.4, 6.5, 7, 13). All in modules/hatch-runtime (Kotlin).
import { NativeModule, requireNativeModule } from 'expo';

export type NearbyEvents = {
  'nearby:found'(e: { endpointId: string; name: string; serviceId: string }): void;
  'nearby:lost'(e: { endpointId: string }): void;
  'nearby:connected'(e: { endpointId: string; name: string }): void;
  'nearby:disconnected'(e: { endpointId: string }): void;
  /** bytes is base64. */
  'nearby:payload'(e: { endpointId: string; bytes: string }): void;
  /** Another app took over advertising or discovery. */
  'nearby:stopped'(e: { what: 'advertise' | 'discover' }): void;
};

declare class HatchNearbyNative extends NativeModule<NearbyEvents> {
  readonly maxBytes: number;
  advertise(serviceId: string, name: string | null): Promise<void>;
  discover(serviceId: string): Promise<void>;
  stopAdvertising(): Promise<void>;
  stopDiscovery(): Promise<void>;
  connect(endpointId: string, name: string | null): Promise<void>;
  send(endpointId: string, base64: string): Promise<void>;
  disconnect(endpointId: string): Promise<void>;
  stopAll(): Promise<void>;
}

export type InstanceInfo = { id: string; origin: 'local' | 'received'; appId: string | null };

declare class HatchGrantsNative extends NativeModule {
  /** Which React instance this code runs in, as native code sees it. */
  instance(): InstanceInfo;
  /** Asks the owner on first use for a received app; always true for local apps. */
  check(capability: string): Promise<boolean>;
  isGranted(capability: string): boolean;
  /** Personal data, asked once per app (local apps too). */
  checkFor(appId: string, capability: string): Promise<boolean>;
  isGrantedFor(appId: string, capability: string): boolean;
  receivedInfo(appId: string): { from: string; name: string } | null;
  saved(appId: string): Record<string, boolean>;
  revoke(appId: string, capability: string | null): void;
  /** Shows what the app may use, to take things back. */
  manage(appId: string): Promise<boolean>;
  /** "Change it" on an app from someone else: Android asks; true when it is the person's own (Unlock.kt). */
  unlock(appId: string): Promise<boolean>;
}

declare class HatchShareNative extends NativeModule<{ onAppsChanged(e: { appId: string }): void; onHomeShared(e: { appId: string }): void }> {
  /** Share as a link (SPEC 6.5): served from this phone, sent as text through the share sheet. */
  shareLink(appId: string): Promise<'shared' | 'failed'>;
  shareFile(appId: string): Promise<void>;
  /** The same link as text (made or reused). `callerId` must be allowed "shareLinks" (asked once per app). */
  link(callerId: string, appId: string): Promise<string>;
  /** Opens a Hatch link (an app, or a place in a group) in Hatch's own receive flow; false if it is not one. */
  openLink(link: string): boolean;
  /** This app's active link: [{at}] while it is being shared, else []. */
  links(appId: string): { at: number }[];
  /** Shared links: when it was made, with Stop sharing. */
  manageLinks(appId: string): Promise<'stopped' | 'kept' | 'none'>;
  /** Is this app, from someone else, getting its maker's changes? */
  follows(appId: string): boolean;
  /** Stop updates: the app stays as it is now. */
  stopUpdates(appId: string): Promise<void>;
  /** First run: what a link tapped before Hatch was set up says, or null. The names are only what the link says. */
  waitingLink(): { name: string | null; from: string | null; group: string | null } | null;
  /** First run is done: opens the waiting link in Hatch's receive flow. False when there is none. */
  openWaitingLink(): boolean;
}

export const HatchNearby = requireNativeModule<HatchNearbyNative>('HatchNearby');
export const HatchGrants = requireNativeModule<HatchGrantsNative>('HatchGrants');
export const HatchShare = requireNativeModule<HatchShareNative>('HatchShare');
