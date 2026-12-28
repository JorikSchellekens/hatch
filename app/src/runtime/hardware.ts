// Real native dependencies for hatch.net and hatch.ble (kept out of net.ts and
// ble.ts so those run under `bun test`).
import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import { BleManager } from 'react-native-ble-plx';
import HatchNet from '../../../modules/hatch-core/net';
import HatchBle from '../../../modules/hatch-core/ble';
import { createBle, createBleHub, type PermissionKind, type PlxManagerLike } from './ble';
import { createNet } from './net';
import type { OnRelease } from './resources';

let manager: BleManager | null = null;
const getManager = () => (manager ??= new BleManager()) as unknown as PlxManagerLike;
const hub = createBleHub(getManager);

const P = PermissionsAndroid.PERMISSIONS;
function wanted(kind: PermissionKind): { required: Permission[]; optional: Permission[] } {
  const sdk = Platform.Version as number;
  if (sdk < 31) return { required: kind === 'scan' ? [P.ACCESS_FINE_LOCATION] : [], optional: [] };
  if (kind === 'scan') return { required: [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT], optional: [P.ACCESS_FINE_LOCATION] };
  if (kind === 'advertise') return { required: [P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT], optional: [] };
  return { required: [P.BLUETOOTH_CONNECT], optional: [] };
}

async function permissions(kind: PermissionKind) {
  const { required, optional } = wanted(kind);
  const all = [...required, ...optional];
  if (!all.length) return;
  const result = await PermissionsAndroid.requestMultiple(all);
  const missing = required.filter((p) => result[p] !== PermissionsAndroid.RESULTS.GRANTED);
  if (missing.length) {
    const e = new Error('Bluetooth permission was not given') as Error & { code: string };
    e.code = 'ERR_BLE_PERMISSION';
    throw e;
  }
}

export function createNetFor(release: OnRelease) {
  return createNet(HatchNet, release);
}

export function createBleFor(appId: string, release: OnRelease) {
  return createBle(appId, { manager: getManager, hub, native: HatchBle, permissions }, release);
}
