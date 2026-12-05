import { NativeModule, requireNativeModule } from 'expo';

// The native half of hatch.ble: advertising and the GATT server. Scanning and
// the GATT client use react-native-ble-plx (app/src/runtime/ble.ts).
export type BleNativeEvents = {
  'ble:serverRead'(e: { deviceId: string; service: string; characteristic: string }): void;
  'ble:serverWrite'(e: { deviceId: string; service: string; characteristic: string; value: string }): void;
  'ble:serverSubscribe'(e: { deviceId: string; service: string; characteristic: string; subscribed: boolean }): void;
  'ble:serverConnection'(e: { deviceId: string; connected: boolean }): void;
};

export type NativeGattService = {
  uuid: string;
  characteristics: { uuid: string; properties: string[]; value?: string }[];
};

export declare class HatchBleNative extends NativeModule<BleNativeEvents> {
  check(): Promise<void>;
  advertise(opts: {
    serviceUuids: string[];
    manufacturerData?: { companyId: number; data: string };
    connectable: boolean;
    includeName: boolean;
  }): Promise<void>;
  stopAdvertise(): Promise<void>;
  gattStart(defs: NativeGattService[]): Promise<void>;
  gattStop(): Promise<void>;
  gattSetValue(service: string, characteristic: string, data: string): Promise<void>;
  gattNotify(service: string, characteristic: string, data: string, deviceId: string | null): Promise<number>;
}

export default requireNativeModule<HatchBleNative>('HatchBle');
