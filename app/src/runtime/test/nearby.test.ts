import { describe, expect, test } from 'bun:test';
import { createNearby, createShare, isHatchLink, type NearbyNativeLike } from '../nearby';
import { gatedRequires } from '../gates';
import { fromBase64, toBase64, utf8Decode } from '../bytes';

function fakeNative() {
  const listeners = new Map<string, Set<(e: any) => void>>();
  const calls: string[] = [];
  const native: NearbyNativeLike = {
    maxBytes: 32768,
    addListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return { remove: () => void listeners.get(name)!.delete(fn) };
    },
    advertise: async (s, n) => void calls.push(`advertise ${s} ${n}`),
    discover: async (s) => void calls.push(`discover ${s}`),
    stopAdvertising: async () => void calls.push('stopAdvertising'),
    stopDiscovery: async () => void calls.push('stopDiscovery'),
    connect: async (e, n) => void calls.push(`connect ${e} ${n}`),
    send: async (e, b64) => void calls.push(`send ${e} ${utf8Decode(fromBase64(b64))}`),
    disconnect: async (e) => void calls.push(`disconnect ${e}`),
    stopAll: async () => void calls.push('stopAll'),
  };
  const fire = (name: string, e: any) => listeners.get(name)?.forEach((fn) => fn(e));
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { native, fire, calls, count };
}

function make() {
  const f = fakeNative();
  const releasers: (() => void)[] = [];
  const nearby = createNearby(f.native, 'chat', (_id, fn) => {
    releasers.push(fn);
    return () => {};
  });
  return { nearby, release: () => releasers.splice(0).forEach((fn) => fn()), ...f };
}

describe('hatch.nearby facade', () => {
  test('strings are sent as UTF-8 and payloads arrive as bytes and text', async () => {
    const { nearby, fire, calls } = make();
    const got: { bytes: Uint8Array; text: string }[] = [];
    nearby.on('nearby:payload', (e) => got.push(e));
    await nearby.send('ep1', 'héllo 🐣');
    expect(calls).toContain('send ep1 héllo 🐣');
    fire('nearby:payload', { endpointId: 'ep1', bytes: toBase64(new Uint8Array([104, 105])) });
    expect(got[0].text).toBe('hi');
    expect([...got[0].bytes]).toEqual([104, 105]);
  });

  test('Uint8Array is sent as is', async () => {
    const { nearby, calls } = make();
    await nearby.send('ep2', new Uint8Array([111, 107]));
    expect(calls).toContain('send ep2 ok');
  });

  test('closing the app stops everything it opened and drops its listeners', async () => {
    const { nearby, calls, count, release, fire } = make();
    let found = 0;
    nearby.on('nearby:found', () => found++);
    await nearby.advertise('dev.hatch.test');
    await nearby.discover('dev.hatch.test');
    expect(calls).toEqual(['advertise dev.hatch.test null', 'discover dev.hatch.test']);
    release();
    expect(calls).toContain('stopAll');
    expect(count()).toBe(0);
    fire('nearby:found', { endpointId: 'x', name: 'y', serviceId: 'z' });
    expect(found).toBe(0);
  });

  test('unsubscribe removes one listener', () => {
    const { nearby, count } = make();
    const off = nearby.on('nearby:lost', () => {});
    expect(count()).toBe(1);
    off();
    expect(count()).toBe(0);
  });

  test('share passes the app id through', async () => {
    const seen: string[] = [];
    const share = createShare({
      shareLink: async (id) => (seen.push(`link ${id}`), 'shared'),
      shareFile: async (id) => void seen.push(`file ${id}`),
      links: (id) => (id === 'notes' ? [{ at: 5 }] : []),
      manageLinks: async (id) => (seen.push(`manage ${id}`), 'stopped'),
      link: async (caller, id) => (seen.push(`text ${caller} ${id}`), `https://hatch.mempoolsurfer.com/a/${id}#x`),
      openLink: () => true,
    }, 'shelf');
    expect(await share.link('notes')).toBe('https://hatch.mempoolsurfer.com/a/notes#x');
    await share.shareFile('hello');
    expect(await share.shareLink('notes')).toBe('shared');
    expect(share.links('notes')).toEqual([{ at: 5 }]);
    expect(share.links('hello')).toEqual([]);
    expect(await share.manageLinks('notes')).toBe('stopped');
    expect(seen).toEqual(['text shelf notes', 'file hello', 'link notes', 'manage notes']);
  });

  test('Hatch links are told apart from other links', () => {
    expect(isHatchLink('https://hatch.mempoolsurfer.com/a/abc#secret')).toBe(true);
    expect(isHatchLink('https://hatch.mempoolsurfer.com/j/abc#x')).toBe(false);
    expect(isHatchLink('https://hatch.mempoolsurfer.com/download/')).toBe(false);
    expect(isHatchLink('http://hatch.mempoolsurfer.com/a/abc')).toBe(false);
    expect(isHatchLink('https://hatch.mempoolsurfer.com.evil.example/a/abc')).toBe(false);
    expect(isHatchLink('https://example.com/a/abc')).toBe(false);
  });
});

describe('received apps: gated libraries', () => {
  test('finds the gated requires esbuild leaves in a bundle', () => {
    const code = `var a=require("react");var l=require("expo-location");var c=require('expo-camera');var x=require("expo-location");`;
    expect(gatedRequires(code).sort()).toEqual(['expo-camera', 'expo-location']);
  });
  test('nothing gated in a plain app', () => {
    expect(gatedRequires(`require("react");require("@hatch/kit");require("hatch")`)).toEqual([]);
  });
});
