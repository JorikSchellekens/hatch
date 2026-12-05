import { describe, expect, test } from 'bun:test';
import { createNet, type NetNativeLike } from '../net';
import { toBase64 } from '../bytes';

function fakeNative() {
  const listeners = new Map<string, Set<(e: any) => void>>();
  const calls: string[] = [];
  let next = 1;
  const native = {
    addListener(name: string, fn: (e: any) => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return { remove: () => listeners.get(name)!.delete(fn) };
    },
    tcpConnect: async () => next++,
    tcpListen: async (port: number) => ({ handle: next++, port: port || 5555 }),
    udpBind: async (port: number, group: string | null) => {
      calls.push(`udpBind ${port} ${group}`);
      return { handle: next++, port };
    },
    resume: async (h: number) => void calls.push(`resume ${h}`),
    send: async (h: number, data: string, host: string | null, port: number | null) =>
      void calls.push(`send ${h} ${data} ${host} ${port}`),
    close: async (h: number) => void calls.push(`close ${h}`),
    http: async (req: any) => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: toBase64(Buffer.from('hi')), url: req.url }),
    mdnsRegister: async (name: string) => ({ handle: next++, name }),
    mdnsDiscover: async () => next++,
    localAddresses: async () => [],
  };
  const fire = (name: string, e: any) => listeners.get(name)?.forEach((fn) => fn(e));
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { native: native as unknown as NetNativeLike, fire, calls, count };
}

function make(f = fakeNative()) {
  let release = () => {};
  const net = createNet(f.native, (fn) => (release = fn));
  return { net, release: () => release(), ...f };
}

describe('hatch.net facade', () => {
  test('only sees events for its own handles, as Uint8Array', async () => {
    const f = fakeNative();
    const a = make(f);
    const b = make(f);
    const seenA: any[] = [];
    const seenB: any[] = [];
    a.net.on('net:data', (e) => seenA.push(e));
    b.net.on('net:data', (e) => seenB.push(e));
    const { handle } = await a.net.udpBind(4000, { multicastGroup: '239.1.2.3' });
    f.fire('net:data', { handle, data: toBase64(Buffer.from('ping')), host: '10.0.0.2', port: 4000 });
    f.fire('net:data', { handle: 999, data: 'AA==' });
    expect(seenB).toEqual([]);
    expect(seenA.length).toBe(1);
    expect(seenA[0].data).toBeInstanceOf(Uint8Array);
    expect(a.net.text(seenA[0].data)).toBe('ping');
    expect(seenA[0].host).toBe('10.0.0.2');
    expect(f.calls).toContain('udpBind 4000 239.1.2.3');
  });

  test('resume is called after the handle is owned', async () => {
    const { net, calls } = make();
    const h = await net.tcpConnect('example.org', 80);
    expect(calls).toEqual([`resume ${h}`]);
  });

  test('accepted connections become owned and are resumed', async () => {
    const f = fakeNative();
    const { net } = make(f);
    const accepted: any[] = [];
    const data: any[] = [];
    net.on('net:accept', (e) => accepted.push(e));
    net.on('net:data', (e) => data.push(e));
    const { handle } = await net.tcpListen(0);
    f.fire('net:accept', { handle, connection: 77, remoteHost: '10.0.0.3', remotePort: 50000 });
    f.fire('net:data', { handle: 77, data: toBase64(Buffer.from('x')) });
    expect(accepted[0].connection).toBe(77);
    expect(data.length).toBe(1);
    expect(f.calls).toContain('resume 77');
    await net.send(77, 'hi');
    expect(f.calls).toContain(`send 77 ${toBase64(Buffer.from('hi'))} null null`);
  });

  test('close event drops ownership; send to a closed handle throws', async () => {
    const f = fakeNative();
    const { net } = make(f);
    const closes: any[] = [];
    net.on('net:close', (e) => closes.push(e));
    const h = await net.tcpConnect('h', 1);
    f.fire('net:close', { handle: h, error: null });
    expect(closes).toEqual([{ handle: h }]);
    await expect(net.send(h, 'x')).rejects.toThrow('not open');
  });

  test('release closes every owned handle and unsubscribes', async () => {
    const f = fakeNative();
    const { net, release, calls, count } = make(f);
    const h1 = await net.tcpConnect('h', 1);
    const { handle: h2 } = await net.udpBind(0);
    const { handle: h3 } = await net.mdns.register('Kitchen', '_hatch._tcp', 7000);
    expect(count()).toBe(5);
    release();
    for (const h of [h1, h2, h3]) expect(calls).toContain(`close ${h}`);
    expect(count()).toBe(0);
    await expect(net.tcpConnect('h', 1)).rejects.toThrow('closed');
  });

  test('http returns bytes, text and json helpers', async () => {
    const { net } = make();
    const r = await net.http({ url: 'https://example.org', body: 'x' });
    expect(r.ok).toBe(true);
    expect(r.text()).toBe('hi');
    expect(r.body).toBeInstanceOf(Uint8Array);
  });
});
