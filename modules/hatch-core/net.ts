import { NativeModule, requireNativeModule } from 'expo';

// Bytes cross the bridge as base64 strings; app/src/runtime/net.ts converts them.
export type NetEvents = {
  'net:accept'(e: { handle: number; connection: number; remoteHost: string | null; remotePort: number }): void;
  'net:data'(e: { handle: number; data: string; host?: string | null; port?: number }): void;
  'net:close'(e: { handle: number; error: string | null }): void;
  'net:mdnsFound'(e: { handle: number; name: string; type: string; host: string | null; port: number; txt: Record<string, string> }): void;
  'net:mdnsLost'(e: { handle: number; name: string; type: string }): void;
};

export type HttpNativeRequest = {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};

export declare class HatchNetNative extends NativeModule<NetEvents> {
  tcpConnect(host: string, port: number, timeoutMs: number | null): Promise<number>;
  tcpListen(port: number): Promise<{ handle: number; port: number }>;
  udpBind(port: number, multicastGroup: string | null): Promise<{ handle: number; port: number }>;
  resume(handle: number): Promise<void>;
  send(handle: number, data: string, host: string | null, port: number | null): Promise<void>;
  close(handle: number): Promise<void>;
  http(req: HttpNativeRequest): Promise<{ status: number; headers: Record<string, string>; body: string; url: string }>;
  mdnsRegister(name: string, type: string, port: number): Promise<{ handle: number; name: string }>;
  mdnsDiscover(type: string): Promise<number>;
  localAddresses(): Promise<{ interface: string; address: string; family: 'ipv4' | 'ipv6'; internal: boolean }[]>;
}

export default requireNativeModule<HatchNetNative>('HatchNet');
