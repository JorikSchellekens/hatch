// Compile-time check (app typecheck, run in CI): the public types in
// sdk/hatch.d.ts and the implementation must be assignable both ways.
/// <reference path="../../../../sdk/hatch.d.ts" />
import type * as Sdk from 'hatch';
import type { HatchNet } from '../net';
import type { HatchBle } from '../ble';
import type { createNearby, createShare } from '../nearby';
import type * as Personal from '../personal';
import type * as Records from '../../../../packages/kit/src/records';
import type * as Worker from '../../../../packages/kit/src/worker';
import type { OpenTarget } from '../../../../packages/kit/src/openTarget';
import type { HatchApps } from '../appsApi';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export const netMatches: Same<HatchNet, Sdk.HatchNet> = true;
export const bleMatches: Same<HatchBle, Sdk.HatchBle> = true;
export const nearbyMatches: Same<ReturnType<typeof createNearby>, Sdk.HatchNearby> = true;
export const shareMatches: Same<ReturnType<typeof createShare>, Sdk.HatchShare> = true;
export const healthMatches: Same<Personal.HatchHealth, Sdk.HatchHealth> = true;
export const calendarMatches: Same<Personal.HatchCalendar, Sdk.HatchCalendar> = true;
export const contactsMatches: Same<Personal.HatchContacts, Sdk.HatchContacts> = true;
export const photosMatches: Same<Personal.HatchPhotos, Sdk.HatchPhotos> = true;
export const notificationsMatches: Same<Personal.HatchNotifications, Sdk.HatchNotifications> = true;
export const dataMatches: Same<ReturnType<typeof Personal.createPersonal>['health'], Sdk.HatchHealth> = true;
export const dbMatches: Same<Records.Db, Sdk.Db> = true;
export const groupsMatch: Same<Records.Groups, Sdk.HatchGroups> = true;
export const openMatches: Same<OpenTarget, Sdk.OpenTarget> = true;
export const appsMatches: Same<HatchApps, Sdk.HatchApps> = true;
export const workerMatches: Same<Worker.HatchWorker, Sdk.HatchWorker> = true;
