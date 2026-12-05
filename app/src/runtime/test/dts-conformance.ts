// Compile-time check (app typecheck, run in CI): the public types in
// sdk/hatch.d.ts and the implementation must be assignable both ways.
/// <reference path="../../../../sdk/hatch.d.ts" />
import type * as Sdk from 'hatch';
import type { HatchNet } from '../net';
import type { HatchBle } from '../ble';
import type { createNearby, createShare } from '../nearby';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export const netMatches: Same<HatchNet, Sdk.HatchNet> = true;
export const bleMatches: Same<HatchBle, Sdk.HatchBle> = true;
export const nearbyMatches: Same<ReturnType<typeof createNearby>, Sdk.HatchNearby> = true;
export const shareMatches: Same<ReturnType<typeof createShare>, Sdk.HatchShare> = true;
