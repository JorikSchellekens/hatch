// Tells hatchd which collections the apps keep in the personal scope and their
// field types (SPEC 6.6), so Claude reuses them. Never values or counts: the
// data stays on the phone. Sent when hatchd accepts our hello and when the
// catalog changes (a new collection or field, here or on another device).
import * as engine from '../engine/client';
import { catalog, onEngineEvent } from '../../../packages/kit/src/records';

let installed = false;
let windowKind: 'home' | 'app' = 'app';
let timer: ReturnType<typeof setTimeout> | null = null;
let last = '';

async function report(force: boolean) {
  try {
    // `old`: the collection holds what the app saved before the one data layer (the import, SPEC 6.6).
    const list = (await catalog()).map((x) => ({ app: x.ns, name: x.c, fields: x.fields, ...(x.old ? { old: x.old } : {}) }));
    const json = JSON.stringify(list);
    if (!force && json === last) return;
    last = json;
    // `window`: hatchd prefers home to run actions with no bar (actions.runAction).
    engine.send({ type: 'data', collections: list, window: windowKind });
  } catch {}
}

export function installDataReport(kind: 'home' | 'app') {
  if (kind === 'home') windowKind = 'home';
  if (installed) return;
  installed = true;
  engine.onMessage((m) => {
    if (m?.type === 'hello') void report(true);
  });
  onEngineEvent((e) => {
    if (e.type !== 'change' || e.scope !== 'personal') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void report(false), 5000);
  });
}
