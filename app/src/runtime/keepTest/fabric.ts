// The real thing under test: React Native's own production renderer
// (ReactFabric-prod.js) on a small fake of the native side, with bundles made by
// the real bundler. Run with NODE_ENV=production (package.json "test:keep").
import { mock } from 'bun:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const req = createRequire(import.meta.url);
type Node = { tag: number; type: string; props: any; children: Node[]; handle: any };
export const native = { root: [] as Node[], commits: 0, created: 0 };

const fabricUIManager = {
  createNode: (tag: number, type: string, _root: number, props: any, handle: any): Node => (native.created++, { tag, type, props: { ...props }, children: [], handle }),
  cloneNodeWithNewChildren: (n: Node, kids?: Node[]): Node => ({ ...n, children: kids ?? [] }),
  cloneNodeWithNewChildrenAndProps: (n: Node, a: any, b?: any): Node => (Array.isArray(a) ? { ...n, children: a, props: { ...n.props, ...b } } : { ...n, children: [], props: { ...n.props, ...a } }),
  cloneNodeWithNewProps: (n: Node, p: any): Node => ({ ...n, props: { ...n.props, ...p } }),
  createChildSet: () => [] as Node[],
  appendChild: (p: Node, c: Node) => (p.children.push(c), p),
  appendChildToSet: (s: Node[], c: Node) => void s.push(c),
  completeRoot: (_root: number, s: Node[]) => {
    native.root = s;
    native.commits++;
  },
  registerEventHandler: () => {},
  setIsJSResponder: () => {},
  dispatchCommand: () => {},
  sendAccessibilityEvent: () => {},
  unstable_DefaultEventPriority: 32,
  unstable_DiscreteEventPriority: 2,
  unstable_ContinuousEventPriority: 8,
  unstable_IdleEventPriority: 268435456,
  unstable_getCurrentEventPriority: () => 32,
};
const diff = (a: any, b: any) => {
  const out: any = {};
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) if (a?.[k] !== b?.[k]) out[k] = b?.[k] ?? null;
  return Object.keys(out).length ? out : null;
};
mock.module('react-native/setup-env', () => ({}));
mock.module('react-native/react-private-interface', () => ({
  fabricUIManager,
  ReactNativeViewConfigRegistry: { get: (name: string) => ({ uiViewClassName: name, validAttributes: {} }), customBubblingEventTypes: {}, customDirectEventTypes: {} },
  createAttributePayload: (p: any) => p,
  diffAttributePayloads: diff,
  createPublicInstance: (tag: number) => ({ tag }),
  createPublicTextInstance: () => ({}),
  createPublicRootInstance: () => ({}),
  getNativeTagFromPublicInstance: (i: any) => i.tag,
  getNodeFromPublicInstance: () => null,
  dispatchNativeEvent: () => {},
  RawEventEmitter: { emit: () => {} },
  ReactFiberErrorDialog: { showErrorDialog: () => false },
  ReactNativeFeatureFlags: new Proxy({}, { get: () => () => false }),
}));

export const React = req('react') as typeof import('react');
const Fabric = req(path.join(path.dirname(req.resolve('react-native/package.json')), 'Libraries/Renderer/implementations/ReactFabric-prod.js'));

let surface = 1;
export function mount() {
  const tag = (surface += 10);
  return { render: (el: unknown) => Fabric.render(el, tag, () => {}, true), stop: () => Fabric.stopSurface(tag) };
}
/**
 * Waits until React has nothing left to do: `ms`, and then until short timers come back on time three times in a
 * row. On a busy computer a fixed wait ended before the effects had run, and another test failed each time.
 */
export async function settle(ms = 25) {
  const wait = (t: number) => new Promise((r) => setTimeout(r, t));
  await wait(ms);
  const end = performance.now() + 5000;
  for (let calm = 0; calm < 3 && performance.now() < end; ) {
    const t = performance.now();
    await wait(4);
    calm = performance.now() - t < 12 ? calm + 1 : 0;
  }
}

/** All text on the fake screen, and the views of one type. */
export function text(nodes = native.root): string {
  return nodes.map((n) => (n.type === 'RCTRawText' ? n.props.text : text(n.children))).join('');
}
export function views(type: string, nodes = native.root): Node[] {
  return nodes.flatMap((n) => [...(n.type === type ? [n] : []), ...views(type, n.children)]);
}

/** Bundles source files with hatchd's bundler, as on the phone. */
export async function bundle(files: Record<string, string> | string): Promise<string> {
  const { bundleApp } = await import('../../../../hatchd/bundler/bundle.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
  try {
    fs.writeFileSync(path.join(dir, 'app.json'), '{"id":"t","name":"T"}');
    for (const [f, code] of Object.entries(typeof files === 'string' ? { 'index.tsx': files } : files)) fs.writeFileSync(path.join(dir, f), code);
    await bundleApp(dir);
    return fs.readFileSync(path.join(dir, 'dist/app.js'), 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
